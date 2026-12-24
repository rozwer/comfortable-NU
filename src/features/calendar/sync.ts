/** 課題と小テストの締切を、カレンダーの予定とそろえる。 */
import type { CalendarItem, Collected, SyncResult } from "../../../types/calendar-sync";
import { setStorageDirect } from "../storage";
import { addEvent, changeEvent, listEvents, LoginRequired, removeEvent } from "./google";

const HOUR = 60 * 60 * 1000;
export const keyOf = ({ type, id }: Pick<CalendarItem, "type" | "id">) => `${type}:${id}`;

/** 課題ごとに決まる予定の ID。2 台のパソコンから同時に入れても増えない。使える文字は 0-9 と a-v */
const eventId = (item: CalendarItem) => `cnu${item.type[0] === "a" ? "a" : "q"}${Array.from(item.id, char => char.charCodeAt(0).toString(16).padStart(4, "0")).join("")}`;

/** 前に書いた内容の控え。違う時だけ書き直すので、利用者がカレンダーで直した予定はそのまま残る。 */
const signature = ({ title, due, done }: CalendarItem) => `2|${due}|${done ? 1 : 0}|${title}`.slice(0, 900);

/** 予定は締切の 1 時間前から締切まで。前日と 1 時間前に知らせ、提出したら知らせない。 */
export function toEvent(item: CalendarItem) {
    const label = `${item.type === "assignment" ? "課題" : "小テスト"}: ${item.title}`;
    return {
        summary: item.done ? `提出済み ${label}` : label,
        description: [item.course, item.url].filter(Boolean).join("\n"),
        location: item.course,
        start: { dateTime: new Date(item.due - HOUR).toISOString(), timeZone: "Asia/Tokyo" },
        end: { dateTime: new Date(item.due).toISOString(), timeZone: "Asia/Tokyo" },
        reminders: { useDefault: false, overrides: item.done ? [] : [{ method: "popup", minutes: 0 }, { method: "popup", minutes: 23 * 60 }] },
        extendedProperties: { private: { sakaiAssignmentId: item.id, itemType: item.type, courseId: item.courseId, cnu: signature(item) } },
    };
}

export interface Plan { add: CalendarItem[]; change: { id: string; item: CalendarItem }[]; remove: { id: string; key: string }[] }

/** どの講義の締切か。記録の無い予定は決められないので消さない。説明の URL は利用者が書き換えられるため使わない。 */
const courseOf = (event: any): string | undefined => event.extendedProperties?.private?.courseId;

/** sent: 前に入れた締切。カレンダーに無ければ利用者が消したので、入れ直さない。 */
export function plan({ items, courses }: Collected, events: any[], sent: Set<string>, now = Date.now()): Plan {
    const existing = new Map<string, any[]>();
    events.forEach(event => {
        const own = event.extendedProperties?.private;
        if (!own?.sakaiAssignmentId) return;
        const key = `${own.itemType}:${own.sakaiAssignmentId}`;
        existing.set(key, [...(existing.get(key) ?? []), event]);
    });
    const result: Plan = { add: [], change: [], remove: [] };
    const seen = new Set<string>();
    items.forEach(item => {
        const key = keyOf(item);
        if (item.due <= now || seen.has(key)) return;
        seen.add(key);
        const found = existing.get(key);
        if (found) found.filter(event => event.extendedProperties.private.cnu !== signature(item)).forEach(({ id }) => result.change.push({ id, item }));
        else if (!item.done && !sent.has(key)) result.add.push(item);
    });
    // 締切が取り消されたか、もう過ぎた日時に早まった。最新の内容を取れた講義だけで決める。
    existing.forEach((found, key) => {
        if (seen.has(key)) return;
        const fetched = courses[key.split(":")[0] as CalendarItem["type"]] ?? [];
        found.filter(event => Date.parse(event.end?.dateTime) > now && fetched.includes(courseOf(event) ?? "")).forEach(({ id }) => result.remove.push({ id, key }));
    });
    return result;
}

/** 前に入れた締切と、その時刻。Google のアカウントごとに持つ。 */
const SENT = "calendarSentBy";
type Sent = Record<string, number>;
export async function loadSent(account: string): Promise<Sent> {
    const stored = await chrome.storage.local.get([SENT, "calendarSent", "sentEventKeys"]);
    const old: Sent = {};
    // 以前の版は「種類:ID:講義:締切（秒）」の配列で、アカウントを分けていなかった。
    (Array.isArray(stored.sentEventKeys) ? stored.sentEventKeys : []).forEach((text: string) => {
        const match = String(text).match(/^((?:assignment|quiz):[^:]+):.*:([\d.]+)$/);
        if (match) old[match[1]] = Number(match[2]) * 1000;
    });
    return { ...old, ...(stored.calendarSent ?? {}), ...(stored[SENT]?.[account] ?? {}) };
}
async function saveSent(account: string, sent: Sent): Promise<void> {
    const { [SENT]: all } = await chrome.storage.local.get(SENT);
    await setStorageDirect({ [SENT]: { ...(all ?? {}), [account]: sent } });
    await chrome.storage.local.remove(["calendarSent", "sentEventKeys"]);
}

let running: Promise<unknown> = Promise.resolve();
/** 同期・ログイン・ログアウトは、前の処理が終わるのを待ってから始める。 */
export function inOrder<T>(run: () => Promise<T>): Promise<T> {
    const next = running.then(run, run);
    running = next.catch(() => undefined);
    return next;
}

/** restore: 利用者がカレンダーで消した予定も入れ直す */
export async function syncCalendar(collected: Collected, account: string, restore = false): Promise<SyncResult> {
    const now = Date.now();
    const events = await listEvents(now);
    const sent = await loadSent(account);
    const { add, change, remove } = plan(collected, events, new Set(restore ? [] : Object.keys(sent)), now);
    const result: SyncResult = { added: 0, changed: 0, removed: 0, failed: 0, missed: collected.missed };
    const attempt = async (work: () => Promise<unknown>, count: "added" | "changed" | "removed", note: () => void) => {
        try {
            await work();
            result[count]++;
            note();
        } catch (error) {
            if (error instanceof LoginRequired) throw error;
            result.failed++;
            result.reason = error instanceof Error ? error.message : String(error);
        }
    };
    // カレンダーで見つかった予定も控える。あとで利用者が消した時に、入れ直さないため。
    const dues = new Map(collected.items.map(item => [keyOf(item), item.due]));
    events.forEach(({ extendedProperties }) => {
        const own = extendedProperties?.private;
        const key = `${own?.itemType}:${own?.sakaiAssignmentId}`;
        if (dues.has(key)) sent[key] = dues.get(key)!;
    });
    try {
        for (const item of add) await attempt(() => addEvent({ id: eventId(item), ...toEvent(item) }), "added", () => { sent[keyOf(item)] = item.due; });
        for (const { id, item } of change) await attempt(() => changeEvent(id, toEvent(item)), "changed", () => { sent[keyOf(item)] = item.due; });
        // 控えも消し、同じ課題がまた出された時に入れられるようにする。
        for (const { id, key } of remove) await attempt(() => removeEvent(id), "removed", () => { delete sent[key]; });
    } finally {
        // 途中で止まっても、入れた分は控えておく。
        const recent = Object.keys(sent).filter(key => sent[key] > now - 180 * 24 * HOUR);
        await saveSent(account, Object.assign({}, ...recent.map(key => ({ [key]: sent[key] }))));
    }
    if (!result.failed && !result.missed) await setStorageDirect({ lastSyncTime: Date.now() });
    return result;
}
