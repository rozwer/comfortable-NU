/**
 * お知らせの「新着」「未読」「既読」。
 * - 新着: 前回開いた時の一覧に無かったもの
 * - 未読: 前回までに一覧に出ていて、まだ本文を開いていないもの
 * 投稿日時ではなく一覧に出たかどうかで決める。予約投稿は、投稿日時より後に届くため。
 */
import { fromStorage, updateStorage } from "../storage";

export type Mark = "new" | "unread" | "read";
interface Entry {
    /** 初めて一覧に出た回の開始時刻 */
    v: number;
    /** 本文を開いた */
    r?: 1;
    /** 最後に一覧に出た時刻 */
    s: number;
}
export interface Inbox { start: number; last: number; items: Record<string, Entry> }
export interface Arrival {
    key: string;
    time: number;
    /** この講義を初めて調べた時は、既にあった分として既読にする。日時の分からない返却に使う */
    base?: string;
}

const KEY = "inbox";
const EMPTY: Inbox = { start: 0, last: 0, items: {} };
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** これより短い間隔で開き直しても、同じ回として扱う。ページを移っただけで新着が未読に落ちないようにする。 */
const SAME_VISIT = 30 * MINUTE;
/** 初めて見るものでも、これより古ければ既読にする。導入時や講義の追加時に、昔の分で埋まらないようにする。 */
const OLD = 14 * DAY;

const isOld = ({ time, base }: Arrival, inbox: Inbox, now: number) => base ? !inbox.items[`c:${base}`] : time < now - OLD;

export const loadInbox = () => fromStorage<Inbox>(location.hostname, KEY, stored => stored ?? EMPTY);

/** 返却の印は、前は末尾にコメントの内容（ハッシュ）が付いていなかった。その時の既読を引き継ぐ。 */
const before = (key: string) => key.startsWith("r:") ? key.replace(/\|[^|]*$/, "") : key;

export function markOf(inbox: Inbox, { key, time, base }: Arrival, now = Date.now()): Mark {
    const entry = inbox.items[key] ?? inbox.items[before(key)];
    if (entry) return entry.r ? "read" : entry.v === inbox.start && inbox.start !== 0 ? "new" : "unread";
    return isOld({ key, time, base }, inbox, now) ? "read" : "new";
}

/** 一覧を開いた記録を付ける。前に開いてから時間がたっていれば、新しい回を始める。 */
export function visit(inbox: Inbox, arrivals: Arrival[], bases: string[] = [], now = Date.now()): Inbox {
    const first = !inbox.last;
    const start = first || now - inbox.last > SAME_VISIT ? now : inbox.start;
    const items = { ...inbox.items };
    for (const arrival of arrivals) {
        const old = items[arrival.key] ?? items[before(arrival.key)];
        if (before(arrival.key) !== arrival.key) delete items[before(arrival.key)];
        // 導入した時は「前回」が無いので、最近の分は新着ではなく未読にする。
        items[arrival.key] = old ? { ...old, s: now }
            : isOld(arrival, inbox, now) ? { v: 0, s: now, r: 1 } : { v: first ? 0 : start, s: now };
    }
    bases.forEach(base => { items[`c:${base}`] = { v: 0, s: now, r: 1 }; });
    // 講義から消えたものの記録は、1 年で捨てる。
    for (const key of Object.keys(items)) if (now - items[key].s > 365 * DAY) delete items[key];
    return { start, last: now, items };
}

export function read(inbox: Inbox, keys: string[], now = Date.now()): Inbox {
    const items = { ...inbox.items };
    keys.forEach(key => { items[key] = { ...(items[key] ?? { v: inbox.start, s: now }), r: 1 }; });
    return { ...inbox, items };
}

export const recordVisit = (arrivals: Arrival[], bases: string[]) => updateStorage<Inbox>(location.hostname, KEY, EMPTY, inbox => visit(inbox, arrivals, bases));
export const recordRead = (keys: string[]) => updateStorage<Inbox>(location.hostname, KEY, EMPTY, inbox => read(inbox, keys));
