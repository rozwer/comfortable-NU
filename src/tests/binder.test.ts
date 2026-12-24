import { bind, currentSession, Item, maybe, parsePlan, surely } from "../features/tact/binder";
import { Course } from "../features/tact/timetable-data";

const course = (term: string, slots: string[], year = "2026"): Course => ({ id: "n_2026_0000001", title: "回路", year, term, slots, url: "" });
const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour).getTime();
let id = 0;
const item = (kind: Item["kind"], title: string, time?: number, more: Partial<Item> = {}): Item => ({ key: `k${id++}`, kind, title, time, data: {}, ...more });
const placeOf = (sessions: ReturnType<typeof bind>, title: string) => sessions.find(({ items }) => items.some(item => item.title === title))?.no;
const day = (time?: number) => { const d = new Date(time!); return `${d.getMonth() + 1}/${d.getDate()}`; };

test("回の番号を読む", () => {
    expect(["第3回 資料.pdf", "第１０回", "Lecture05.pptx", "week 2", "4回目の授業"].map(surely)).toEqual([3, 10, 5, 2, 4]);
    expect(["03_回路.pdf", "スライド7.pdf", "No.4", "12章まとめ"].map(maybe)).toEqual([3, 7, 4, 12]);
    expect(["2026年度.pdf", "10月の予定", "資料 2026-10-05.pdf", "ver1.2", "10/5"].map(name => surely(name) ?? maybe(name))).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("番号のある資料から授業日を決め、番号の無いものを公開日で割り当てる。休講の後はずらす", () => {
    // 火曜。10/6 が第1回、10/27 は休講で、第4回は 11/3
    const files = [[1, 10, 6], [2, 10, 13], [3, 10, 20], [4, 11, 3], [5, 11, 10], [6, 11, 17]].map(([no, month, date]) => item("file", `第${no}回.pdf`, at(month, date)));
    const sessions = bind(course("秋", ["火2"]), [...files, item("file", "配布資料.pdf", at(11, 9)), item("notice", "教室変更", at(10, 21)), item("file", "昨年の資料.pdf", at(3, 1)),
        item("assignment", "レポート1", at(11, 10, 15)), item("assignment", "レポート3", at(10, 20, 15))]);
    expect([1, 3, 4, 6].map(no => day(sessions[no].date))).toEqual(["10/6", "10/20", "11/3", "11/17"]);
    expect(["配布資料.pdf", "教室変更", "昨年の資料.pdf", "レポート1", "レポート3"].map(title => placeOf(sessions, title))).toEqual([5, 3, 0, 5, 3]);
    expect(sessions).toHaveLength(16);
    expect(currentSession(sessions, at(11, 4))).toBe(5);
    expect(currentSession(sessions, at(11, 10, 20))).toBe(5);
    expect(currentSession(sessions, at(8, 1))).toBeUndefined();
});

test("「第1回レポート」のお知らせは公開日で、「第1回の補足」のお知らせは番号で割り当てる", () => {
    const sessions = bind(course("秋", ["火2"]), [item("notice", "第1回レポートを公開しました", at(11, 11)), item("notice", "第1回の補足", at(11, 11))]);
    expect(placeOf(sessions, "第1回の補足")).toBe(1);
    expect(placeOf(sessions, "第1回レポートを公開しました")).toBeGreaterThan(4);
});

test("まとめて公開した資料は日付の手掛かりにせず、フォルダの番号も読む", () => {
    const sessions = bind(course("春", ["月1", "月2"]), [...[1, 2, 3, 4].map(no => item("file", `第${no}回.pdf`, at(4, 20))), item("file", "問題.pdf", at(4, 1), { folders: ["配布", "第4回"] })]);
    expect(day(sessions[1].date)).toBe("4/13");
    expect(day(sessions[4].date)).toBe("5/11"); // 連休を飛ばす
    expect(placeOf(sessions, "問題.pdf")).toBe(4);
});

test("自分で直した回と第1回の日付を優先する", () => {
    const moved = item("file", "第2回.pdf", at(10, 13));
    const sessions = bind(course("秋１期", ["火2"]), [moved], { start: "2026-10-08", moved: { [moved.key]: 5 } });
    expect(placeOf(sessions, "第2回.pdf")).toBe(5);
    expect([1, 2].map(no => day(sessions[no].date))).toEqual(["10/8", "10/13"]);
    expect(sessions).toHaveLength(9);
});

test("曜日の無い講義でも番号で分ける", () => {
    const sessions = bind(course("春集中", []), [item("file", "第2回.pdf", at(8, 1)), item("file", "案内.pdf", at(8, 1))]);
    expect([placeOf(sessions, "第2回.pdf"), placeOf(sessions, "案内.pdf"), sessions[2].date]).toEqual([2, 0, undefined]);
});

test("シラバスの授業計画を回ごとに読む", () => {
    const plan = parsePlan("授業の計画\n第1回 ガイダンス\n第2回：直流回路\n3. 交流回路\n第4〜5回 過渡現象\n(6) まとめ\n2単位");
    expect(Array.from(plan)).toEqual([[1, "ガイダンス"], [2, "直流回路"], [3, "交流回路"], [4, "過渡現象"], [5, "過渡現象"], [6, "まとめ"]]);
    expect(parsePlan("1. 目的\n2. 方法").size).toBe(0);
});

test("番号が回と合わない演習問題は、1 件ずつ公開されていれば日付で決める", () => {
    const files = [1, 2, 3, 4, 5, 6].map(no => item("file", `第${no}回.pdf`, at(10, 6 + 7 * (no - 1))));
    const sessions = bind(course("秋", ["火2"]), [...files, item("file", "演習問題2.pdf", at(11, 10, 15))]);
    expect(placeOf(sessions, "演習問題2.pdf")).toBe(6);
    expect(day(bind(course("秋", ["火2"]), [item("file", "第1回レポート.pdf", at(10, 13))])[1].date)).toBe("10/6");
    expect(day(bind(course("秋", ["火2"]), [item("file", "説明.pdf", at(10, 13), { folders: ["第1回レポート"] })])[1].date)).toBe("10/6");
    const bulk = bind(course("秋", ["火2"]), [...files, ...[1, 2, 3, 4].map(no => item("file", `演習問題${no}.pdf`, at(11, 10, 15)))]);
    expect([1, 4].map(no => placeOf(bulk, `演習問題${no}.pdf`))).toEqual([1, 4]);
});
