/** @jest-environment jsdom */
import { deleteMemo, editMemo, loadMemos, newMemo, saveMemo } from "../features/tact/memo";
import { markAssignmentsRead } from "../features/entity/assignment/saveAssignment";
import { Assignment, AssignmentEntry } from "../features/entity/assignment/types";
import { MemoEntry } from "../features/entity/memo/types";
import { saveNewMemoEntry } from "../features/entity/memo/saveMemo";
import { Course } from "../features/course/types";

let data: Record<string, any>;
const copy = (value: any) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
beforeEach(() => {
    data = {};
    (global as any).chrome = { storage: { local: {
        get: (keys: any, done?: (found: any) => void) => {
            const names = keys == null ? Object.keys(data) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
            const found = Object.fromEntries(names.filter((name: string) => name in data).map((name: string) => [name, copy(data[name])]));
            return done ? done(found) : Promise.resolve(found);
        },
        set: (items: any, done?: () => void) => { Object.assign(data, copy(items)); return done ? done() : Promise.resolve(); }
    } }, runtime: {} };
});

test("別のタブで本文と講義を同時に変えても、両方残る", async () => {
    const memo = newMemo("a", "回路", "予習");
    await saveMemo(memo);
    const a = { ...memo }, b = { ...memo };
    editMemo(a, { text: "予習\n3章" });
    editMemo(b, { courseId: "b", courseName: "数学" });
    b.updatedAt++;
    expect(await saveMemo(a)).toBe(false);
    expect(await saveMemo(b)).toBe(true);
    expect(b.text).toBe("予習\n3章");
    expect(await loadMemos()).toMatchObject([{ text: "予習\n3章", courseId: "b", courseName: "数学" }]);
});

test("消したメモを元に戻せる", async () => {
    const memo = newMemo("a", "回路", "予習");
    await saveMemo(memo);
    editMemo(memo, { text: "復習" });
    await saveMemo(memo);
    await deleteMemo(memo.id);
    await saveMemo(memo);
    expect(await loadMemos()).toMatchObject([{ text: "復習" }]);
});

test("既読にする時、別のタブで一覧に戻した課題を隠し直さない", async () => {
    const course = new Course("c", "回路", "/c"), due = Date.now() / 1000 + 86400;
    const entry = () => new AssignmentEntry("1", "演習", due, due, false);
    const hidden = entry();
    hidden.checkTimestamp = "2099/01/01/00";
    const key = require("../constant").AssignmentsStorage;
    data.host = { [key]: [copy(new Assignment(course, [entry()], false))] };
    await markAssignmentsRead("host", new Assignment(course, [hidden], false));
    expect(data.host[key][0].isRead).toBe(true);
    expect(data.host[key][0].entries[0].checkTimestamp ?? undefined).toBeUndefined();
});

test("2 つのタブで元に戻しても、メモは 1 件のまま", async () => {
    const course = new Course("c", "回路", "/c"), memo = new MemoEntry("m", "教科書", Date.now() / 1000 + 86400, false);
    await saveNewMemoEntry("host", memo, course);
    await saveNewMemoEntry("host", memo, course);
    expect(data.host[require("../constant").MemosStorage][0].entries).toHaveLength(1);
});

test("別のタブで消したメモは、講義を変えただけでは戻らない。本文を書き足した時は残る", async () => {
    const memo = newMemo("a", "回路", "予習");
    await saveMemo(memo);
    const a = { ...memo }, b = { ...memo };
    await deleteMemo(memo.id);
    editMemo(a, { courseId: "b", courseName: "数学" });
    expect(await saveMemo(a)).toBe(true);
    expect(a.text).toBe("");
    expect(await loadMemos()).toEqual([]);
    editMemo(b, { text: "予習\n3章" });
    await saveMemo(b);
    expect(await loadMemos()).toMatchObject([{ text: "予習\n3章" }]);
});

test("既読にする時、別のタブで増えて隠した課題を消さない", async () => {
    const course = new Course("c", "回路", "/c"), due = Date.now() / 1000 + 86400;
    const entry = (id: string) => new AssignmentEntry(id, "演習", due, due, false);
    const hidden = entry("2");
    hidden.checkTimestamp = "2099/01/01/00";
    const key = require("../constant").AssignmentsStorage;
    data.host = { [key]: [copy(new Assignment(course, [entry("1"), hidden], false))] };
    await markAssignmentsRead("host", new Assignment(course, [entry("1")], false));
    expect(data.host[key][0].entries.map(({ id, checkTimestamp }: any) => [id, checkTimestamp ?? null])).toEqual([["1", null], ["2", "2099/01/01/00"]]);
});

test("取得に失敗して保存した一覧に無い講義の課題も、非表示にできる", async () => {
    const course = new Course("c", "回路", "https://x/portal/site/c"), due = Date.now() / 1000 + 86400;
    document.body.innerHTML = '<div class="fav-sites-entry"><div><a href="https://x/portal/site/c" title="回路">回路</a></div></div>';
    data["cache:assignments:c"] = { at: Date.now(), data: [{ id: "1", title: "演習" }] };
    const key = require("../constant").AssignmentsStorage;
    const entry = new AssignmentEntry("1", "演習", due, due, false);
    entry.checkTimestamp = "2099/01/01/00";
    await entry.save("host");
    expect(data.host[key]).toMatchObject([{ course: { id: "c", name: "回路" }, entries: [{ id: "1", checkTimestamp: "2099/01/01/00" }] }]);
    data.host[key] = [];
    await markAssignmentsRead("host", new Assignment(course, [entry], false));
    expect(data.host[key]).toMatchObject([{ course: { id: "c" }, isRead: true, entries: [{ id: "1" }] }]);
});
