/** @jest-environment jsdom */
import { cached, cleanCache, eachLimited } from "../features/cache";
import { checkNewFiles, getNewFileFlags, markFilesSeen } from "../features/newFileDetection";

const host = "tact.ac.thers.ac.jp";
let store: Record<string, any>;
let failWrites = 0;
const originalFetch = global.fetch;
const copy = (data: any) => JSON.parse(JSON.stringify(data));
beforeEach(() => {
    store = {};
    failWrites = 0;
    localStorage.clear();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const runtime: any = {};
    (global as any).chrome = { runtime, storage: { local: {
        get: (key: string | null, done?: (data: any) => void) => {
            const data = copy(key === null ? store : key in store ? { [key]: store[key] } : {});
            return done ? done(data) : Promise.resolve(data);
        },
        set: (data: any, done: () => void) => {
            if (failWrites-- > 0) runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
            else Object.assign(store, copy(data));
            done();
            delete runtime.lastError;
        },
        remove: async (keys: string | string[]) => { ([] as string[]).concat(keys).forEach(key => delete store[key]); },
    } } };
});
afterEach(() => { jest.restoreAllMocks(); global.fetch = originalFetch; });

const age = (key: string, ms: number) => { store[`cache:${key}`].at -= ms; };

test("期限内は取り直さず、切れたら前回分を先に出して取り直す", async () => {
    const load = jest.fn().mockResolvedValueOnce("古い").mockResolvedValueOnce("新しい");
    await cached("a", 1000, load);
    expect(await cached("a", 1000, load)).toEqual({ data: "古い", failed: false });
    expect(load).toHaveBeenCalledTimes(1);
    age("a", 2000);
    const stale = jest.fn();
    expect(await cached("a", 1000, load, stale)).toEqual({ data: "新しい", failed: false });
    expect(stale).toHaveBeenCalledWith("古い");
});

test("失敗したら前回分を返し、次も取り直す。前回分が無ければ失敗にする", async () => {
    const down = () => Promise.reject(new Error("offline"));
    await expect(cached("a", 1000, down)).rejects.toThrow("offline");
    await cached("a", 1000, async () => "前回");
    age("a", 2000);
    expect(await cached("a", 1000, down)).toEqual({ data: "前回", failed: true });
    expect(await cached("a", 1000, async () => "復帰")).toEqual({ data: "復帰", failed: false });
});

test("同時に頼まれた取得は 1 回で済ませる", async () => {
    const load = jest.fn(async () => 1);
    await Promise.all([cached("a", 0, load), cached("a", 0, load)]);
    expect(load).toHaveBeenCalledTimes(1);
});

test("容量不足では取り置きだけを空け、取れた内容はそのまま返す", async () => {
    store[host] = { personalFolders: [{ id: "p" }] };
    store["cache:old"] = { at: Date.now(), data: 1 };
    failWrites = 1;
    expect((await cached("a", 0, async () => "資料")).data).toBe("資料");
    expect(Object.keys(store).sort()).toEqual(["cache:a", host]);
});

test("以前の版の取り置きと 30 日前のものを消し、メモは残す", async () => {
    const id = "0f0e1d2c-1111-2222-3333-444455556666";
    [`assignment-detail-${id}`, `assignment-detail-time-${id}`, "assignment-cache-n_1", "cs-submission-tracker-cache-time", "lecture-notes", "tact-file-system-n_1"]
        .forEach(key => localStorage.setItem(key, "1"));
    store["cache:old"] = { at: Date.now() - 31 * 864e5, data: 1 };
    store["cache:new"] = { at: Date.now(), data: 1 };
    await cleanCache();
    expect(Object.keys(localStorage).sort()).toEqual(["lecture-notes", "tact-file-system-n_1"]);
    expect("cache:old" in store).toBe(false);
    expect("cache:new" in store).toBe(true);
});

test("同時に動く数を抑え、結果の順を保つ", async () => {
    let active = 0;
    let most = 0;
    const result = await eachLimited([5, 1, 4, 2, 3], 2, async n => {
        most = Math.max(most, ++active);
        await new Promise(done => setTimeout(done, n));
        active--;
        return n * 10;
    });
    expect(result).toEqual([50, 10, 40, 20, 30]);
    expect(most).toBe(2);
});

test("TACT の更新日時で新着に印を付け、開いたら消す", async () => {
    const item = (modifiedDate: string, type = "application/pdf") => ({ title: modifiedDate, type, container: "/", modifiedDate });
    let items = [item("20251001000000000")];
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ content_collection: items }) })) as any;
    const check = async () => {
        if (store["cache:content:n_1"]) age("content:n_1", 864e5);
        await checkNewFiles(host, ["n_1"]);
        return (await getNewFileFlags(host)).n_1;
    };
    expect(await check()).toBeFalsy(); // 初回は既読扱い
    items = [...items, item("20251002000000000", "collection")];
    expect(await check()).toBeFalsy(); // フォルダは数えない
    items = [...items, item("20251003000000000")];
    expect(await check()).toBe(true);
    await markFilesSeen(host, "n_1", items as any);
    expect(await check()).toBe(false);
    // 以前の版が秒で残した時刻も使える
    store[host].fileCheckedTimestamps.n_1 = Date.UTC(2025, 9, 2) / 1000;
    expect(await check()).toBe(true);
});
