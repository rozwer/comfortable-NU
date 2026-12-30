/** @jest-environment jsdom */
import { codeOf, fetchPage, linksTo, parseSyllabus } from "../features/syllabus/syllabus";
import { linked } from "../features/syllabus/syllabus-ui";

const row = (label: string, value: string) => `<tr><td class="label_kougi">${label}</td><td class="line_y_label"></td><td class="kougi">${value}</td></tr><tr><td class="line_x" colspan="3"></td></tr>`;

test("講義サイトの ID から年度とコードを読む", () => {
    expect(codeOf("n_2025_0846210")).toEqual({ year: "2025", code: "0846210" });
    expect([codeOf("n_2023_Z_0823041"), codeOf("~abc")]).toEqual([undefined, undefined]);
    expect(linksTo('<a href="./08_2025_X320000846210.html">a</a><a href="../top.html">b</a><a href="./08_2025_X320000846210.html">c</a>', "08_2025_")).toEqual(["08_2025_X320000846210.html"]);
});

test("シラバスを読み、よく見る項目を先に出す", () => {
    const { facts, sections } = parseSyllabus(`<table class="syllabus_detail">${[
        row("科目名　【日本語】<br>Course Title", "回路"), row("単位数<br>Credits", "2"),
        row("科目区分【日本語】<br>Course Category", "<table><tr><td>専門科目</td></tr></table>"), row("科目区分【英語】<br>Course Category", "Specialized"),
        row("開講期・開講時間帯<br>Term", "春 月曜日 １時限<br>春 月曜日 ２時限<br>Spring Mon 1<br>Spring Mon 2"),
        row("授業の目的　【日本語】<br>Goals", "目的1\n<br />目的2").replace(/ class="(label_)?kougi"/g, ""), row("授業の目的　【英語】<br>Goals", "Goal"),
        row("教科書【日本語】", ""), row("教科書【英語】", "Book"), row("成績評価の方法と基準【日本語】", "試験"), row("注意事項", ""),
    ].join("")}</table>`, "2025/x.html");
    expect(facts).toEqual([["単位", "2"], ["開講", "春 月曜日 １時限、春 月曜日 ２時限"], ["科目区分", "専門科目"]]);
    expect(sections).toEqual([["成績評価の方法と基準", "試験"], ["教科書", "Book"], ["授業の目的", "目的1\n目的2"]]);
    expect(() => parseSyllabus("<p>工事中</p>", "")).toThrow("読めません");
});

test("シラバス以外のページは取りに行かない", async () => {
    await expect(fetchPage("../secret.html")).rejects.toThrow("シラバス以外");
    await expect(fetchPage("//evil.example/a.html")).rejects.toThrow("シラバス以外");
});

test("本文の URL は、出てきた場所ごとにリンクにする", () => {
    const element = linked("資料 https://a.jp/x/y と https://a.jp/x/y 、トップ https://a.jp/x です");
    expect(Array.from(element.querySelectorAll("a"), link => link.getAttribute("href"))).toEqual(["https://a.jp/x/y", "https://a.jp/x/y", "https://a.jp/x"]);
    expect(element.textContent).toBe("資料 https://a.jp/x/y と https://a.jp/x/y 、トップ https://a.jp/x です");
});
