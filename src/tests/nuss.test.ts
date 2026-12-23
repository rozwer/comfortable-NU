import { Blob as NodeBlob } from "buffer";
import { dispositionName, fetchNuss, fetchNussInfo, nussDownloadUrl, serveNuss } from "../features/shared/nuss";

test("共有URLからダウンロードURLを作る", () => {
    const expected = "https://nuss.nagoya-u.ac.jp/s/AbC123/download";
    expect(nussDownloadUrl("https://nuss.nagoya-u.ac.jp/s/AbC123")).toBe(expected);
    expect(nussDownloadUrl("https://nuss.nagoya-u.ac.jp/s/AbC123/")).toBe(expected);
    expect(nussDownloadUrl(expected)).toBe(expected);
    const saved = "https://tact.ac.thers.ac.jp/access/content/group/n_1/https%3A__nuss.nagoya-u.ac.jp_s_AbC123";
    expect(nussDownloadUrl(undefined, saved)).toBe(expected);
    expect(nussDownloadUrl(undefined, saved.replace("%3A", "%253A"))).toBe(expected);
    expect(nussDownloadUrl("https://example.com/s/AbC123")).toBeUndefined();
});

test("NUSSのファイル名を読む", () => {
    expect(dispositionName("attachment; filename*=UTF-8''%E8%B3%87%E6%96%99.pdf; filename=\"x.pdf\"")).toBe("資料.pdf");
    expect(dispositionName("attachment; filename=\"a b.pdf\"")).toBe("a b.pdf");
    expect(dispositionName(null)).toBeUndefined();
});

(global as any).Blob = NodeBlob;

/** background とページをつなぐ Port の代わり */
function connect(response: unknown) {
    const side = () => ({ message: [] as any[], disconnect: [] as any[] });
    const port = (own: ReturnType<typeof side>, other: ReturnType<typeof side>) => ({
        onMessage: { addListener: (f: any) => own.message.push(f) },
        onDisconnect: { addListener: (f: any) => own.disconnect.push(f) },
        postMessage: (m: any) => other.message.forEach(f => f(m)),
        disconnect: () => other.disconnect.forEach(f => f()),
    });
    (global as any).fetch = jest.fn(async () => response);
    (global as any).chrome = { runtime: { connect: () => { const page = side(), back = side(); serveNuss(port(back, page) as any); return port(page, back); } } };
}
/** 1MB ずつ届く本文 */
const stream = (bytes: Uint8Array) => {
    let at = 0;
    return { getReader: () => ({ read: async () => at >= bytes.length ? { done: true } : { done: false, value: bytes.subarray(at, at += 1000003) } }) };
};
const headers = (values: Record<string, string>) => ({ get: (key: string) => values[key] ?? null });

test("分割して送った資料が元どおりになる", async () => {
    const bytes = Uint8Array.from({ length: 7 * 1024 * 1024 + 1 }, (_, i) => (i * 31) % 256);
    connect({ ok: true, status: 200, headers: headers({ "content-disposition": "attachment; filename=\"a.pdf\"" }), body: stream(bytes) });
    const { data, name } = await fetchNuss("https://nuss.nagoya-u.ac.jp/s/AbC123/download");
    expect(name).toBe("a.pdf");
    expect(Buffer.compare(Buffer.from(await data.arrayBuffer()), Buffer.from(bytes))).toBe(0);
});

test("ログイン画面を資料として扱わない", async () => {
    connect({ ok: true, status: 200, headers: headers({ "content-type": "text/html; charset=UTF-8" }) });
    await expect(fetchNuss("https://nuss.nagoya-u.ac.jp/s/AbC123/download")).rejects.toThrow("パスワード");
});

test("ログインが要る資料は、別タブでのログイン後に取得してタブを閉じる", async () => {
    const page = { ok: true, status: 200, headers: headers({ "content-type": "text/html" }) };
    const file = { ok: true, status: 200, headers: headers({ "content-disposition": "attachment; filename=\"a.pdf\"" }), body: stream(new Uint8Array([1, 2, 3])) };
    connect(page);
    const url = "https://nuss.nagoya-u.ac.jp/s/AbC123/download";
    await expect(fetchNuss(url)).rejects.toMatchObject({ auth: true });

    const updated: any[] = [];
    const inTab = (global as any).chrome.runtime.connect; // タブ内の content script も同じ受け口を使う
    const tabs = {
        create: jest.fn(async () => ({ id: 7 })),
        connect: jest.fn(() => inTab()),
        remove: jest.fn(),
        update: jest.fn(),
        onUpdated: { addListener: (f: any) => updated.push(f), removeListener: () => updated.splice(0) },
        onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    };
    (global as any).chrome.tabs = tabs;
    const tick = () => new Promise(resolve => setTimeout(resolve, 10));
    const loaded = (address: string) => updated.slice().forEach(f => f(7, { status: "complete" }, { url: address }));

    const result = fetchNuss(url, { tab: true });
    await tick();
    expect(tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: "https://nuss.nagoya-u.ac.jp/s/AbC123" }));
    loaded("https://login.example/"); // 別ホストのログイン画面では試さない
    expect(tabs.connect).toHaveBeenCalledTimes(0);
    loaded("https://nuss.nagoya-u.ac.jp/login");
    await tick();
    expect(tabs.remove).not.toHaveBeenCalled();
    (global as any).fetch = jest.fn(async () => file);
    loaded("https://nuss.nagoya-u.ac.jp/s/AbC123");
    const { data } = await result;
    expect(Array.from(new Uint8Array(await data.arrayBuffer()))).toEqual([1, 2, 3]);
    expect(tabs.remove).toHaveBeenCalledWith(7);
    expect(updated).toHaveLength(0);
});

test("種類とサイズだけを調べる", async () => {
    connect({ ok: true, status: 200, headers: headers({ "content-disposition": "attachment; filename=\"a.mp4\"", "content-length": "2048" }) });
    expect(await fetchNussInfo("https://nuss.nagoya-u.ac.jp/s/AbC123/download")).toEqual({ name: "a.mp4", size: 2048 });
    expect((global as any).fetch.mock.calls[0][1].method).toBe("HEAD");
});

test("中止すると通信を切る", async () => {
    connect({ ok: true, status: 200, headers: headers({}), body: { getReader: () => ({ read: () => new Promise(() => undefined) }) } });
    const abort = new AbortController();
    const result = fetchNuss("https://nuss.nagoya-u.ac.jp/s/AbC123/download", { signal: abort.signal });
    abort.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect((global as any).fetch.mock.calls[0][1].signal.aborted).toBe(true);
});
