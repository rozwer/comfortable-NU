/**
 * NUSS（名大の Nextcloud）の共有資料を取得する。
 * TACT のページからは別サイトなので background が取得し、Port で分割して返す（1 メッセージの上限は 64MB）。
 * ログインやパスワードが要る資料は、NUSS を別タブで開き、そのタブの content script が取得する。
 */
export const NUSS_PORT = "nuss-file";
const HOST = "nuss.nagoya-u.ac.jp";
const CHUNK = 3 * 1024 * 1024; // base64 が途中で切れないよう 3 の倍数にする

export interface NussInfo { name?: string; size?: number }

type Request = { url: string; tab?: boolean; info?: boolean } | { ping: true };
type Message = { info: NussInfo } | { start: true; size?: number } | { chunk: string } | { done: true; name?: string } | { error: string; auth?: boolean; gone?: boolean };

/** auth: NUSS でのログインやパスワード入力が要る。gone: 共有が終わっている */
export class NussError extends Error {
    constructor(message: string, readonly auth = false, readonly gone = false) {
        super(message);
        Object.setPrototypeOf(this, NussError.prototype); // ES5 への変換では instanceof が効かなくなるため
    }
}

/** 共有ページの URL からダウンロード用 URL を作る。webLinkUrl が無い時は TACT 側の URL に埋め込まれた共有 URL を使う。 */
export function nussDownloadUrl(webLinkUrl?: string, url = ""): string | undefined {
    let share = [webLinkUrl, url].find(value => value?.startsWith(`https://${HOST}/`));
    if (!share) {
        // Sakai はリンク資料の URL を https:__nuss.nagoya-u.ac.jp_s_xxxx の形で保存する。
        let text = url;
        try { text = decodeURIComponent(decodeURIComponent(url)); } catch { /* % を含む名前はそのまま調べる */ }
        const saved = /https:__nuss\.nagoya-u\.ac\.jp_(index\.php_)?s_([A-Za-z0-9]+)/.exec(text);
        if (saved) share = `https://${HOST}/${saved[1] ? "index.php/" : ""}s/${saved[2]}`;
    }
    if (!share) return undefined;
    const result = new URL(share);
    result.pathname = result.pathname.replace(/\/+$/, "").replace(/\/download$/, "") + "/download";
    result.hash = "";
    return result.href;
}

/** Content-Disposition のファイル名 */
export function dispositionName(header: string | null): string | undefined {
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header || "")?.[1];
    if (encoded) {
        try { return decodeURIComponent(encoded.trim()); } catch { /* 通常の filename を使う */ }
    }
    return /filename="?([^";]+)"?/i.exec(header || "")?.[1].trim();
}

async function sendFile(url: string, infoOnly: boolean, signal: AbortSignal, send: (message: Message) => void): Promise<void> {
    try {
        const target = new URL(url);
        if (target.protocol !== "https:" || target.hostname !== HOST) throw new NussError("NUSS以外のURLです");
        // ログイン画面が別ホストにあると、転送先を読めず fetch 自体が失敗する。
        const response = await fetch(target.href, { signal, credentials: "include", method: infoOnly ? "HEAD" : "GET" })
            .catch(() => { throw new NussError("NUSSに接続できないか、ログインが必要です", true); });
        if (response.status === 404) throw new NussError("共有が終了しているか、見つかりません", false, true);
        const disposition = response.headers.get("content-disposition");
        // パスワード付きなどの共有では、資料の代わりに NUSS の画面（HTML）が返る。
        const page = !/attachment/i.test(disposition || "") && /text\/html/i.test(response.headers.get("content-type") || "");
        if (response.status === 401 || response.status === 403 || (response.ok && page)) {
            throw new NussError("NUSSでのログインかパスワードが必要です", true);
        }
        if (!response.ok) throw new NussError(`HTTP ${response.status}`);
        const size = Number(response.headers.get("content-length")) || undefined;
        if (infoOnly) {
            send({ info: { name: dispositionName(disposition), size } });
            return;
        }
        send({ start: true, size });
        // 届いた分から順に送り、大きい動画でもメモリにためず、進み具合が分かるようにする。
        const reader = response.body!.getReader();
        const buffer = new Uint8Array(CHUNK);
        let filled = 0;
        const flush = () => {
            let binary = "";
            for (let i = 0; i < filled; i += 8192) binary += String.fromCharCode(...Array.from(buffer.subarray(i, Math.min(i + 8192, filled))));
            if (filled) send({ chunk: btoa(binary) });
            filled = 0;
        };
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
            for (let from = 0; from < part.value.length;) {
                const piece = part.value.subarray(from, from + CHUNK - filled);
                buffer.set(piece, filled);
                filled += piece.length;
                from += piece.length;
                if (filled === CHUNK) flush();
            }
        }
        flush();
        send({ done: true, name: dispositionName(disposition) });
    } catch (error) {
        send({ error: error instanceof Error ? error.message : String(error), auth: error instanceof NussError && error.auth, gone: error instanceof NussError && error.gone });
    }
}

/** 共有ページを別タブで開き、NUSS の画面が読み込まれるたびにそのタブで取得を試す。取れたらタブを閉じる。 */
async function relayTab(port: chrome.runtime.Port, url: string, signal: AbortSignal, send: (message: Message) => void): Promise<void> {
    const opener = port.sender?.tab;
    const tab = await chrome.tabs.create({ url: url.replace(/\/download(?=$|\?)/, ""), windowId: opener?.windowId, openerTabId: opener?.id });
    const tabId = tab.id!;
    if (signal.aborted) return void chrome.tabs.remove(tabId);
    let current: chrome.runtime.Port | undefined;
    let busy = false;
    let retries = 0;
    let finished = false;

    const finish = () => {
        finished = true;
        chrome.tabs.onUpdated.removeListener(onUpdated);
        chrome.tabs.onRemoved.removeListener(onRemoved);
    };
    const attempt = () => {
        if (busy || finished) return;
        busy = true;
        const inner = current = chrome.tabs.connect(tabId, { name: NUSS_PORT });
        inner.onDisconnect.addListener(() => {
            void chrome.runtime.lastError; // content script の準備前か、ページの移動
            busy = false;
            if (retries++ < 5) setTimeout(attempt, 500);
        });
        inner.onMessage.addListener((message: Message) => {
            if ("error" in message && message.auth) {
                // ログインやパスワード入力が済んで次の画面が開くのを待つ。
                busy = false;
                inner.disconnect();
                return;
            }
            const last = "done" in message || "error" in message;
            if (last) finish(); // 送ると相手が接続を切る。それを中止と取り違えないよう、先に終える
            send(message);
            if (last) inner.disconnect();
            if ("done" in message) {
                chrome.tabs.remove(tabId);
                if (opener?.id !== undefined) chrome.tabs.update(opener.id, { active: true });
            }
        });
        inner.postMessage({ url });
    };
    const onUpdated = (id: number, info: { status?: string }, current: chrome.tabs.Tab) => {
        if (id !== tabId || info.status !== "complete" || !current.url?.startsWith(`https://${HOST}/`)) return;
        retries = 0;
        attempt();
    };
    const onRemoved = (id: number) => {
        if (id !== tabId) return;
        finish();
        send({ error: "NUSSのタブが閉じられました" });
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    signal.addEventListener("abort", () => {
        if (finished) return;
        finish();
        current?.disconnect(); // 別タブでの取得も止める
        chrome.tabs.remove(tabId).catch(() => undefined);
    });
}

/** 取得を受け付ける側。background と、NUSS のページの content script で動く。 */
export function serveNuss(port: chrome.runtime.Port): void {
    const abort = new AbortController();
    port.onDisconnect.addListener(() => abort.abort());
    port.onMessage.addListener((request: Request) => {
        if (!("url" in request)) return;
        const send = (message: Message) => { if (!abort.signal.aborted) port.postMessage(message); };
        if (!request.tab) {
            sendFile(request.url, !!request.info, abort.signal, send);
            return;
        }
        relayTab(port, request.url, abort.signal, send)
            .catch(error => send({ error: error instanceof Error ? error.message : String(error) }));
    });
}

export const abortError = () => Object.assign(new Error("中止しました"), { name: "AbortError" });

interface FetchOptions {
    /** 別タブ経由で取得する */
    tab?: boolean;
    signal?: AbortSignal;
    onBytes?: (loaded: number, size?: number) => void;
}

/** 取得を頼む側（TACT のページ） */
export function fetchNuss(url: string, { tab, signal, onBytes }: FetchOptions = {}): Promise<{ data: Blob; name?: string }> {
    let parts: Uint8Array[] = [];
    let loaded = 0;
    let size: number | undefined;
    return request({ url, tab }, signal, message => {
        if ("start" in message) {
            parts = [];
            loaded = 0;
            size = message.size;
        } else if ("chunk" in message) {
            const part = Uint8Array.from(atob(message.chunk), c => c.charCodeAt(0));
            parts.push(part);
            loaded += part.length;
            onBytes?.(loaded, size);
        } else if ("done" in message) {
            return { data: new Blob(parts), name: message.name };
        }
        return undefined;
    });
}

/** 本文を落とさずに、ファイル名とサイズだけを調べる */
export const fetchNussInfo = (url: string): Promise<NussInfo> =>
    request({ url, info: true }, undefined, message => "info" in message ? message.info : undefined);

/** receive が値を返したら完了 */
function request<T>(body: Request, signal: AbortSignal | undefined, receive: (message: Message) => T | undefined): Promise<T> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        if (!chrome.runtime.connect) return reject(new NussError("NUSSのリンクを開いて、資料を直接保存してください"));
        const port = chrome.runtime.connect({ name: NUSS_PORT });
        // 利用者がログインしている間に service worker が休止しないようにする（30 秒で休止する）。
        const ping = setInterval(() => port.postMessage({ ping: true }), 20000);
        const stop = () => {
            clearInterval(ping);
            signal?.removeEventListener("abort", onAbort);
        };
        const onAbort = () => {
            stop();
            port.disconnect();
            reject(abortError());
        };
        signal?.addEventListener("abort", onAbort);
        port.onDisconnect.addListener(() => {
            stop();
            reject(new NussError(chrome.runtime.lastError?.message || "通信が途中で切れました"));
        });
        port.onMessage.addListener((message: Message) => {
            const result = "error" in message ? undefined : receive(message);
            if (!("error" in message) && result === undefined) return;
            stop();
            if ("error" in message) reject(new NussError(message.error, message.auth, message.gone));
            else resolve(result as T);
            port.disconnect();
        });
        port.postMessage(body);
    });
}
