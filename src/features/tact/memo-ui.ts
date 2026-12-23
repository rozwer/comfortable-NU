/** 講義メモの画面。左の一覧から選び、右でそのまま書く。書いた内容は自動で保存する。 */
import { fetchCourse } from "../api/fetch";
import { icon } from "../shared/icons";
import { createLogger } from "../../utils/logger";
import { archiveMemo, deleteMemo, editMemo, linksIn, loadMemos, Memo, mergeMemos, newMemo, saveMemo, titleOf, toMarkdown, waiting, watchMemos } from "./memo";
import { normalize } from "./notice-text";
import { make, Reader, section, shortDate } from "./reader";

const logger = createLogger("memo");
const FAILED = "保存できませんでした。内容を控えてから、開き直してください。";
export const OPEN_MEMO = "cnu-open-memo";
export const OPEN_NOTICE = "cnu-open-notice";
/** ほかの画面からメモを開く。id が無ければ draft の内容で作る。 */
export interface MemoRequest { id?: string; draft?: { courseId: string; courseName: string; text: string; notice?: Memo["notice"] } }
export const openMemo = (detail: MemoRequest) => document.dispatchEvent(new CustomEvent(OPEN_MEMO, { detail }));
export const openNotice = (key: string) => document.dispatchEvent(new CustomEvent(OPEN_NOTICE, { detail: key }));

export class MemoUI {
    readonly element: HTMLElement;
    private reader: Reader<Memo>;
    private memos: Memo[] = [];
    private courseId = location.pathname.match(/\/site\/([^/]+)/)?.[1] ?? "";
    private onlyCourse = false;
    private inArchive = false;
    private words: string[] = [];
    private timer: ReturnType<typeof setTimeout> | undefined;
    private unsaved = new Set<Memo>();
    private saving = new Set<Memo>();
    private status = make("span", "is-muted");
    private done = make("div", "cs-reader-done");
    private scopeButtons: HTMLButtonElement[];
    private archiveButton: HTMLButtonElement;
    private exportButton: HTMLButtonElement;

    constructor(request: MemoRequest = {}) {
        if (!fetchCourse().some(({ id, name }) => id === this.courseId && name !== "Home")) this.courseId = "";
        const scopes = make("span", "cs-reader-scopes");
        scopes.setAttribute("role", "group");
        this.scopeButtons = [false, true].map(only => this.button(only ? "この講義" : "すべての講義", () => {
            this.onlyCourse = only;
            this.render();
        }));
        scopes.append(...this.scopeButtons);
        scopes.hidden = !this.courseId;
        this.archiveButton = this.button("アーカイブ", () => {
            this.inArchive = !this.inArchive;
            this.done.hidden = true;
            this.render();
        });
        this.exportButton = this.button("書き出す", () => this.export());
        this.exportButton.title = "表示中のメモを Markdown のファイルに保存します";
        const add = this.button("新しいメモ", () => this.create(newMemo(this.courseId, this.nameOf(this.courseId))));
        add.classList.replace("cs-reader-action", "cs-reader-primary");
        const search = make("label", "cs-reader-search");
        search.innerHTML = `${icon("search")}<input type="search" placeholder="メモ・講義名を検索" aria-label="メモを検索">`;
        search.addEventListener("input", event => {
            this.words = normalize((event.target as HTMLInputElement).value).split(/\s+/).filter(Boolean);
            this.render();
        });
        this.reader = new Reader<Memo>({
            empty: "メモはまだありません。「新しいメモ」から書けます。",
            heading: false,
            onReload: () => this.load(),
            tools: [scopes, this.archiveButton],
            filters: [add, search, this.exportButton],
            summary: rows => `${this.inArchive ? "アーカイブ" : "メモ"} ${rows.length}件`,
            row: memo => ({ id: memo.id, title: titleOf(memo), sub: [memo.courseName || "講義なし", memo.session ? `第${memo.session}回` : "", shortDate(memo.updatedAt)].filter(Boolean).join("　") }),
            detail: memo => this.editor(memo),
        });
        this.done.hidden = true;
        this.done.setAttribute("role", "status");
        this.status.setAttribute("role", "status");
        this.reader.element.querySelector(".cs-explorer-bar")!.after(this.done);
        this.element = make("div", "folder-ui-container cs-memo");
        this.element.append(this.reader.element);
        window.addEventListener("pagehide", () => void this.flush());
        const stop = watchMemos(stored => {
            if (!this.element.isConnected && !this.unsaved.size) return stop();
            const { memos, changed } = mergeMemos(this.memos, stored, memo => this.unsaved.has(memo) || this.saving.has(memo));
            this.memos = memos;
            if (changed) this.keepFocus(() => this.render());
        });
        void this.load().then(() => {
            const { id, draft } = request;
            if (draft) return this.create(newMemo(draft.courseId, draft.courseName, draft.text, draft.notice));
            const memo = this.memos.find(memo => memo.id === id);
            if (!memo) return;
            this.inArchive = !!memo.archived;
            this.render();
            this.reader.choose(memo.id);
        });
    }

    private nameOf = (courseId: string) => fetchCourse().find(({ id }) => id === courseId)?.name ?? "";

    private button(label: string, run: () => void): HTMLButtonElement {
        const button = make("button", "cs-reader-action", label) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    }

    private async load(): Promise<void> {
        try {
            if (!await this.flush()) {
                this.render();
                this.status.textContent = FAILED;
                return;
            }
            this.memos = await loadMemos();
            this.render();
        } catch (error) {
            logger.error("メモの読み込みに失敗:", error);
            this.reader.message("メモを読み込めませんでした。右上の再読み込みをお試しください。");
        }
    }

    private visible = () => this.memos.filter(memo => !!memo.archived === this.inArchive && (!this.onlyCourse || memo.courseId === this.courseId)
        && this.words.every(word => normalize(`${memo.courseName}\n${memo.text}`).includes(word))).sort((a, b) => b.updatedAt - a.updatedAt);

    private render(): void {
        const memos = this.visible();
        if (memos.length || !(this.inArchive || this.words.length)) this.reader.show(memos);
        else this.reader.message(this.words.length ? "条件に合うメモはありません" : "アーカイブしたメモはありません");
        this.scopeButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(!!index === this.onlyCourse)));
        this.archiveButton.setAttribute("aria-pressed", String(this.inArchive));
        this.exportButton.disabled = !memos.length;
    }

    /** 書いている途中で一覧が変わっても、カーソルの位置を保つ */
    private keepFocus(run: () => void): void {
        const area = document.activeElement;
        const at = area instanceof HTMLTextAreaElement && this.element.contains(area) ? [area.selectionStart, area.selectionEnd] : undefined;
        const id = at && (area as HTMLTextAreaElement).dataset.id;
        run();
        const next = at && this.element.querySelector<HTMLTextAreaElement>(".cs-memo-text");
        // 書いていたメモが一覧から外れた時は、代わりに出たメモへカーソルを移さない。
        if (!next || next.dataset.id !== id) return;
        next.focus({ preventScroll: true });
        next.setSelectionRange(at[0], at[1]);
    }

    private create(memo: Memo): void {
        void this.flush();
        this.memos = this.memos.filter(({ text }) => text.trim()); // 書かずに置いた新しいメモは片付ける
        this.memos.push(memo);
        this.inArchive = false;
        this.words = [];
        this.reader.element.querySelector<HTMLInputElement>(".cs-reader-search input")!.value = "";
        if (memo.courseId !== this.courseId) this.onlyCourse = false;
        this.done.hidden = true;
        this.render();
        this.reader.choose(memo.id);
        if (memo.text) this.keep(memo);
        const area = this.reader.element.querySelector<HTMLTextAreaElement>(".cs-memo-text")!;
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
    }

    private editor(memo: Memo): (Node | undefined)[] {
        const tools = make("p", "cs-reader-archive");
        const archive = this.button(memo.archived ? "一覧に戻す" : "アーカイブ", () => void this.move(memo, !memo.archived));
        archive.insertAdjacentHTML("afterbegin", icon("archive"));
        const remove = this.button("削除", () => void this.remove(memo));
        remove.insertAdjacentHTML("afterbegin", icon("trash"));
        const { notice } = memo;
        tools.append(...(notice ? [this.button("もとのお知らせを開く", () => void this.flush().then(() => openNotice(notice.key)))] : []), archive, remove, this.status);
        this.status.textContent = "";

        const course = make("select", "cs-memo-course") as HTMLSelectElement;
        course.setAttribute("aria-label", "講義");
        const options = new Map([["", "講義なし"], ...fetchCourse().filter(({ name }) => name !== "Home").map(({ id, name }): [string, string] => [id, name ?? id])] as [string, string][]);
        if (!options.has(memo.courseId)) options.set(memo.courseId, memo.courseName || memo.courseId);
        options.forEach((name, id) => course.append(new Option(name, id, false, id === memo.courseId)));
        course.addEventListener("change", () => {
            editMemo(memo, { courseId: course.value, courseName: course.value ? options.get(course.value)! : "" });
            this.touch(memo);
        });

        const text = make("textarea", "cs-memo-text") as HTMLTextAreaElement;
        text.setAttribute("aria-label", "メモの内容");
        text.placeholder = "1行目が題になります";
        text.value = memo.text;
        text.dataset.id = memo.id;
        const links = make("div");
        const showLinks = () => {
            const urls = linksIn(memo.text);
            links.replaceChildren(...(urls.length ? [section("リンク", ...urls.map(url => {
                const link = make("a", "cs-memo-link", url) as HTMLAnchorElement;
                link.href = url;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                return link;
            }))] : []));
        };
        showLinks();
        text.addEventListener("input", () => {
            editMemo(memo, { text: text.value });
            this.touch(memo);
            showLinks();
        });
        return [tools, course, text, links];
    }

    /** すぐに保存する。できなければ、書いた分と同じく次の機会にもう一度保存する。 */
    private keep(memo: Memo): void {
        this.unsaved.add(memo);
        void this.flush();
    }

    /** 打つ手が止まったら保存する */
    private touch(memo: Memo): void {
        memo.updatedAt = Date.now();
        this.reader.refresh(memo);
        this.unsaved.add(memo);
        waiting.add(this.flush);
        this.status.textContent = "";
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.flush(), 400);
    }

    /** すべて保存できたら true。できなかった分は残し、次の機会にもう一度保存する。 */
    private flush = async (): Promise<boolean> => {
        if (this.timer) clearTimeout(this.timer);
        waiting.delete(this.flush);
        const memos = Array.from(this.unsaved);
        this.unsaved.clear();
        const failed = (await Promise.all(memos.map(async memo => await this.save(memo) ? [] : [memo]))).flat();
        failed.forEach(memo => this.unsaved.add(memo));
        if (failed.length) waiting.add(this.flush);
        return !failed.length;
    };

    private async save(memo: Memo): Promise<boolean> {
        try {
            this.saving.add(memo);
            if (await saveMemo(memo)) {
                if (!memo.text.trim()) this.memos = this.memos.filter(own => own !== memo); // 別のタブで消された
                this.keepFocus(() => this.render());
            }
            if (!this.unsaved.size) this.status.textContent = memo.text.trim() ? "保存しました" : "";
            return true;
        } catch (error) {
            logger.error("メモを保存できませんでした", error);
            this.status.textContent = FAILED;
            return false;
        } finally {
            this.saving.delete(memo);
        }
    }

    private async move(memo: Memo, archived: boolean): Promise<void> {
        if (!await this.flush()) return;
        try {
            await archiveMemo(memo.id, archived);
        } catch (error) {
            logger.error("メモを片付けられませんでした", error);
            this.status.textContent = archived ? "アーカイブできませんでした" : "一覧に戻せませんでした";
            return;
        }
        memo.archived = archived;
        this.render();
        this.showDone(archived ? "アーカイブしました" : "一覧に戻しました", () => this.move(memo, !archived));
    }

    private async remove(memo: Memo): Promise<void> {
        await this.flush();
        try {
            await deleteMemo(memo.id);
        } catch (error) {
            logger.error("メモを削除できませんでした", error);
            this.status.textContent = "削除できませんでした";
            return;
        }
        this.memos = this.memos.filter(({ id }) => id !== memo.id);
        this.render();
        this.showDone(`「${titleOf(memo)}」を削除しました`, async () => {
            this.memos.push(memo);
            this.render();
            this.reader.choose(memo.id);
            this.done.hidden = true;
            this.keep(memo);
        });
    }

    private showDone(text: string, undo: () => Promise<void>): void {
        this.done.replaceChildren(make("span", "", text), this.button("元に戻す", () => void undo()));
        this.done.hidden = false;
    }

    private export(): void {
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([toMarkdown(this.visible())], { type: "text/markdown" }));
        link.href = url;
        link.download = `${this.onlyCourse ? this.nameOf(this.courseId).replace(/[\\/:*?"<>|]/g, "_") : "講義メモ"}.md`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
}
