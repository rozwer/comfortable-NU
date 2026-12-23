import { fromOld, linksIn, newMemo, titleOf, toMarkdown } from "../features/tact/memo";

test("以前のメモを、リンクも含めて本文へ移す", () => {
    const [memo] = fromOld([{ id: "n1", lectureId: "c", lectureName: "回路", note: "予習\n3章", links: [{ url: "https://a.jp/1", title: "リンク 1" }, { url: "https://a.jp/2", title: "資料" }], createdAt: "2026-04-01T00:00:00Z", updatedAt: "2026-04-02T00:00:00Z" }, null]);
    expect(memo).toMatchObject({ id: "n1", courseId: "c", courseName: "回路", text: "予習\n3章\n\nhttps://a.jp/1\n資料 https://a.jp/2", updatedAt: Date.parse("2026-04-02T00:00:00Z") });
    expect(titleOf(memo)).toBe("予習");
    expect(linksIn(memo.text)).toEqual(["https://a.jp/1", "https://a.jp/2"]);
    expect(fromOld("壊れたデータ")).toEqual([]);
});

test("講義ごとに Markdown へまとめる", () => {
    const memos = [newMemo("a", "回路", "\n予習\n3章"), newMemo("", "", "買い物"), newMemo("a", "回路", "復習")];
    expect(toMarkdown(memos).replace(/更新: .*/g, "更新")).toBe("# 回路\n\n## 予習\n\n更新\n\n3章\n\n## 復習\n\n更新\n\n# 講義なし\n\n## 買い物\n\n更新\n");
});
