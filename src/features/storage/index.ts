import { HostnameStorage } from "../../constant";

/**
 * chrome.runtime.lastError をチェックし、エラーがあれば reject する共通ヘルパー
 */
function checkRuntimeError(): Error | null {
    if (chrome.runtime.lastError) {
        return new Error(chrome.runtime.lastError.message || 'Unknown chrome.storage error');
    }
    return null;
}

/**
 * toStorage の read-modify-write race condition を防ぐ直列化キュー。
 * 同一 hostname に対する書き込みを順番に処理する。
 */
const writeQueues = new Map<string, Promise<string>>();

export const OWNER = "cnuOwner";
/** 利用者の切り替えの途中。この間に書いた内容は、しまった分にも次の人の分にも入らない */
export const MOVING = "cnuMoving";
let user: string | undefined;
let away = false;
/** このタブを開いた時の利用者。別のタブで別の人に替わったら、このタブからは読み書きさせない。 */
export function setUser(id: string): void {
    user = id;
    away = false;
}
export const currentUser = (): string | undefined => user;
export const setAway = (value: boolean): void => { away = value; };
let running = false;
export const setRunning = (): void => { running = !!chrome.runtime?.id; };
/** 拡張が更新され、このタブに前の版が残っている。保存内容にも background にも届かない */
export const isOutdated = (): boolean => running && !chrome.runtime?.id;
/** 別の人がログインしたか拡張が更新されて、このタブの表示が古くなった */
export const isAway = (): boolean => away || isOutdated();
export const awayError = () => new Error(isOutdated() ? "拡張が新しくなりました。ページを再読み込みしてください" : "別の人がTACTにログインしました。ページを再読み込みしてください");
const ownKeys = (hostname: string) => user ? [hostname, OWNER, MOVING] : hostname;
const foreign = (items: any): Error | undefined => user && (items[OWNER] !== user || items[MOVING])
    ? awayError() : undefined;

/**
 * Load data from Storage.
 * Type T is generics for return type.
 * @param hostname - A PRIMARY key for storage. Usually a hostname of Sakai LMS.
 * @param key - - A SECONDARY key for storage. Defined in `constant.ts`.
 * @param decoder - Decoder for generics type T.
 */
export const fromStorage = <T>(hostname: string, key: string, decoder: (data: any) => T): Promise<T> => {
    return new Promise(function (resolve, reject) {
        chrome.storage.local.get(ownKeys(hostname), function (items: any) {
            const err = checkRuntimeError() ?? foreign(items);
            if (err) { reject(err); return; }
            if (hostname in items && key in items[hostname]) {
                resolve(decoder(items[hostname][key]));
            } else {
                resolve(decoder(undefined));
            }
        });
    });
};

/**
 * Get hostname from Storage.
 * Hostname is a primary key for storage. Usually a hostname of Sakai LMS.
 * @returns {Promise<string | undefined>}
 */
export const loadHostName = (): Promise<string | undefined> => {
    return new Promise(function (resolve, reject) {
        chrome.storage.local.get(HostnameStorage, function (items: any) {
            const err = checkRuntimeError();
            if (err) { reject(err); return; }
            if (typeof items[HostnameStorage] === "undefined") {
                resolve(undefined);
            } else resolve(items[HostnameStorage]);
        });
    });
};

/**
 * Save data to Storage.
 * 直列化キューを使い、同一 hostname への並行書き込みによるデータ消失を防ぐ。
 * @param hostname - A PRIMARY key for storage. Usually a hostname of Sakai LMS.
 * @param key - A SECONDARY key for storage. Defined in `constant.ts`.
 * @param value - A data to be stored.
 */
export const toStorage = (hostname: string, key: string, value: any): Promise<string> => {
    const prevQueue = writeQueues.get(hostname) || Promise.resolve("" as string);
    const nextQueue = prevQueue.then(() => doWrite(hostname, key, value), () => doWrite(hostname, key, value));
    writeQueues.set(hostname, nextQueue);
    return nextQueue;
};

/**
 * 今の値を読み、edit で変えて書く。同時に開いている別のタブの変更を消さない。
 */
export function updateStorage<T extends object>(hostname: string, key: string, empty: T, edit: (data: T) => T): Promise<T> {
    return withLock("cnu-update", async () => {
        const data = edit(await fromStorage<T>(hostname, key, stored => stored ?? empty));
        await toStorage(hostname, key, data);
        return data;
    });
}

declare function exportFunction(fn: () => Promise<void>, target: Window): () => Promise<void>;

/** タブをまたいで順番に実行する。使えない環境ではそのまま実行する。 */
export function withLock<T>(name: string, run: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === "undefined" ? undefined : (navigator as any).locks;
    if (!locks) return run();
    if (typeof exportFunction === "undefined") return locks.request(name, run);
    // Firefox の Web Locks は拡張の Promise.then を読めない。ページ側には完了だけを返す。
    return new Promise<T>((resolve, reject) => {
        locks.request(name, exportFunction(() => new window.Promise<void>(release => {
            run().then(resolve, reject).then(release);
        }), window)).catch(reject);
    });
}

const doWrite = (hostname: string, key: string, value: any) => withLock("cnu-write", () => writeKey(hostname, key, value));

function writeKey(hostname: string, key: string, value: any): Promise<string> {
    return new Promise(function (resolve, reject) {
        chrome.storage.local.get(ownKeys(hostname), function (items: any) {
            const getErr = checkRuntimeError() ?? foreign(items);
            if (getErr) { reject(getErr); return; }
            if (typeof items[hostname] === "undefined") {
                items[hostname] = {};
            }
            items[hostname][key] = value;
            chrome.storage.local.set({ [hostname]: items[hostname] }, () => {
                const setErr = checkRuntimeError();
                if (setErr) { reject(setErr); return; }
                resolve("saved");
            });
        });
    });
}

/**
 * トップレベルキーへの直接書き込み用キュー。
 * hostname を使わない chrome.storage.local.set() をキュー経由で安全に行う。
 */
const directWriteQueue: { promise: Promise<void> } = { promise: Promise.resolve() };

export const setStorageDirect = (data: Record<string, any>): Promise<void> => {
    if (away) return Promise.reject(new Error("別の人がTACTにログインしました。ページを再読み込みしてください"));
    const next = directWriteQueue.promise.then(() => doDirectWrite(data), () => doDirectWrite(data));
    directWriteQueue.promise = next;
    return next;
};

function doDirectWrite(data: Record<string, any>): Promise<void> {
    return new Promise((resolve, reject) => {
        chrome.storage.local.set(data, () => {
            const err = checkRuntimeError();
            if (err) { reject(err); return; }
            resolve();
        });
    });
}

/**
 * Saves hostname to Storage.
 * @param hostname - A PRIMARY key for storage. Usually a hostname of Sakai LMS.
 */
export const saveHostName = (hostname: string): Promise<string> => {
    return new Promise(function (resolve, reject) {
        chrome.storage.local.set({ [HostnameStorage]: hostname }, () => {
            const err = checkRuntimeError();
            if (err) { reject(err); return; }
            resolve("saved");
        });
    });
};
