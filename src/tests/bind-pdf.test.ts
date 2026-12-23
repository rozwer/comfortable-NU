import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { Book, canBind, rangeName } from "../features/tact/bind-pdf";

const { Blob } = require("buffer"); // eslint-disable-line @typescript-eslint/no-var-requires
(globalThis as any).Blob ??= Blob;
const blob = (bytes: Uint8Array): globalThis.Blob => new Blob([bytes]);
async function pdf(pages: number, edit?: (doc: PDFDocument) => void): Promise<globalThis.Blob> {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pages; i++) doc.addPage([100 + i, 200]);
    edit?.(doc);
    return blob(await doc.save({ useObjectStreams: false }));
}
test("回ごとのしおりを付けて 1 冊に綴じる。読めない資料は飛ばせる", async () => {
    const book = await Book.create("講義");
    await book.add("第1回", "行列式.pdf", await pdf(2));
    await expect(book.add("第1回", "壊れた.pdf", blob(new Uint8Array([1, 2, 3])))).rejects.toThrow("読めません");
    await expect(book.add("第1回", "保護.pdf", await pdf(1, doc => { doc.context.trailerInfo.Encrypt = doc.context.obj({}); }))).rejects.toThrow("保護");
    await book.add("第1回", "演習.PDF", await pdf(1));
    await book.add("第3回", "対角化.pdf", await pdf(3));
    expect(book.pages).toBe(6);

    const doc = await PDFDocument.load(await (await book.save()).arrayBuffer());
    expect(doc.getPages().map(page => page.getWidth())).toEqual([100, 101, 100, 100, 101, 102]);
    const get = (dict: PDFDict, key: string) => dict.lookupMaybe(PDFName.of(key), PDFDict);
    const list = (parent: PDFDict): any[] => {
        const out: any[] = [];
        for (let mark = get(parent, "First"); mark; mark = get(mark, "Next")) {
            const page = (mark.lookup(PDFName.of("Dest")) as any).get(0);
            out.push([mark.lookup(PDFName.of("Title"), PDFHexString).decodeText(), doc.getPages().findIndex(({ ref }) => ref === page), ...list(mark)]);
        }
        return out;
    };
    expect(list(get(doc.catalog, "Outlines")!)).toEqual([["第1回", 0, ["行列式", 0], ["演習", 2]], ["第3回", 3, ["対角化", 3]]]);
});

test("綴じられる形式と、題の付け方", () => {
    expect(["a.pdf", "a.JPG", "a.docx", "a.mp4", "講義ビデオ"].map(canBind)).toEqual([true, true, false, false, false]);
    expect([[1, 2, 3, 5], [0, 4], [0]].map(rangeName)).toEqual(["第1-3,5回", "第4回", "講義全体"]);
});
