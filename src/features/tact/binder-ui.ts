/** バインダーの画面。講義を選ぶと、第1回から順に、その日の資料・課題・お知らせ・メモが並ぶ。 */
import { fetchCourse } from "../api/fetch";
import { getStoredSettings } from "../setting/getSetting";
import { icon } from "../shared/icons";
import { chooseSaveTarget } from "../shared/save";
import { downloadFiles, fetchFile, hasExtension, saveName, TreeNode, withExtension } from "../shared/tree-ui";
import { createLogger } from "../../utils/logger";
import { isAllowed, loadSyllabus } from "../syllabus/syllabus";
import { openSyllabus } from "../syllabus/syllabus-ui";
import { loadNotices } from "./announcements";
import { assignmentDetail, assignmentTime, resultOf, wrap } from "./assignments";
import { clearBell } from "./bell";
import { bind, changeFix, currentSession, Fix, Item, Kind, loadFix, parsePlan, Session } from "./binder";
import { Book, canBind, rangeName } from "./bind-pdf";
import { courseContent } from "./content";
import { courseAssignments } from "./coursework";
import { formatSize } from "./explorer";
import { Inbox, loadInbox, markOf, recordRead } from "./inbox";
import { courseFiles, isNuss, loadNussDetails, lookUpNuss, markSaved, NussDetails, nussKey } from "./library";
import { editMemo, loadMemos, Memo, mergeMemos, newMemo, saveMemo, titleOf, waiting, watchMemos } from "./memo";
import { openMemo } from "./memo-ui";
import { Preview } from "./preview";
import { attachments, make, shortDate } from "./reader";
import { TactApiClient } from "./tact-api";
import { Course, currentTerm, inTerm, normalizeTerm, readCourses, shortTitle } from "./timetable-data";

const logger = createLogger("binder");
const MINUTE = 60 * 1000;

const KINDS = { file: ["file", "資料"], assignment: ["edit", "課題"], notice: ["info", "お知らせ"], memo: ["books", "メモ"] } as const;
const nameOf = (no: number) => no ? `第${no}回` : "講義全体";
const dayOf = (time: number) => shortDate(time).split(" ")[0];
const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, "_");

/** 資料をフォルダの道筋付きで並べる */
export const flatten = (nodes: TreeNode[] = [], folders: string[] = []): Item<TreeNode>[] => nodes.flatMap(node =>
    node.type === "file" ? node.url ? [{ key: `f:${node.url}`, kind: "file" as const, title: node.name, time: node.modified, folders, data: node }] : []
        : flatten(node.children, [...folders, node.name]));

export class BinderUI {
    readonly element = make("div", "folder-ui-container");
    private root = make("div", "cs-reader cs-binder");
    private list = make("div", "cs-binder-list");
    private status = make("span", "cs-reader-summary");
    private courses = readCourses(true);
    private course: Course | undefined;
    private items: Item[] = [];
    private sessions: Session[] = [];
    private fix: Fix = {};
    private plan = new Map<number, string>();
    private inbox: Inbox = { start: 0, last: 0, items: {} };
    private nuss: NussDetails = {};
    private memos: Memo[] = [];
    private selected = new Set<number>();
    private lastChecked = 0;
    private open = new Set<string>();
    private writing = new Set<number>();
    /** 回ごとに、その場で書く欄に出しているメモ */
    private boxed = new Map<number, string>();
    private unsaved = new Map<Memo, ReturnType<typeof setTimeout> | undefined>();
    private saving = new Set<Memo>();
    private download: AbortController | undefined;
    private previewing: Item<TreeNode> | undefined;
    private preview = new Preview({ onClose: () => this.closePreview(), onDownload: () => { if (this.previewing) void this.save([this.previewing]); } });
    private picker = make("select", "cs-binder-course") as HTMLSelectElement;
    private start = make("input") as HTMLInputElement;
    private site = make("a", "cs-reader-action", "講義サイト") as HTMLAnchorElement;
    private saveButton = this.button("資料を保存", () => void (this.download ? this.download.abort() : this.save(this.chosen())), "cs-reader-primary");
    private bindButton = this.button("PDFに綴じる", () => void this.bindBook());
    private clearButton = this.button("選択を解除", () => { this.selected.clear(); this.render(); });
    private reloadButton = this.button("", () => void this.load(true), "cs-explorer-tool");

    constructor() {
        const here = location.pathname.match(/\/site\/([^/]+)/)?.[1];
        const now = currentTerm();
        const today = "日月火水木金土"[new Date().getDay()];
        const current = this.courses.filter(course => inTerm(course, now.year, now.term));
        this.course = this.courses.find(({ id }) => id === here) ?? current.find(({ slots }) => slots.some(slot => slot[0] === today)) ?? current[0] ?? this.courses[0];

        this.picker.setAttribute("aria-label", "講義");
        const order = ({ year, term }: Course) => `${year}${normalizeTerm(term).startsWith("fall") ? 2 : 1}${term}`;
        const groups = new Map<string, HTMLOptGroupElement>();
        this.courses.slice().sort((a, b) => order(b).localeCompare(order(a))).forEach(({ id, title, year, term, slots }) => {
            const label = `${year}年度 ${term}`;
            let group = groups.get(label);
            if (!group) {
                groups.set(label, group = document.createElement("optgroup"));
                group.label = label;
                this.picker.append(group);
            }
            group.append(new Option(`${shortTitle(title)}${slots.length ? `（${slots.join("・")}）` : ""}`, id, false, id === this.course?.id));
        });
        this.picker.addEventListener("change", () => {
            this.course = this.courses.find(({ id }) => id === this.picker.value);
            void this.load();
        });

        this.start.type = "date";
        this.start.setAttribute("aria-label", "第1回の日付");
        this.start.addEventListener("change", () => void this.change(fix => ({ ...fix, start: this.start.value || undefined })));
        const start = make("label", "cs-binder-start");
        start.append("第1回の日付", this.start);
        start.title = "授業日がずれている時に直します。空にすると自動に戻ります";
        this.reloadButton.innerHTML = icon("refresh");
        this.reloadButton.setAttribute("aria-label", "再読み込み");
        this.reloadButton.title = "再読み込み";
        this.status.setAttribute("role", "status");
        const bar = make("div", "cs-explorer-bar"), tools = make("div", "cs-reader-filters");
        bar.append(this.picker, this.site, this.button("シラバス", () => { if (this.course) openSyllabus(this.course.id); }), this.reloadButton);
        tools.append(this.saveButton, this.bindButton, this.clearButton, this.status, start);
        this.root.append(bar, tools, this.list, this.preview.element);
        this.element.append(this.root);
        this.root.addEventListener("keydown", event => {
            if (!this.preview.isOpen || event.key !== "Escape" && event.key !== " ") return;
            event.preventDefault();
            this.closePreview();
        });
        window.addEventListener("pagehide", () => void this.flush());
        const stop = watchMemos(stored => {
            if (!this.element.isConnected && !this.unsaved.size) return stop();
            if (!this.course || !this.sessions.length) return;
            const { memos, changed } = mergeMemos(this.memos, this.ownMemos(stored), this.busy);
            this.memos = memos;
            if (changed) this.keepFocus(() => this.render());
        });
        this.dropTargets();
        if (this.course) void this.load();
        else this.message("講義が見つかりません。TACTの「サイト」に講義があるか確かめてください。");
    }

    private button(label: string, run: () => void, className = "cs-reader-action"): HTMLButtonElement {
        const button = make("button", className, label) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    }

    private busy = (memo: Memo) => this.unsaved.has(memo) || this.saving.has(memo);
    private ownMemos = (memos: Memo[]) => memos.filter(memo => memo.courseId === this.course?.id && !memo.archived);

    private message(text: string): void { this.list.replaceChildren(make("p", "cs-explorer-empty", text)); }

    /** 資料などは、ほかの画面と同じ取り置きから読む。取れなかったものがあっても、残りは出す。 */
    private async load(force = false): Promise<void> {
        const course = this.course!;
        this.site.href = course.url;
        await this.flush();
        if (this.course !== course) return;
        this.reloadButton.disabled = true;
        if (!force) {
            this.items = [];
            this.selected.clear();
            this.open.clear();
            this.writing.clear();
            this.boxed.clear();
            this.memos = [];
            this.plan = new Map();
            this.message("読み込んでいます…");
        }
        this.status.textContent = force ? "更新しています…" : "";
        const missing: string[] = [];
        const read = async <T>(label: string, work: () => Promise<{ data: T; failed: boolean }>): Promise<T | undefined> => {
            try {
                const { data, failed } = await work();
                if (failed) missing.push(label);
                return data;
            } catch (error) {
                logger.warn(`${label}を取得できませんでした`, error);
                missing.push(label);
                return undefined;
            }
        };
        try {
            const { cacheInterval } = await getStoredSettings(location.hostname);
            const [content, assignments, notices, fix, inbox, nuss] = await Promise.all([
                read("資料", () => courseContent(course.id, force ? 0 : 10 * MINUTE)),
                read("課題", () => courseAssignments(course.id, force ? 0 : cacheInterval.assignment * 1000)),
                read("お知らせ", () => loadNotices(force ? 0 : 10 * MINUTE)),
                loadFix(course.id), loadInbox(), loadNussDetails(),
            ]);
            // メモは、資料を待つ間にも書けるので最後に読む。
            const memos = await loadMemos();
            if (this.course !== course) return;
            const client = new TactApiClient();
            client.setSiteId(course.id); // エクスプローラーで変えた表示名を引き継ぐ
            // 保存できなかったメモは、書いた内容のまま出す。
            this.memos = mergeMemos(this.ownMemos(Array.from(new Set([...this.memos, ...Array.from(this.unsaved.keys())]))), this.ownMemos(memos), this.busy).memos;
            Object.assign(this, { fix, inbox, nuss });
            this.items = [
                ...flatten(courseFiles(client.buildFileTree(content ?? []).children)),
                ...(assignments ?? []).map((item): Item => ({ key: `a:${item.id}`, kind: "assignment", title: item.title || "無題の課題", time: assignmentTime(item, "openTime"), data: item })),
                ...(notices ?? []).filter(({ siteId }) => siteId === course.id)
                    .map((notice): Item => ({ key: `n:${notice.announcementId}`, kind: "notice", title: notice.title || "無題のお知らせ", time: Number(notice.createdOn) || undefined, data: notice })),
            ];
            this.keepFocus(() => this.render());
            this.status.textContent = missing.length ? `${missing.join("・")}を更新できませんでした` : "";
            if (!force) this.showCurrent();
            void this.loadPlan(course, force);
        } catch (error) {
            logger.error("バインダーを開けませんでした", error);
            if (this.course === course) this.message("読み込めませんでした。右上の再読み込みをお試しください。");
        } finally {
            if (this.course === course) this.reloadButton.disabled = false;
        }
    }

    private async loadPlan(course: Course, force: boolean): Promise<void> {
        try {
            if (!await isAllowed()) return;
            const syllabus = await loadSyllabus(course.id, force);
            const plan = syllabus?.sections.map(([, text]) => parsePlan(text)).sort((a, b) => b.size - a.size)[0];
            if (this.course !== course || !plan?.size) return;
            this.plan = plan;
            this.sessions.forEach(({ no }) => this.showPlan(no));
        } catch (error) {
            logger.warn("授業計画を読めませんでした", error);
        }
    }

    private row = (no: number) => this.list.querySelector<HTMLElement>(`[data-no="${no}"]`);
    private showPlan(no: number): void {
        const element = this.row(no)?.querySelector<HTMLElement>(".cs-binder-plan");
        if (element) element.textContent = this.plan.get(no) ?? "";
    }

    private showCurrent(): void {
        const no = currentSession(this.sessions);
        if (no && no > 1) this.list.scrollTop = this.row(no)!.offsetTop - this.list.offsetTop - 8;
    }

    private async change(edit: (fix: Fix) => Fix): Promise<void> {
        const course = this.course!;
        try {
            const fix = await changeFix(course.id, edit);
            if (this.course !== course) return;
            this.fix = fix;
            this.render();
        } catch (error) {
            logger.error("バインダーの変更を保存できませんでした", error);
            this.status.textContent = "変更を保存できませんでした";
        }
    }

    /** no: 移す回。undefined なら自動に戻す */
    private move(item: Item, no: number | undefined): void {
        if (item.kind === "memo") {
            const memo: Memo = item.data;
            editMemo(memo, { session: no });
            void this.store(memo).then(() => this.render());
            return;
        }
        void this.change(fix => {
            const moved = { ...fix.moved };
            if (no === undefined) delete moved[item.key];
            else moved[item.key] = no;
            return { ...fix, moved };
        });
    }

    private dropTargets(): void {
        const target = (event: DragEvent) => (event.target as HTMLElement).closest<HTMLElement>(".cs-binder-session");
        let dragged: Item | undefined;
        const mark = (row?: HTMLElement | null) => this.list.querySelectorAll(".is-drop").forEach(element => { if (element !== row) element.classList.remove("is-drop"); });
        this.list.addEventListener("dragstart", event => {
            const key = (event.target as HTMLElement).closest?.<HTMLElement>("[data-key]")?.dataset.key;
            dragged = this.sessions.flatMap(({ items }) => items).find(item => item.key === key);
            if (dragged) event.dataTransfer!.effectAllowed = "move";
        });
        this.list.addEventListener("dragover", event => {
            const row = dragged && target(event);
            if (!row) return;
            event.preventDefault();
            mark(row);
            row.classList.add("is-drop");
        });
        this.list.addEventListener("drop", event => {
            const row = target(event);
            if (!row || !dragged) return;
            event.preventDefault();
            this.move(dragged, Number(row.dataset.no));
        });
        this.list.addEventListener("dragend", () => { dragged = undefined; mark(); });
    }

    // ---- 表示 ----

    private render(): void {
        const top = this.list.scrollTop;
        // 回に付けたメモの 1 つ目は、その場で書ける欄に出す。
        const memos = this.memos.map((memo): Item<Memo> => ({ key: `m:${memo.id}`, kind: "memo", title: titleOf(memo), time: memo.createdAt, session: memo.session, data: memo }));
        this.sessions = bind(this.course!, [...this.items, ...memos], this.fix);
        // 自動で決めた日も見せる。書き換えると、その日から数え直す。
        const first = this.sessions[1]?.date;
        const pad = (value: number) => String(value).padStart(2, "0");
        this.start.value = this.fix.start ?? (first ? `${new Date(first).getFullYear()}-${pad(new Date(first).getMonth() + 1)}-${pad(new Date(first).getDate())}` : "");
        const now = currentSession(this.sessions);
        const shown = this.sessions.filter(({ no, items }) => no || items.length);
        this.list.replaceChildren(...shown.map(session => this.sessionRow(session, session.no === now)));
        this.sessions.forEach(({ no }) => this.showPlan(no));
        this.list.scrollTop = top;
        this.updateSelection();
    }

    /** 書いている途中で並びが変わっても、カーソルの位置を保つ */
    private keepFocus(run: () => void): void {
        const area = document.activeElement;
        const no = area instanceof HTMLTextAreaElement && this.list.contains(area) ? area.closest<HTMLElement>("[data-no]")?.dataset.no : undefined;
        const at = no === undefined ? [] : [(area as HTMLTextAreaElement).selectionStart, (area as HTMLTextAreaElement).selectionEnd];
        const id = this.boxed.get(Number(no));
        run();
        // 書いていたメモが別の回へ移ったら追いかける。欄に無ければ、ほかのメモにはカーソルを移さない。
        const to = id === undefined ? no : Array.from(this.boxed.keys()).find(key => this.boxed.get(key) === id);
        const next = no === undefined || to === undefined ? undefined : this.row(Number(to))?.querySelector("textarea");
        if (!next) return;
        next.focus({ preventScroll: true });
        next.setSelectionRange(at[0], at[1]);
    }

    private sessionRow({ no, date, items }: Session, now: boolean): HTMLElement {
        const row = make("section", now ? "cs-binder-session is-now" : "cs-binder-session");
        row.dataset.no = String(no);
        const head = make("div", "cs-binder-head"), label = make("label"), box = make("input") as HTMLInputElement;
        box.type = "checkbox";
        box.checked = this.selected.has(no);
        box.addEventListener("click", event => {
            const [from, to] = event.shiftKey && this.selected.size ? [Math.min(this.lastChecked, no), Math.max(this.lastChecked, no)] : [no, no];
            for (let n = from; n <= to; n++) {
                if (box.checked) this.selected.add(n);
                else this.selected.delete(n);
                const other = this.row(n)?.querySelector<HTMLInputElement>(".cs-binder-head input");
                if (other) other.checked = box.checked;
            }
            this.lastChecked = no;
            this.updateSelection();
        });
        label.append(box, make("strong", "", nameOf(no)));
        head.append(label);
        if (date) {
            const today = new Date(date).toDateString() === new Date().toDateString();
            head.append(make("span", "is-muted", dayOf(date)));
            if (now) head.append(make("span", "cs-binder-now", today ? "今日" : "次回"));
        }
        const body = make("div", "cs-binder-body");
        // 書いている間に別のメモが加わっても、欄の中身を入れ替えない。
        const notes = no ? items.filter((item): item is Item<Memo> => item.kind === "memo" && item.data.session === no) : [];
        const own = notes.find(({ data }) => data.id === this.boxed.get(no)) ?? notes.sort((a, b) => a.data.createdAt - b.data.createdAt)[0];
        if (own) this.boxed.set(no, own.data.id);
        else this.boxed.delete(no);
        body.append(make("p", "cs-binder-plan"));
        const writing = !!own || this.writing.has(no);
        for (const kind of Object.keys(KINDS) as Kind[]) {
            const rows = items.filter(item => item.kind === kind && item !== own);
            const box = kind === "memo" && writing;
            if (!rows.length && !box) continue;
            const group = make("div", `cs-binder-kind is-${kind}`), label = make("span", "cs-binder-label"), content = make("div");
            label.innerHTML = icon(KINDS[kind][0]);
            label.append(KINDS[kind][1]);
            if (rows.length) {
                const list = make("ul");
                list.append(...rows.map(item => this.itemRow(item, no)));
                content.append(list);
            }
            if (box) content.append(this.memoBox(no, own?.data));
            if (box && own) {
                const line = make("div", "cs-binder-item");
                line.append(this.moveSelect(own, no));
                content.append(line);
            }
            group.append(label, content);
            body.append(group);
        }
        if (no && !writing) body.append(this.button("メモを書く", () => {
            this.writing.add(no);
            this.render();
            this.row(no)?.querySelector("textarea")?.focus();
        }, "cs-binder-write"));
        row.append(head, body);
        return row;
    }

    private itemRow(item: Item, no: number): HTMLElement {
        const row = make("li"), line = make("div", "cs-binder-item");
        row.dataset.key = item.key;
        line.draggable = true;
        const title = this.button("", () => this.activate(item, row), "cs-binder-title");
        title.append(make("span", "", item.title));
        title.title = `${KINDS[item.kind][1]}: ${item.title}`;
        if (item.kind === "assignment" || item.kind === "notice") title.setAttribute("aria-expanded", String(this.open.has(item.key)));
        if (item.kind === "notice" && item.time && markOf(this.inbox, { key: item.key, time: item.time }) !== "read") title.classList.add("is-unread");
        line.append(title, this.moveSelect(item, no), ...this.note(item));
        row.append(line);
        if (this.open.has(item.key)) row.append(this.detail(item));
        return row;
    }

    private moveSelect(item: Item, no: number): HTMLSelectElement {
        const select = make("select", "cs-binder-move") as HTMLSelectElement;
        select.setAttribute("aria-label", `${item.title}の回を変える`);
        select.title = "回を変える（ドラッグでも移せます）";
        const fixed = item.kind === "memo" ? item.data.session !== undefined : this.fix.moved?.[item.key] !== undefined;
        if (fixed) select.append(new Option("自動に戻す", ""));
        this.sessions.forEach(session => select.append(new Option(nameOf(session.no), String(session.no), false, session.no === no)));
        select.addEventListener("change", () => this.move(item, select.value === "" ? undefined : Number(select.value)));
        return select;
    }

    private note(item: Item): HTMLElement[] {
        if (item.kind === "file") {
            if (isNuss(item.data)) return [make("small", "is-muted", "NUSS")];
            return item.data.size ? [make("small", "is-muted", formatSize(item.data.size))] : [];
        }
        if (item.kind === "notice") return [make("small", "is-muted", dayOf(item.time ?? 0))];
        if (item.kind === "memo") return [];
        const { label, tone } = resultOf(item.data);
        const due = assignmentTime(item.data, "dueTime");
        return [...(due === undefined ? [] : [make("small", "is-muted", `締切 ${shortDate(due)}`)]), make("small", `is-${tone}`, label)];
    }

    private activate(item: Item, row: HTMLElement): void {
        if (item.kind === "file") return void this.showPreview(item);
        if (item.kind === "memo") return void this.flush().then(() => openMemo({ id: item.data.id }));
        const button = row.querySelector(".cs-binder-title")!;
        if (this.open.delete(item.key)) row.querySelector(".cs-binder-detail")?.remove();
        else {
            this.open.add(item.key);
            row.append(this.detail(item));
            if (item.kind === "notice" && button.classList.contains("is-unread")) {
                button.classList.remove("is-unread");
                recordRead([item.key]).then(inbox => { this.inbox = inbox; return clearBell([item.key]); }).catch(error => logger.warn("既読を記録できませんでした", error));
            }
        }
        button.setAttribute("aria-expanded", String(this.open.has(item.key)));
    }

    private detail(item: Item): HTMLElement {
        const box = make("div", "cs-reader-detail cs-binder-detail");
        const dir = `${safe(this.course!.title)}/`;
        box.append(...(item.kind === "assignment" ? assignmentDetail(item.data, `${dir}課題/`)
            : [wrap(item.data.body ?? ""), attachments(item.data.attachments, `${dir}お知らせ/`)]).filter((node): node is Node => !!node));
        return box;
    }

    // ---- メモ ----

    private memoBox(no: number, memo?: Memo): HTMLElement {
        const text = make("textarea", "cs-binder-memo") as HTMLTextAreaElement;
        text.setAttribute("aria-label", `${nameOf(no)}のメモ`);
        text.placeholder = "この回のメモ";
        text.value = memo?.text ?? "";
        const fit = () => { text.rows = Math.min(16, Math.max(2, text.value.split("\n").length)); };
        fit();
        let own = memo;
        text.addEventListener("input", () => {
            fit();
            if (!own) {
                const course = this.course!;
                own = { ...newMemo(course.id, fetchCourse().find(({ id }) => id === course.id)?.name ?? course.title), session: no };
                this.memos.push(own);
                this.boxed.set(no, own.id);
            }
            editMemo(own, { text: text.value });
            own.updatedAt = Date.now();
            const target = own;
            const timer = this.unsaved.get(target);
            if (timer) clearTimeout(timer);
            waiting.add(this.flush);
            this.unsaved.set(target, setTimeout(() => void this.store(target), 400));
        });
        return text;
    }

    private async store(memo: Memo): Promise<void> {
        const timer = this.unsaved.get(memo);
        if (timer) clearTimeout(timer);
        this.unsaved.delete(memo);
        this.saving.add(memo);
        try {
            const changed = await saveMemo(memo);
            if (!this.unsaved.size) waiting.delete(this.flush);
            if (changed) {
                this.memos = this.ownMemos(this.memos).filter(own => own !== memo || own.text.trim());
                this.keepFocus(() => this.render());
            }
        } catch (error) {
            if (!this.unsaved.has(memo)) this.unsaved.set(memo, undefined); // 次の機会にもう一度保存する
            waiting.add(this.flush);
            logger.error("メモを保存できませんでした", error);
            this.status.textContent = "メモを保存できませんでした。内容を控えてから、開き直してください。";
        } finally {
            this.saving.delete(memo);
        }
    }
    private flush = () => Promise.all(Array.from(this.unsaved.keys()).map(memo => this.store(memo)));

    // ---- プレビューと保存 ----

    private async showPreview(item: Item<TreeNode>): Promise<void> {
        this.previewing = item;
        const node = item.data, key = nussKey(node);
        // NUSS の資料は題に拡張子が無いので、種類を調べてから開く。
        if (key && !this.nuss[key]) await lookUpNuss([key], this.nuss, found => { this.nuss = { ...this.nuss, ...found }; }).catch(error => logger.warn("NUSSの資料を調べられませんでした", error));
        if (this.previewing !== item) return;
        const size = isNuss(node) ? this.nuss[key ?? ""]?.size : node.size;
        this.preview.show({
            file: { url: node.url!, webLinkUrl: node.webLinkUrl, filename: node.name }, name: withExtension(node.name, this.nuss[key ?? ""]?.name ?? node.original),
            nuss: isNuss(node), size, sizeText: formatSize(size),
        });
        this.preview.element.querySelector<HTMLElement>("button")?.focus();
    }

    private closePreview(): void {
        const key = this.previewing?.key;
        this.previewing = undefined;
        this.preview.close();
        Array.from(this.list.querySelectorAll<HTMLElement>("[data-key]")).find(({ dataset }) => dataset.key === key)?.querySelector<HTMLElement>(".cs-binder-title")?.focus({ preventScroll: true });
    }

    private chosen = (): Item<TreeNode>[] => this.sessions.filter(({ no }) => this.selected.has(no)).flatMap(({ items }) => items.filter(({ kind }) => kind === "file"));

    private updateSelection(): void {
        if (this.download) return;
        const files = this.chosen().length;
        this.saveButton.textContent = files ? `${files}件の資料を保存` : "資料を保存";
        this.saveButton.disabled = !files;
        this.saveButton.title = files ? "回ごとのフォルダに分けて保存します" : "左の回に印を付けると、まとめて保存できます（Shiftで続けて選択）";
        const pages = this.chosen().filter(this.bindable).length;
        this.bindButton.textContent = pages ? `${pages}件をPDFに綴じる` : "PDFに綴じる";
        this.bindButton.disabled = !pages;
        this.bindButton.title = pages ? "PDFと画像を、回の順に1冊のPDFにまとめて保存します" : "左の回に印を付けると、PDFと画像を1冊にまとめられます";
        this.clearButton.hidden = !this.selected.size;
    }

    private async save(files: Item<TreeNode>[]): Promise<void> {
        if (!files.length) return;
        const place = new Map(this.sessions.flatMap(({ no, items }) => items.map((item): [string, number] => [item.key, no])));
        await this.run("保存", async signal => {
            const count = await downloadFiles(files.map(({ key, data }) => {
                const no = place.get(key) ?? 0;
                return { node: data, url: data.url!, webLinkUrl: data.webLinkUrl, filename: saveName(data), dir: `${safe(this.course!.title)}/${no ? `第${String(no).padStart(2, "0")}回` : "講義全体"}/` };
            }), {
                signal,
                onProgress: ({ index, total, name }) => { this.status.textContent = `保存しています… ${index + 1}/${total}　${name}`; },
                onSaved: done => void markSaved(done.map(file => (file as unknown as { node: TreeNode }).node), true).catch(error => logger.warn("保存済みの印を記録できませんでした", error)),
            });
            return count ? `${count}件を保存しました` : "";
        });
    }

    /** 題に拡張子が無い NUSS の資料は、調べた名前で決める。まだ調べていなければ候補に入れておく。 */
    private bindable = ({ data }: Item<TreeNode>): boolean => {
        const found = this.nuss[nussKey(data) ?? ""];
        const name = withExtension(data.name, found?.name ?? data.original);
        return canBind(name) || isNuss(data) && !found && name === data.name && !hasExtension(name);
    };

    /** 印を付けた回の PDF と画像を、1 冊の PDF にまとめる */
    private async bindBook(): Promise<void> {
        const title = shortTitle(this.course!.title);
        const chapters = this.sessions.filter(({ no }) => this.selected.has(no))
            .flatMap(({ no, items }) => items.filter((item): item is Item<TreeNode> => item.kind === "file").map(item => ({ no, item })));
        await this.run("PDFに綴じる処理", async signal => {
            const unknown = chapters.map(({ item }) => nussKey(item.data)).filter((key): key is string => !!key && !this.nuss[key]);
            if (unknown.length) {
                this.status.textContent = "NUSSの資料を調べています…";
                await lookUpNuss(unknown, this.nuss, found => { this.nuss = { ...this.nuss, ...found }; }).catch(error => logger.warn("NUSSの資料を調べられませんでした", error));
            }
            const book = await Book.create(title), done: number[] = [], left: string[] = [];
            for (const [index, { no, item: { data } }] of Array.from(chapters.entries())) {
                if (signal.aborted) throw new Error("中止しました");
                const name = withExtension(data.name, this.nuss[nussKey(data) ?? ""]?.name ?? data.original);
                if (!canBind(name)) {
                    left.push(`${name}（PDFと画像以外）`);
                    continue;
                }
                this.status.textContent = `綴じています… ${index + 1}/${chapters.length}　${name}`;
                try {
                    await book.add(nameOf(no), name, (await fetchFile({ url: data.url!, webLinkUrl: data.webLinkUrl, filename: name }, { signal })).data);
                    if (done[done.length - 1] !== no) done.push(no);
                } catch (error) {
                    if (signal.aborted) throw error;
                    logger.warn(`${name} を綴じられませんでした`, error);
                    left.push(`${name}（${error instanceof Error ? error.message : "読めません"}）`);
                }
            }
            if (book.pages) {
                this.status.textContent = "1冊にまとめています…";
                const data = await book.save();
                if (signal.aborted) throw new Error("中止しました");
                const target = (await chooseSaveTarget(1))!;
                await target.save("", `${title} ${rangeName(done)}.pdf`, data);
                await target.finish();
            }
            if (left.length) alert(`次の${left.length}件は綴じていません。\n${left.map(text => `・${text}`).join("\n")}`);
            return book.pages ? `${book.pages}ページの1冊に綴じました` : "綴じられる資料がありませんでした";
        });
    }

    /** 時間のかかる処理。終わるまで「中止」を出す。work は終わった時の知らせを返す。 */
    private async run(label: string, work: (signal: AbortSignal) => Promise<string>): Promise<void> {
        if (this.download) return;
        const abort = this.download = new AbortController();
        this.saveButton.textContent = "中止";
        this.saveButton.disabled = false;
        this.bindButton.disabled = true;
        let message = "";
        try {
            message = await work(abort.signal);
        } catch (error) {
            message = abort.signal.aborted ? `${label}を中止しました` : `${label}に失敗しました。もう一度お試しください。`;
            if (!abort.signal.aborted) logger.error(`${label}に失敗しました`, error);
        } finally {
            this.download = undefined;
            this.updateSelection();
            this.status.textContent = message;
        }
    }
}
