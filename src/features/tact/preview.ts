/**
 * 資料のプレビュー（macOS のクイックルックと同じ操作）。
 * スペースで開閉し、開いたまま上下キーで次の資料へ移る。
 */
import { icon } from "../shared/icons";
import { ContentFile, fetchFile } from "../shared/tree-ui";

const IMAGES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" };
const MEDIA: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav" };
const TEXT = /^(txt|csv|tsv|md|log|json|xml|html?|css|js|ts|c|h|cpp|hpp|cc|java|py|ipynb|rb|m|r|s|asm|v|sv|vhd|vhdl|tex|bib|sh|yaml|yml|ini)$/;
/** これより大きい資料は、押されるまで読み込まない */
const LARGE = 30 * 1000 * 1000;

const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
export function canPreview(name: string): boolean {
    const ext = extensionOf(name);
    return ext === "pdf" || ext in IMAGES || ext in MEDIA || TEXT.test(ext);
}

export interface PreviewTarget { file: ContentFile; name: string; nuss: boolean; size?: number; sizeText: string }

export class Preview {
    readonly element = document.createElement("div");
    private abort?: AbortController;
    private url?: string;

    constructor(private callbacks: { onClose: () => void; onDownload: () => void }) {
        this.element.className = "cs-explorer-preview";
        this.element.setAttribute("role", "dialog");
        this.element.setAttribute("aria-label", "プレビュー");
        this.element.hidden = true;
        this.element.innerHTML = `
            <div class="cs-explorer-bar">
                <button type="button" class="cs-explorer-tool" data-preview="close" aria-label="プレビューを閉じる" title="閉じる（スペース）">${icon("close")}</button>
                <strong class="cs-explorer-preview-name"></strong>
                <button type="button" class="cs-explorer-download" data-preview="download">ダウンロード</button>
            </div>
            <div class="cs-explorer-preview-body"></div>`;
        this.element.addEventListener("click", event => {
            event.stopPropagation();
            const action = (event.target as HTMLElement).closest<HTMLElement>("[data-preview]")?.dataset.preview;
            if (action === "close") this.callbacks.onClose();
            if (action === "download") this.callbacks.onDownload();
        });
    }

    get isOpen(): boolean { return !this.element.hidden; }

    close(): void {
        this.reset();
        this.element.hidden = true;
    }

    show(target: PreviewTarget): void {
        this.reset();
        this.element.hidden = false;
        this.element.querySelector(".cs-explorer-preview-name")!.textContent = target.name;
        const ext = extensionOf(target.name);
        if (!canPreview(target.name)) return this.message("この形式はプレビューできません。");
        // TACT にある動画と音声は、全部を読み込まずに再生できる。
        if (ext in MEDIA && !target.nuss) return this.media(ext, target.file.url);
        if ((target.size ?? 0) > LARGE) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "cs-explorer-download";
            button.textContent = `読み込んで表示（${target.sizeText}）`;
            button.addEventListener("click", () => void this.load(target, ext));
            this.body.replaceChildren(button);
            return;
        }
        void this.load(target, ext);
    }

    private get body(): HTMLElement { return this.element.querySelector<HTMLElement>(".cs-explorer-preview-body")!; }

    private reset(): void {
        this.abort?.abort();
        this.abort = undefined;
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = undefined;
        this.body.replaceChildren();
    }

    private message(text: string): void {
        const p = document.createElement("p");
        p.className = "cs-explorer-empty";
        p.textContent = text;
        this.body.replaceChildren(p);
    }

    private media(ext: string, url: string): void {
        const media = document.createElement(MEDIA[ext].startsWith("video") ? "video" : "audio");
        media.controls = true;
        media.src = url;
        media.addEventListener("error", () => media.parentElement === this.body && this.message("再生できませんでした。ダウンロードして開いてください。"));
        this.body.replaceChildren(media);
    }

    private async load(target: PreviewTarget, ext: string): Promise<void> {
        const abort = this.abort = new AbortController();
        this.message("読み込んでいます…");
        try {
            const { data } = await fetchFile(target.file, {
                signal: abort.signal,
                onBytes: (loaded, size) => {
                    if (size && !abort.signal.aborted) this.message(`読み込んでいます… ${Math.min(100, Math.round(loaded / size * 100))}%`);
                },
            });
            if (abort.signal.aborted) return;
            if (TEXT.test(ext)) {
                const bytes = await data.slice(0, 1000 * 1000).arrayBuffer();
                if (abort.signal.aborted) return;
                const pre = document.createElement("pre");
                const utf8 = new TextDecoder().decode(bytes);
                // 文字化けの印が出る時は、古い資料に多い Shift_JIS として読む。
                pre.textContent = utf8.slice(0, -4).includes("�") ? new TextDecoder("shift_jis").decode(bytes) : utf8;
                this.body.replaceChildren(pre);
                return;
            }
            // 種類は拡張子から決める。サーバーの申告に従うと、HTML をこのページの権限で開いてしまう。
            const type = ext === "pdf" ? "application/pdf" : IMAGES[ext] ?? MEDIA[ext];
            this.url = URL.createObjectURL(new Blob([data], { type }));
            if (ext in MEDIA) return this.media(ext, this.url);
            const view = document.createElement(ext === "pdf" ? "iframe" : "img");
            view.src = this.url;
            view.title = target.name;
            this.body.replaceChildren(view);
        } catch (error) {
            if (!abort.signal.aborted) this.message(`表示できませんでした。${error instanceof Error ? `（${error.message}）` : ""}`);
        }
    }
}
