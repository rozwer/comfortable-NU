/** @jest-environment jsdom */
import { assignmentState, createAssignments, sortAssignments } from "../features/tact/assignments";
import { timeLeft } from "../features/tact/reader";
import { richText } from "../features/shared/rich-text";

const now = Date.UTC(2026, 0, 20);
const HOUR = 3600;
const at = (hours: number) => ({ epochSecond: now / 1000 + hours * HOUR });
const make = (title: string, due: number, more: any = {}) => ({ id: title, title, dueTime: at(due), closeTime: at(due), openTime: at(-999), submissions: [{}], ...more });
const html = (source: string) => {
    const div = document.createElement("div");
    div.append(richText(source));
    return div;
};

test("提出・返却・オンライン提出なし・締め切りを見分ける", () => {
    const label = (item: any) => { const { label, group } = assignmentState(item, now); return `${group}:${label}`; };
    expect(label(make("a", 5))).toBe("0:未提出");
    expect(assignmentState(make("a", -1, { closeTime: at(5) }), now)).toMatchObject({ label: "未提出", group: 0, late: true });
    expect(label(make("a", -5))).toBe("2:未提出");
    expect(label(make("a", 5, { submissions: [{ dateSubmitted: "x" }] }))).toBe("1:提出済み");
    expect(label(make("a", -5, { submissions: [{ dateSubmitted: "x", late: true }] }))).toBe("1:提出済み（遅れ）");
    expect(label(make("a", -5, { submissions: [{ returned: true }] }))).toBe("1:返却済み");
    expect(label(make("a", 5, { submissionType: "NON_ELECTRONIC_ASSIGNMENT_SUBMISSION" }))).toBe("0:オンライン提出なし");
    expect(label(make("a", 50, { openTime: at(5) }))).toBe("0:公開前");
});

test("これから出すものを締切の近い順に、終わったものは新しい順に並べる", () => {
    const done = { submissions: [{ dateSubmitted: "x" }] };
    const list = [make("済1", -50, done), make("第10回", 90), make("終", -5), make("済2", -10, done), make("急ぎ", 2), make("第2回", 90)];
    expect(sortAssignments(list, now).map(item => item.title)).toEqual(["急ぎ", "第2回", "第10回", "済2", "済1", "終"]);
});

test("残り時間", () => {
    expect([30 * 60, 5 * HOUR, 47 * HOUR, 72 * HOUR, -1].map(s => timeLeft(now + s * 1000, now))).toEqual(["あと30分", "あと5時間", "あと47時間", "あと3日", ""]);
});

test("本文は段落・表・強調を残し、スクリプトやイベントを落とす", () => {
    const body = html(`<p style="color:red;font-size:40px" onclick="x()">重要</p><script>x()</script><table><tr><td colspan="2" onload="x()">表</td></tr></table>
        <img src="/a.png" onerror="x()"><a href="javascript:x()">悪い</a><iframe src="https://a.example"></iframe><o:p>Word</o:p>`);
    expect(body.querySelector("p")!.getAttribute("style")).toBe("color: red;");
    expect(body.querySelector("td")!.getAttribute("colspan")).toBe("2");
    expect(body.innerHTML).not.toMatch(/on\w+=|script|iframe/i);
    expect(body.textContent).toContain("Word");
});

test("URL をリンクにし、文末の記号は含めない", () => {
    const links = (source: string) => Array.from(html(source).querySelectorAll("a"), a => a.getAttribute("href"));
    expect(links("詳細は https://a.example/x?y=1。または(https://b.example/z_(1)).")).toEqual(["https://a.example/x?y=1", "https://b.example/z_(1)"]);
    expect(links('<a href="https://a.example/">https://a.example/</a>')).toEqual(["https://a.example/"]);
    expect(html("前 https://a.example/ 後").textContent).toBe("前 https://a.example/ 後");
});

test("返却された課題の評価とコメント、添付を本文に出す", () => {
    const reader = createAssignments(() => "", async () => undefined);
    reader.show([make("<b>第1回</b>", -5, {
        maxGradePoint: "10.00", attachments: [{ name: '<img src=x onerror="x()">.pdf', url: "/a.pdf", size: 2048 }],
        submissions: [{ returned: true, dateSubmitted: "x", grade: "8.50", feedbackComment: "<p>よくできました</p>" }],
    })]);
    const text = reader.element.textContent;
    expect(text).toContain("<b>第1回</b>");
    expect(text).toContain("8.5 / 10");
    expect(text).toContain("よくできました");
    expect(reader.element.querySelector("img")).toBeNull();
});
