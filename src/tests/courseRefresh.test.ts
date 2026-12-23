/** @jest-environment jsdom */
import { Course } from "../features/course/types";
import { getAssignments } from "../features/entity/assignment/getAssignment";
import { getQuizzes } from "../features/entity/quiz/getQuiz";
import { courseAssignments } from "../features/tact/coursework";
import { getFetchTime, shouldUseCache } from "../utils";

const host = "tact.ac.thers.ac.jp";
const courses = ["a", "b", "removed"].map(id => new Course(id, id, "/portal/site/" + id));
const due = Math.floor(Date.now() / 1000) + 86400;
const entry = { id: "id", title: "前回", dueTime: due, closeTime: due, hasFinished: false };
const previous = courses.map(course => ({ course, entries: [entry], isRead: true }));
const response = (data: object) => ({ ok: true, json: async () => data } as Response);

let storage: Record<string, any>;
const fetchMock = jest.fn();
const originalFetch = global.fetch;
beforeEach(() => {
    storage = { [host]: { Assignments: previous, Quizzes: previous, AssignmentFetchTime: due - 86400 } };
    jest.spyOn(chrome.storage.local, "get").mockImplementation((_key: any, done?: any) => {
        const data = JSON.parse(JSON.stringify(storage));
        return done ? done(data) : Promise.resolve(data) as any;
    });
    jest.spyOn(chrome.storage.local, "set").mockImplementation((data: any, done: any) => {
        Object.assign(storage, JSON.parse(JSON.stringify(data)));
        done();
    });
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    global.fetch = fetchMock.mockReset();
});
afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
});

test("講義単位の失敗では前回値を残し、正常な空配列と履修外の講義は消す。次回の取得で復帰する", async () => {
    fetchMock.mockResolvedValueOnce(response({ assignment_collection: [] })).mockRejectedValueOnce(new Error("offline"));
    const data = await getAssignments(host, courses.slice(0, 2), false, true);
    expect(data.map(a => a.course.id)).toEqual(["a", "b"]);
    expect(data[0].entries).toEqual([]);
    expect(data[1].entries[0].title).toBe("前回");
    const time = (await getFetchTime(host)).assignment;
    expect(time).toBeNull();
    expect(shouldUseCache(time, Date.now() / 1000, 120)).toBe(false);
    expect((await getAssignments(host, [], true))[1].entries[0].title).toBe("前回");
    fetchMock.mockResolvedValue(response({ assignment_collection: [] }));
    const updated = await getAssignments(host, courses.slice(0, 2), false, true);
    expect(updated[1].entries).toEqual([]);
    expect(shouldUseCache((await getFetchTime(host)).assignment, Date.now() / 1000, 120)).toBe(true);
});

test("JSON以外の応答とHTTPエラーでも小テストの取得が完了し、同期には古い項目を渡さない", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError(); } })
        .mockResolvedValueOnce({ ok: false, status: 503 });
    const forCalendar = await getQuizzes(host, courses.slice(0, 2), false);
    expect(forCalendar).toEqual([]);
    expect((await getFetchTime(host)).quiz).toBeNull();
    expect((await getQuizzes(host, [], true)).map(q => q.course.id)).toEqual(["a", "b"]);
});

test("講義一覧がないページから空の結果で保存内容を上書きしない", async () => {
    await getAssignments(host, [], false);
    expect(storage[host].Assignments).toHaveLength(3);
    expect(fetchMock).not.toHaveBeenCalled();
});

test("課題は画面をまたいで 1 つの取り置きを使い、非表示の印と提出済みは残す", async () => {
    const at = (epochSecond: number) => ({ epochSecond });
    const item = (id: string, title: string, more = {}) => ({ id, title, dueTime: at(due), closeTime: at(due), ...more });
    storage[host].Assignments = [{ course: courses[0], isRead: true, entries: [{ ...entry, checkTimestamp: "2099/01/01/0" }] }];
    fetchMock.mockResolvedValue(response({ assignment_collection: [
        item("id", "変更後"), item("old", "提出済み", { closeTime: at(1), dueTime: at(1), submissions: [{ dateSubmitted: "x", submittedText: "本文" }] }), item("none", "期限なし", { dueTime: undefined, closeTime: undefined }),
    ] }));
    await courseAssignments("a", 0); // 課題タブで開いた
    const [shown] = await getAssignments(host, [], true); // ミニサカイ
    expect(shown.entries.map(({ title }) => title)).toEqual(["変更後", "提出済み", "期限なし"]);
    expect(shown.entries[0].checkTimestamp).toBe("2099/01/01/0");
    await getAssignments(host, courses.slice(0, 1), false, true, 60000);
    expect(fetchMock).toHaveBeenCalledTimes(1); // 期限内なので取り直さない
    expect(JSON.stringify(storage["cache:assignments:a"])).not.toContain("本文");
});

test("取得を待つ間に付けた非表示の印を消さない", async () => {
    storage[host].Assignments = [{ course: courses[0], isRead: true, entries: [entry] }];
    fetchMock.mockImplementation(async () => {
        storage[host].Assignments[0].entries[0].checkTimestamp = "2099/01/01/0";
        return response({ assignment_collection: [{ id: "id", title: "課題", dueTime: { epochSecond: due }, closeTime: { epochSecond: due } }] });
    });
    const [saved] = await getAssignments(host, courses.slice(0, 1), false, true);
    expect(saved.entries[0].checkTimestamp).toBe("2099/01/01/0");
});
