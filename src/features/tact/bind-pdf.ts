/** PDF と画像を、しおり付きの 1 冊の PDF に綴じる。 */
import { fileBytes } from "../shared/save";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFPage, PDFRef } from "pdf-lib";

const EXTENSIONS = /\.(pdf|png|jpe?g|gif|webp|bmp)$/i;
export const canBind = (name: string) => EXTENSIONS.test(name);

const A4 = [595.28, 841.89];
const MARGIN = 24;
const LONGEST = 2400;

/** 画像を JPEG にそろえる。スマホで撮った写真の向きもここで直る。 */
async function toJpeg(data: Blob): Promise<ArrayBuffer> {
    const image = await createImageBitmap(data);
    const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff"; // 透明な部分が黒くならないようにする
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!jpeg) throw new Error("画像を読めません");
    return jpeg.arrayBuffer();
}

interface Mark { title: string; page: PDFRef; children: Mark[] }

export class Book {
    private marks: Mark[] = [];
    private constructor(private doc: PDFDocument) {}

    static async create(title: string): Promise<Book> {
        const doc = await PDFDocument.create();
        doc.setTitle(title);
        return new Book(doc);
    }

    get pages(): number { return this.doc.getPageCount(); }

    /** chapter: 大きいしおり（第1回 など）。読めない資料は例外にし、それまでに綴じた分は変えない。 */
    async add(chapter: string, name: string, data: Blob): Promise<void> {
        const first = /\.pdf$/i.test(name) ? await this.addPdf(await data.arrayBuffer()) : await this.addImage(await toJpeg(data));
        const mark: Mark = { title: name.replace(EXTENSIONS, ""), page: first.ref, children: [] };
        const last = this.marks[this.marks.length - 1];
        if (last?.title === chapter) last.children.push(mark);
        else this.marks.push({ title: chapter, page: first.ref, children: [mark] });
    }

    private async addPdf(data: ArrayBuffer): Promise<PDFPage> {
        const source = await PDFDocument.load(fileBytes(data), { ignoreEncryption: true, updateMetadata: false, parseSpeed: 1500 })
            .catch(() => { throw new Error("PDFとして読めません"); });
        // 暗号化されたまま写すと白紙になる。
        if (source.isEncrypted) throw new Error("保護されたPDFです");
        const pages = await this.doc.copyPages(source, source.getPageIndices());
        if (!pages.length) throw new Error("ページがありません");
        pages.forEach(page => this.doc.addPage(page));
        return pages[0];
    }

    private async addImage(jpeg: ArrayBuffer): Promise<PDFPage> {
        const image = await this.doc.embedJpg(fileBytes(jpeg));
        const [width, height] = image.width > image.height ? [A4[1], A4[0]] : A4;
        const size = image.scaleToFit(width - MARGIN * 2, height - MARGIN * 2);
        const page = this.doc.addPage([width, height]);
        page.drawImage(image, { x: (width - size.width) / 2, y: (height - size.height) / 2, ...size });
        return page;
    }

    async save(): Promise<Blob> {
        const { context, catalog } = this.doc;
        const root = context.nextRef();
        const top = this.outline(this.marks, root);
        context.assign(root, context.obj({ Type: "Outlines", ...top }));
        catalog.set(PDFName.of("Outlines"), root);
        catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines")); // 開いた時に、しおりを出す
        return new Blob([await this.doc.save({ objectsPerTick: 2000 })], { type: "application/pdf" });
    }

    private outline(marks: Mark[], parent: PDFRef): Record<string, any> {
        const { context } = this.doc;
        const refs = marks.map(() => context.nextRef());
        marks.forEach(({ title, page, children }, index) => {
            const dict = context.obj({ Parent: parent, Dest: [page, "XYZ", null, null, null], ...children.length ? this.outline(children, refs[index]) : {} }) as PDFDict;
            dict.set(PDFName.of("Title"), PDFHexString.fromText(title));
            if (index) dict.set(PDFName.of("Prev"), refs[index - 1]);
            if (index < refs.length - 1) dict.set(PDFName.of("Next"), refs[index + 1]);
            context.assign(refs[index], dict);
        });
        return { First: refs[0], Last: refs[refs.length - 1], Count: marks.reduce((sum, { children }) => sum + 1 + children.length, 0) };
    }
}

/** [1, 2, 3, 5] を「第1-3,5回」にする */
export function rangeName(numbers: number[]): string {
    const runs: number[][] = [];
    numbers.filter(Boolean).forEach(no => {
        const last = runs[runs.length - 1];
        if (last && last[1] === no - 1) last[1] = no;
        else runs.push([no, no]);
    });
    return runs.length ? `第${runs.map(([from, to]) => from === to ? from : `${from}-${to}`).join(",")}回` : "講義全体";
}
