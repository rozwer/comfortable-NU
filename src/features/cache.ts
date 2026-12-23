/**
 * TACT から取った一覧の取り置き。chrome.storage.local の "cache:<種類>:<ID>" に入れる。
 * 消えても取り直せるものだけを置く。自分のフォルダなど、本人が作ったデータはここに入れない。
 */
import { isAway, setStorageDirect } from "./storage";
import { createLogger } from "../utils/logger";

const logger = createLogger("cache");
const PREFIX = "cache:";
const CLEANED = "cacheCleanedAt";
const DAY = 24 * 60 * 60 * 1000;

/** at: 取り始めた時刻 */
interface Entry<T> { at: number; data: T }
export interface Cached<T> {
    data: T;
    /** 更新できず、前回の内容を返した */
    failed: boolean;
}

const running = new Map<string, Promise<any>>();

/**
 * maxAge ミリ秒以内の取り置きがあれば返し、なければ取り直す。0 なら必ず取り直す。
 * 取り直しに失敗した時は前回の内容を返す。前回の内容も無ければ失敗のまま投げる。
 * @param onStale 取り直しを待つ間に出しておく、前回の内容
 */
export async function cached<T>(key: string, maxAge: number, load: () => Promise<T>, onStale?: (data: T) => void): Promise<Cached<T>> {
    if (isAway()) throw new Error("別の人がTACTにログインしました。ページを再読み込みしてください");
    const id = PREFIX + key;
    const entry: Entry<T> | undefined = await read<T>(id);
    const age = entry ? Date.now() - entry.at : Infinity;
    // 時計が戻された時は age が負になる。古いまま残らないよう取り直す。
    if (entry && age >= 0 && age < maxAge) return { data: entry.data, failed: false };
    if (entry) onStale?.(entry.data);
    try {
        return { data: await refresh(id, load), failed: false };
    } catch (error) {
        if (!entry) throw error;
        logger.warn(`${key} を更新できませんでした`, error);
        return { data: entry.data, failed: true };
    }
}

/** 期限に関係なく、今ある取り置きを読む。 */
export const peekCache = async <T>(key: string): Promise<T | undefined> => (await read<T>(PREFIX + key))?.data;
/** まとめて読む。無いものは入らない。 */
export async function peekCaches<T>(keys: string[]): Promise<Record<string, T>> {
    const found: Record<string, T> = {};
    try {
        const entries: Record<string, Entry<T> | undefined> = keys.length && !isAway() ? await chrome.storage.local.get(keys.map(key => PREFIX + key)) : {};
        keys.forEach(key => { const entry = entries[PREFIX + key]; if (entry) found[key] = entry.data; });
    } catch (error) {
        logger.warn("取り置きを読めませんでした", error);
    }
    return found;
}

async function read<T>(id: string): Promise<Entry<T> | undefined> {
    if (isAway()) return undefined;
    try {
        return (await chrome.storage.local.get(id))[id];
    } catch (error) {
        logger.warn("取り置きを読めませんでした", error);
        return undefined;
    }
}

/** 同じものを同時に頼まれたら、1 回の取得を分け合う。 */
function refresh<T>(id: string, load: () => Promise<T>): Promise<T> {
    let task: Promise<T> | undefined = running.get(id);
    if (!task) {
        const at = Date.now();
        task = load().then(async data => {
            // 待つ間に、別のタブがあとから取り始めた分を保存していれば、そちらが新しい。
            const other = await read<T>(id);
            if (other && other.at > at && other.at <= Date.now()) return other.data;
            await write(id, { at, data });
            return data;
        });
        running.set(id, task);
        const done = () => { running.delete(id); };
        task.then(done, done);
    }
    return task;
}

/** 保存に失敗しても、取れた内容はそのまま使えるようにする。 */
async function write(id: string, entry: Entry<unknown>): Promise<void> {
    if (isAway()) return; // 前の人の内容を、次の人の取り置きに入れない
    try {
        await setStorageDirect({ [id]: entry });
    } catch (error) {
        logger.warn("取り置きを保存できないため、古いものを消します", error);
        // 容量は自分のフォルダなどと共有しているので、取り置きの側を空ける。
        await removeCache(() => true).then(() => setStorageDirect({ [id]: entry })).catch(() => undefined);
    }
}

async function removeCache(old: (entry: Entry<unknown> | undefined) => boolean): Promise<void> {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter(key => key.indexOf(PREFIX) === 0 && old(all[key]));
    if (keys.length) await chrome.storage.local.remove(keys);
}

// 3.1.2 までの取り置き。TACT と共有の localStorage に、期限が切れても残っていた。
const OLD_KEYS = /^(assignment-cache-|announcement-cache-|folder-structure-cache-time-|cs-submission-tracker-cache|assignment-detail-(time-)?[0-9a-f]{8}-[0-9a-f-]{27}$)/;

/** 1 日 1 回、30 日使っていない取り置きと、以前の版の取り置きを消す。 */
export async function cleanCache(): Promise<void> {
    const last = (await chrome.storage.local.get(CLEANED))[CLEANED] ?? 0;
    if (Math.abs(Date.now() - last) < DAY) return;
    Object.keys(localStorage).filter(key => OLD_KEYS.test(key)).forEach(key => localStorage.removeItem(key));
    await chrome.storage.local.remove("allCourseContents");
    await removeCache(entry => !entry || Date.now() - entry.at > 30 * DAY);
    await setStorageDirect({ [CLEANED]: Date.now() });
}

/** 一度に limit 件までに抑えて実行する。結果は items と同じ順に並ぶ。 */
export async function eachLimited<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const work = async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await run(items[index]);
        }
    };
    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) workers.push(work());
    await Promise.all(workers);
    return results;
}
