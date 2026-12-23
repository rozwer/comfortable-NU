/** 課題とお知らせに使う、左に一覧・右に本文の画面。 */
import { icon } from "../shared/icons";
import { ContentFile, downloadFiles, isNussLink } from "../shared/tree-ui";
import { createLogger } from "../../utils/logger";
import { formatSize } from "./explorer";

const logger = createLogger("reader");

export type Tone = "error" | "success" | "muted";
export interface ReaderRow { id: string; title: string; sub: string; state?: { label: string; tone: Tone }; group?: string; unread?: boolean }
export interface Attachment { name: string; url: string; size?: number | string }

export class Reader<T> {
    readonly element = document.createElement("div");
    private entries: { row: ReaderRow; item: T }[] = [];
    private selected = "";
    /** 片付けた項目の次に移すための位置 */
    private focusAfter = -1;

    constructor(private options: {
        row: (item: T) => ReaderRow;
        detail: (item: T) => (Node | undefined)[];
        summary: (rows: ReaderRow[]) => string;
        empty: string;
        /** 本文の上に題を出さない */
        heading?: false;
        onReload: () => Promise<void>;
        /** 帯に並べる操作 */
        tools?: HTMLElement[];
        /** 帯の下に並べる、検索と絞り込み */
        filters?: HTMLElement[];
        /** 自分で選んで本文を開いた時。渡した画面では、最初の項目を自動では開かない */
        onRead?: (item: T) => void;
        /** 区分の見出しに置く操作 */
        groupTool?: (group: string) => HTMLElement | undefined;
        /** 一覧や本文での E キー */
        onArchiveKey?: (item: T) => void;
    }) {
        this.element.className = "cs-reader";
        this.element.innerHTML = `
            <div class="cs-explorer-bar">
                <button type="button" class="cs-explorer-tool cs-reader-back" aria-label="一覧へ戻る" title="一覧へ戻る">${icon("back")}</button>
                <span class="cs-reader-summary" role="status"></span>
                <button type="button" class="cs-explorer-tool cs-reader-reload" aria-label="再読み込み" title="再読み込み">${icon("refresh")}</button>
            </div>
            <div class="cs-reader-body">
                <div class="cs-reader-list"></div>
                <article class="cs-reader-detail" tabindex="-1"></article>
            </div>`;
        this.find(".cs-reader-reload").before(...(options.tools ?? []));
        if (options.filters) {
            const bar = make("div", "cs-reader-filters");
            bar.append(...options.filters);
            this.find(".cs-explorer-bar").after(bar);
        }
        this.list.addEventListener("click", event => {
            const id = (event.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
            if (id) this.select(id, true);
        });
        this.list.addEventListener("keydown", event => {
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            // 何も選んでいない時は、下キーで先頭へ
            const from = this.selected || (document.activeElement as HTMLElement | null)?.dataset.id;
            const next = step && this.entries[this.entries.findIndex(({ row }) => row.id === from) + step];
            if (!next) return;
            event.preventDefault();
            this.select(next.row.id, false);
            this.current?.focus();
        });
        this.element.addEventListener("keydown", event => {
            const entry = this.entries.find(({ row }) => row.id === this.selected);
            if (event.key.toLowerCase() !== "e" || (event.target as HTMLElement).closest("input, textarea") || event.metaKey || event.ctrlKey || event.altKey || !entry || !this.options.onArchiveKey) return;
            event.preventDefault();
            const index = this.entries.indexOf(entry);
            this.focusAfter = index;
            this.options.onArchiveKey(entry.item);
        });
        this.find(".cs-reader-back").addEventListener("click", () => {
            this.element.classList.remove("is-open");
            this.current?.focus();
        });
        const reload = this.find<HTMLButtonElement>(".cs-reader-reload");
        reload.addEventListener("click", async () => {
            reload.disabled = true;
            this.say("更新しています…");
            await this.options.onReload().catch(error => logger.error("再読み込みエラー:", error));
            reload.disabled = false;
        });
    }

    private find = <E extends HTMLElement>(selector: string) => this.element.querySelector<E>(selector)!;
    private get list() { return this.find(".cs-reader-list"); }
    private get current() { return this.list.querySelector<HTMLElement>("[aria-current]"); }
    private say(text: string): void { this.find(".cs-reader-summary").textContent = text; }

    /** 一覧の代わりに出す文 */
    message(text: string): void {
        this.entries = [];
        this.selected = "";
        this.say("");
        this.element.classList.add("is-empty");
        this.element.classList.remove("is-open");
        this.list.replaceChildren(make("p", "cs-explorer-empty", text));
    }

    updateSummary(notice = ""): void {
        this.say([this.options.summary(this.entries.map(({ row }) => row)), notice].filter(Boolean).join("　"));
    }

    /** 読んでいる項目とスクロール位置は、差し替えても保つ。 */
    show(items: T[], notice = ""): void {
        if (!items.length) return this.message(notice || this.options.empty); // 更新できなかった時に「ありません」と言い切らない
        this.element.classList.remove("is-empty");
        this.entries = items.map(item => ({ row: this.options.row(item), item }));
        this.updateSummary(notice);
        const top = this.list.scrollTop;
        const nodes: Node[] = [];
        let group: string | undefined;
        for (const { row } of this.entries) {
            if (row.group !== group) {
                const head = make("h4", "cs-reader-group");
                head.append(make("span", "", group = row.group));
                const tool = group && this.options.groupTool?.(group);
                if (tool) head.append(tool);
                nodes.push(head);
            }
            const button = make("button", row.unread ? "cs-reader-row is-unread" : "cs-reader-row");
            button.setAttribute("type", "button");
            button.dataset.id = row.id;
            const sub = make("span", "cs-reader-sub");
            sub.append(make("span", "", row.sub));
            if (row.state) sub.append(make("span", `is-${row.state.tone}`, row.state.label));
            button.append(make("span", "cs-reader-title", row.title), sub);
            nodes.push(button);
        }
        this.list.replaceChildren(...nodes);
        this.list.scrollTop = top;
        const keep = this.entries.some(({ row }) => row.id === this.selected);
        if (!keep) this.element.classList.remove("is-open");
        if (keep) return this.open(this.selected, true);
        if (!this.options.onRead) return this.open(this.entries[0].row.id);
        this.selected = "";
        this.find(".cs-reader-detail").replaceChildren(make("p", "cs-explorer-empty", "一覧から選ぶと、ここに本文が出ます"));
        if (this.focusAfter < 0) return;
        const rows = this.list.querySelectorAll<HTMLElement>("[data-id]");
        rows[Math.min(this.focusAfter, rows.length - 1)]?.focus();
        this.focusAfter = -1;
    }

    /** 外から項目を開く */
    choose(id: string): void {
        if (this.entries.some(({ row }) => row.id === id)) this.select(id, true);
    }

    /** 本文はそのままに、一覧の行だけを書き直す */
    refresh(item: T): void {
        const row = this.options.row(item);
        const button = Array.from(this.list.querySelectorAll<HTMLElement>("[data-id]")).find(({ dataset }) => dataset.id === row.id);
        if (!button) return;
        button.querySelector(".cs-reader-title")!.textContent = row.title;
        button.querySelector(".cs-reader-sub span")!.textContent = row.sub;
    }

    /** narrow: 幅の狭い画面で本文へ切り替える */
    private select(id: string, narrow: boolean): void {
        if (narrow) this.element.classList.add("is-open"); // 隠れている間はスクロール位置を変えられない
        this.open(id);
        if (getComputedStyle(this.find(".cs-reader-detail")).display === "none") return; // 幅の狭い画面で一覧だけを見ている間は、読んだことにしない
        this.current?.classList.remove("is-unread");
        this.options.onRead?.(this.entries.find(({ row }) => row.id === id)!.item);
    }

    private open(id: string, keepScroll = false): void {
        this.selected = id;
        this.list.querySelectorAll<HTMLElement>("[data-id]").forEach(row => {
            if (row.dataset.id === id) row.setAttribute("aria-current", "true");
            else row.removeAttribute("aria-current");
        });
        if (!keepScroll) this.current?.scrollIntoView?.({ block: "nearest" });
        const entry = this.entries.find(({ row }) => row.id === id)!;
        const detail = this.find(".cs-reader-detail");
        const top = keepScroll ? detail.scrollTop : 0;
        detail.replaceChildren(...(this.options.heading === false ? [] : [make("h3", "", entry.row.title)]), ...this.options.detail(entry.item).filter((node): node is Node => !!node));
        detail.scrollTop = top;
    }
}

export function make(tag: string, className = "", text = ""): HTMLElement {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
}

/** 見出しと値の組。値の無い行は出さない。 */
export function facts(rows: [string, string | HTMLElement | undefined][]): HTMLElement {
    const list = make("dl", "cs-reader-facts");
    for (const [label, value] of rows) {
        if (!value) continue;
        const dd = make("dd");
        dd.append(value);
        list.append(make("dt", "", label), dd);
    }
    return list;
}

export function section(title: string, ...content: Node[]): HTMLElement {
    const element = make("section");
    element.append(make("h4", "", title), ...content);
    return element;
}

/** 添付の一覧。dir は保存先のフォルダ */
export function attachments(files: Attachment[] | undefined, dir: string, title = "添付ファイル"): HTMLElement | undefined {
    if (!files?.length) return undefined;
    const status = make("p", "cs-reader-status");
    status.setAttribute("role", "status");
    const element = make("section", "cs-reader-files");
    const save = async (targets: Attachment[]) => {
        const buttons = Array.from(element.querySelectorAll("button"));
        buttons.forEach(button => { button.disabled = true; });
        try {
            const count = await downloadFiles(targets.map(({ url, name }): ContentFile => ({ url, filename: name || "file", dir })), {
                onProgress: ({ index, total, name }) => { status.textContent = `保存しています… ${index + 1}/${total}　${name}`; },
            });
            status.textContent = count ? `${count}件を保存しました` : "";
        } catch (error) {
            logger.error("添付ファイルを保存できませんでした", error);
            status.textContent = "保存できませんでした。もう一度お試しください。";
        } finally {
            buttons.forEach(button => { button.disabled = false; });
        }
    };
    const head = make("h4", "", title);
    if (files.length > 1) {
        const all = make("button", "cs-reader-action", `${files.length}件をまとめて保存`);
        all.setAttribute("type", "button");
        all.addEventListener("click", () => void save(files));
        head.append(all);
    }
    const list = make("ul");
    for (const file of files) {
        const item = make("li");
        item.innerHTML = icon("file");
        const link = make("a", "", file.name || "名前のないファイル") as HTMLAnchorElement;
        if (/^(https?:|\/)/.test(file.url)) link.href = file.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        item.append(link);
        const size = Number(file.size);
        const nuss = isNussLink(file.url);
        if (size && !nuss) item.append(make("small", "", formatSize(size)));
        if (nuss) item.append(make("small", "", "NUSS"));
        const button = make("button", "cs-explorer-tool");
        button.setAttribute("type", "button");
        button.setAttribute("aria-label", `${file.name}を保存`);
        button.title = "保存";
        button.innerHTML = icon("download");
        button.addEventListener("click", () => void save([file]));
        item.append(button);
        list.append(item);
    }
    element.append(head, list, status);
    return element;
}

const DAYS = "日月火水木金土";
/** 1/20(火) 23:59。今年以外は年も付ける。 */
export function shortDate(time: number | undefined): string {
    if (time === undefined) return "";
    const date = new Date(time);
    const year = date.getFullYear() === new Date().getFullYear() ? "" : `${date.getFullYear()}/`;
    return `${year}${date.getMonth() + 1}/${date.getDate()}(${DAYS[date.getDay()]}) ${date.getHours()}:${("0" + date.getMinutes()).slice(-2)}`;
}
export function timeLeft(time: number, now = Date.now()): string {
    const minutes = Math.floor((time - now) / 60000);
    if (minutes < 0) return "";
    if (minutes < 60) return `あと${minutes}分`;
    if (minutes < 48 * 60) return `あと${Math.floor(minutes / 60)}時間`;
    return `あと${Math.floor(minutes / 60 / 24)}日`;
}
