import type { CalendarItem, Collected } from "../../types/calendar-sync";
import { call } from "../features/calendar/google";
import { inOrder, plan, syncCalendar, toEvent } from "../features/calendar/sync";
import { describeResult } from "../features/calendar/describe";

const DAY = 86400000;
const now = Date.now();
const item = (id: string, more: Partial<CalendarItem> = {}): CalendarItem => ({ type: "assignment", id, title: `課題${id}`, due: now + 3 * DAY, course: "回路", courseId: "c1", url: "https://x/portal/site/c1", done: false, ...more });
const all = (items: CalendarItem[], missed = 0): Collected => ({ items, courses: { assignment: ["c1"], quiz: ["c1"] }, missed });
const sync = (items: CalendarItem[], account = "a", restore = false) => syncCalendar(all(items), account, restore);
const none = { added: 0, changed: 0, removed: 0, failed: 0, missed: 0 };
const event = (from: CalendarItem, id = `e-${from.id}`) => ({ id, ...toEvent(from) });

/** Google の代わり。同じ ID は 409 を返し、消した予定も ID は残る。 */
let store: Record<string, any>, local: Record<string, any>, answers: number[], calls: string[];
beforeEach(() => {
    store = {}; local = {}; answers = []; calls = [];
    (globalThis as any).chrome = {
        runtime: {},
        identity: { getAuthToken: (_: any, done: any) => done("token"), removeCachedAuthToken: (_: any, done: any) => { calls.push("forget"); done(); } },
        storage: { local: {
            get: async () => local, remove: async (keys: any) => { [keys].flat().forEach((key: string) => delete local[key]); },
            set: (data: any, done: any) => { Object.assign(local, data); done?.(); },
        } },
    };
    (globalThis as any).fetch = async (url: string, { method, body }: any) => {
        calls.push(method);
        const answer = (status: number, data: any = {}) => ({ ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data) });
        const forced = answers.shift();
        if (forced && forced !== 200) return answer(forced);
        const id = url.split("?")[0].split("/events/")[1], data = body && JSON.parse(body);
        if (method === "GET") {
            const type = new URL(url).searchParams.get("privateExtendedProperty")!.split("=")[1];
            return answer(200, { items: Object.values(store).filter((e: any) => e.status !== "cancelled" && e.extendedProperties.private.itemType === type) });
        }
        if (method === "DELETE") { delete store[id]; return answer(204); }
        if (method === "POST" && store[data.id]) return answer(409);
        store[id ?? data.id] = { ...store[id ?? data.id], ...data };
        return answer(200);
    };
});

test("予定は締切で終わり、提出したら知らせない", () => {
    const { start, end, reminders } = toEvent(item("1"));
    expect([Date.parse(end.dateTime) - now, Date.parse(end.dateTime) - Date.parse(start.dateTime)]).toEqual([3 * DAY, 3600000]);
    expect(reminders.overrides.map(({ minutes }) => minutes)).toEqual([0, 1380]);
    expect(toEvent(item("1", { done: true }))).toMatchObject({ summary: "提出済み 課題: 課題1", reminders: { overrides: [] } });
});

test("新しい締切は足し、変わった締切と提出済みは直し、消した予定と過去は触らない", () => {
    const events = [event(item("同じ")), event(item("延長")), event(item("提出")), { id: "old", extendedProperties: { private: { itemType: "assignment", sakaiAssignmentId: "旧版" } } }];
    const items = [item("同じ"), item("延長", { due: now + 9 * DAY }), item("提出", { done: true }), item("旧版"), item("新"), item("新"), item("消した"), item("過去", { due: now - 1 }), item("提出済みの新", { done: true })];
    const { add, change } = plan(all(items), events, new Set(["assignment:消した"]), now);
    expect(add.map(({ id }) => id)).toEqual(["新"]);
    expect(change.map(({ id }) => id)).toEqual(["e-延長", "e-提出", "old"]);
});

test("繰り返し同期しても増えず、消した予定は、頼まれた時だけ戻す", async () => {
    const items = Array.from({ length: 60 }, (_, i) => item(String(i)));
    expect(await sync(items)).toEqual({ ...none, added: 60 });
    expect(local.lastSyncTime).toBeGreaterThan(0);
    expect(await Promise.all([inOrder(() => sync(items)), inOrder(() => sync(items))])).toEqual(Array(2).fill(none));
    const first = Object.keys(store)[0];
    expect(first).toMatch(/^[0-9a-v]{5,1024}$/);
    store[first].status = "cancelled";
    expect((await sync(items)).added).toBe(0);
    // 別のアカウントには最初から入れ、元のアカウントの控えは残す。
    expect(Object.keys(local.calendarSentBy)).toEqual(["a"]);
    expect((await sync(items, "a", true)).added).toBe(1);
    expect([store[first].status, Object.keys(store).length]).toEqual(["confirmed", 60]);
});

test("取り消された締切の予定は、その講義の最新を取れた時だけ消す", async () => {
    await sync([item("残る"), item("消える"), item("別の講義", { courseId: "c2", url: "https://x/portal/site/c2" })]);
    expect(await sync([item("残る")])).toEqual({ ...none, removed: 1 });
    expect(Object.values(store).map((e: any) => e.summary)).toEqual(["課題: 課題残る", "課題: 課題別の講義"]);
    expect((await sync([item("残る"), item("消える")])).added).toBe(1); // もう一度出された
    const before = local.lastSyncTime;
    local.lastSyncTime = 1;
    expect((await syncCalendar(all([item("残る")], 1), "a")).missed).toBe(1);
    expect([local.lastSyncTime, before > 1]).toEqual([1, true]);
});

test("説明に別の講義の URL を足した予定を、その講義の取り消しと取り違えない", () => {
    const own = event(item("1", { courseId: "c2", url: "https://x/portal/site/c2" }));
    own.description = "https://x/portal/site/c1";
    expect(plan(all([]), [own], new Set(), now).remove).toEqual([]);
    delete (own.extendedProperties.private as any).courseId; // ID を入れていなかった頃の予定
    expect(plan(all([]), [own], new Set(), now).remove).toEqual([]);
});

test("以前の版の控えを引き継ぐ", async () => {
    local.sentEventKeys = [`assignment:1:n_2026:${(now + DAY) / 1000}`];
    expect((await sync([item("1"), item("2")])).added).toBe(1);
    expect(local.sentEventKeys).toBeUndefined();
    expect(Object.keys(local.calendarSentBy.a)).toEqual(["assignment:1", "assignment:2"]);
});

test("混雑と期限切れの認証はやり直し、続けて断られたらログインを求める", async () => {
    const wait = async () => undefined;
    answers = [503, 429, 401];
    await call("https://x/?privateExtendedProperty=itemType%3Dquiz", "GET", undefined, wait);
    expect(calls).toEqual(["GET", "GET", "GET", "forget", "GET"]);
    answers = [401, 401];
    await expect(call("https://x/", "GET", undefined, wait)).rejects.toThrow("ログインが必要です");
    answers = [400];
    await expect(call("https://x/", "GET", undefined, wait)).rejects.toThrow("400");
});

test("結果を言葉にする", () => {
    expect([describeResult({ ...none, added: 2, changed: 1 }), describeResult(none), describeResult({ ...none, missed: 2 })]).toEqual(["2件をカレンダーに追加、1件を更新しました", "カレンダーは最新です", "2件の講義は締切を取得できませんでした。時間をおいて、もう一度同期してください"]);
});
