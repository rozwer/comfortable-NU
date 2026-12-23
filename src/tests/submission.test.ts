import { rateOf, summarize } from "../features/submissionTracker";

test("提出の有無が分からない課題は除き、締め切られた未提出を数えるか選べる", () => {
    const now = Date.UTC(2026, 6, 1);
    const at = (days: number) => ({ epochSecond: now / 1000 + days * 86400 });
    const A = (title: string, days: number, more = {}) => ({ title, dueTime: at(days), closeTime: at(days), ...more });
    const { items } = summarize({ id: "c", name: "回路" } as any, [
        A("出した", -5, { submissions: [{ dateSubmitted: "x" }] }), A("これから", 5), A("出し忘れ", -3), A("紙", -3, { submissionType: "NON_ELECTRONIC_ASSIGNMENT_SUBMISSION" }), A("公開前", 9, { openTime: at(2) }),
    ], now);
    expect(items.map(({ title }) => title)).toEqual(["これから", "出した", "出し忘れ"]);
    expect(rateOf(items, false)).toEqual({ submitted: 1, total: 2, rate: 50 });
    expect(rateOf(items, true)).toEqual({ submitted: 1, total: 3, rate: 33 });
    expect(rateOf([], true).rate).toBeUndefined();
});
