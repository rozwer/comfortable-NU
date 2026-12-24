/** お知らせの画面。全講義の分と、返却された課題をまとめて、新着・未読・既読に分ける。 */
import { cached } from "../cache";
import { icon } from "../shared/icons";
import { fetchCourse, fetchDirect } from "../api/fetch";
import { fromStorage, toStorage } from "../storage";
import { createLogger } from "../../utils/logger";
import { assignmentDetail, grade, wrap } from "./assignments";
import { addToArchive, Archive, loadArchive, takeFromArchive } from "./archive";
import { clearBell } from "./bell";
import { loadMemos } from "./memo";
import { openMemo } from "./memo-ui";
import { loadMuted, Muted, retryMail, setMuted } from "./mute";
import { normalize, plainText, Topic, topicsOf } from "./notice-text";
import { Arrival, Inbox, loadInbox, Mark, markOf, recordRead, recordVisit, visit } from "./inbox";
import { attachments, make, Reader, shortDate } from "./reader";
import { loadReturned, Returned, returnedKey } from "./returned";

const logger = createLogger("announcements");
const MINUTE = 60 * 1000;
const SCOPE = "announcementScope";
const GROUPS: Record<Mark, string> = { new: "新着（前回開いた後）", unread: "未読", read: "既読" };
const ORDER: Mark[] = ["new", "unread", "read"];

interface Post extends Arrival { courseId: string; title: string; notice?: any; returned?: any; courseName?: string }

/** 1 回の取得で全講義の分が返る。件数と日数を指定しないと、古いお知らせが省かれる。 */
export const loadNotices = (maxAge: number, onStale?: (list: any[]) => void) => cached<any[]>("notices", maxAge, async () => {
    const list = (await fetchDirect("/direct/announcement/user.json?n=5000&d=10000")).announcement_collection;
    if (!Array.isArray(list)) throw new Error("お知らせの一覧を取得できませんでした");
    return list.map(({ announcementId, title, body, createdOn, createdByDisplayName, siteId, siteTitle, attachments }) =>
        ({ announcementId, title, body, createdOn, createdByDisplayName, siteId, siteTitle, attachments }));
}, onStale);

const toPosts = (notices: any[], returned: Returned): Post[] => [
    ...notices.map((notice): Post => ({
        key: `n:${notice.announcementId}`, time: Number(notice.createdOn) || 0, courseId: notice.siteId, title: notice.title || "無題のお知らせ", notice,
    })),
    ...Object.keys(returned).flatMap(courseId => returned[courseId].map((item): Post => ({
        key: returnedKey(item), time: Infinity, base: courseId, courseId, title: `返却: ${item.title || "無題の課題"}`, returned: item,
    }))),
];

type Filter = Topic | "muted";
const FILTERS: [Filter, string][] = [["deadline", "課題の締切"], ["score", "課題の点数"], ["muted", "通知停止中"]];

/** 停止した講義に届いた分。新着にも未読にも数えないよう、既読にする。返却は成績の話なので止めない。 */
const silenced = (posts: Post[], inbox: Inbox, muted: Muted) =>
    posts.filter(post => post.notice && muted[post.courseId] && markOf(inbox, post) !== "read").map(post => post.key);

/** 新着のお知らせ。開いた記録は付けない。 */
async function newPosts(maxAge: number): Promise<Post[]> {
    const [{ data }, returned, muted, archive] = await Promise.all([loadNotices(maxAge), loadReturned(), loadMuted(), loadArchive()]);
    const posts = toPosts(data, returned);
    let inbox = await loadInbox();
    const quiet = silenced(posts, inbox, muted);
    if (quiet.length) {
        inbox = await recordRead(quiet);
        void clearBell(quiet);
    }
    // 一度も開いていない間は「前回」が無い。
    if (!inbox.last) return [];
    const next = visit(inbox, []); // 次に開いた時の区分で数える
    return posts.filter(post => !archive[post.key] && markOf(next, post) === "new");
}

export const countNew = async (maxAge = 30 * MINUTE): Promise<number> => (await newPosts(maxAge)).length;

/** 講義 ID ごとの新着の件数 */
export async function newByCourse(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    (await newPosts(30 * MINUTE)).forEach(({ courseId }) => counts.set(courseId, (counts.get(courseId) ?? 0) + 1));
    return counts;
}

/** ベルの通知を消せなかったもの。同じお知らせを開いた時にもう一度消す */
const bellLeft = new Set<string>();

export class Announcements {
    readonly reader: Reader<Post>;
    private posts: Post[] = [];
    private bases: string[] = [];
    private inbox: Inbox = { start: 0, last: 0, items: {} };
    /** 読んだ項目がその場で動かないよう、画面を閉じるまで最初の区分に置いておく */
    private groups = new Map<string, Mark>();
    private notice = "";
    /** 最新の一覧を取れた */
    private synced = false;
    private scope: "course" | "all" = "all";
    private scopeButtons: HTMLButtonElement[] = [];
    private archive: Archive<Post> = {};
    private inArchive = false;
    private archiveButton = this.button("アーカイブ", () => {
        this.inArchive = !this.inArchive;
        this.hideDone();
        this.render();
    });
    /** お知らせから作ったメモの ID */
    private memos = new Map<string, string>();
    private muted: Muted = {};
    private filter: Filter | undefined;
    private filterButtons: HTMLButtonElement[] = [];
    private words: string[] = [];
    private texts = new Map<string, { text: string; topics: Topic[] }>();
    /** 「◯件をアーカイブしました」と、元に戻すボタン */
    private done = make("div", "cs-reader-done");
    private readAll = this.button("すべて既読にする", () => void this.markRead(this.visible().map(post => post.key)));

    constructor(private courseId: string | undefined, private saveDir: (courseId: string) => string, private onCount: (count: number) => void) {
        // Home には全講義の分が集まるので、講義として扱わない。
        if (fetchCourse().find(course => course.id === courseId)?.name === "Home") this.courseId = undefined;
        const scopes = make("span", "cs-reader-scopes");
        scopes.setAttribute("role", "group");
        this.scopeButtons = (["all", "course"] as const).map(scope => {
            const button = this.button(scope === "all" ? "すべての講義" : "この講義", () => {
                this.scope = scope;
                void toStorage(location.hostname, SCOPE, scope);
                void this.record();
            });
            button.dataset.scope = scope;
            return button;
        });
        scopes.append(...this.scopeButtons);
        scopes.hidden = !this.courseId;
        const search = make("label", "cs-reader-search");
        search.innerHTML = `${icon("search")}<input type="search" placeholder="題名・本文・講義名を検索" aria-label="お知らせを検索">`;
        const input = search.querySelector("input")!;
        let timer: ReturnType<typeof setTimeout> | undefined;
        input.addEventListener("input", () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                this.words = normalize(input.value).split(/\s+/).filter(Boolean);
                this.hideDone();
                this.render();
            }, 150);
        });
        this.filterButtons = FILTERS.map(([filter, label]) => {
            const button = this.button(label, () => {
                this.filter = this.filter === filter ? undefined : filter;
                this.hideDone();
                this.render();
            });
            button.dataset.filter = filter;
            return button;
        });
        this.reader = new Reader<Post>({
            empty: "お知らせはありません",
            filters: [search, ...this.filterButtons],
            onReload: () => this.load(true),
            tools: [scopes, this.archiveButton, this.readAll],
            summary: () => {
                if (this.inArchive) return `アーカイブ ${this.visible().length}件`;
                const count = (mark: Mark) => this.visible().filter(post => markOf(this.inbox, post) === mark).length;
                return `新着 ${count("new")}件　未読 ${count("unread")}件`;
            },
            row: post => {
                const mark = markOf(this.inbox, post);
                return {
                    id: post.key, title: post.title, unread: !this.inArchive && mark !== "read", group: this.inArchive ? undefined : GROUPS[this.groupOf(post)],
                    sub: [
                        this.showCourse && this.courseName(post), post.notice ? shortDate(post.time) : grade(post.returned) && `評価 ${grade(post.returned)}`,
                        post.notice && this.textOf(post).topics.map(topic => topic === "deadline" ? "締切" : "点数").join("・"), post.notice && this.muted[post.courseId] && "通知停止中",
                    ].filter(Boolean).join("　"),
                };
            },
            detail: post => [this.archiveAction(post), ...(post.returned ? [make("p", "is-muted", this.courseName(post)), ...assignmentDetail(post.returned, this.saveDir(post.courseId) + "課題/")] : [
                make("p", "is-muted", [this.courseName(post), shortDate(post.time), post.notice.createdByDisplayName].filter(Boolean).join("　")),
                post.notice.body ? wrap(post.notice.body) : make("p", "is-muted", "本文はありません"),
                attachments(post.notice.attachments, this.saveDir(post.courseId) + "お知らせ/"),
            ])],
            groupTool: group => {
                if (group !== GROUPS.read) return undefined;
                return this.button("まとめてアーカイブ", () => void this.moveToArchive(this.visible().filter(post => this.groupOf(post) === "read")));
            },
            onArchiveKey: post => void (this.inArchive ? this.restore([post.key]) : this.moveToArchive([post])),
            onRead: post => {
                if (!this.inArchive && markOf(this.inbox, post) !== "read") void this.markRead([post.key], false);
                else if (bellLeft.has(post.key)) void this.syncBell([post.key]);
            },
        });
        this.done.hidden = true;
        this.done.setAttribute("role", "status");
        this.reader.element.querySelector(".cs-explorer-bar")!.after(this.done);
    }

    /** TACT から消えたお知らせは、アーカイブの写しが最後の 1 つになる。戻すと失われるので、そのまま残す。 */
    private onlyCopy = (key: string) => !this.posts.some(post => post.key === key);

    private archiveAction(post: Post): HTMLElement {
        const line = make("p", "cs-reader-archive");
        if (post.notice) {
            const muted = !!this.muted[post.courseId];
            const mute = this.button(muted ? "この講義の通知を再開" : "この講義の通知を止める", () => {
                mute.disabled = true;
                void this.toggleMute(post, !muted);
            });
            const memo = this.memos.get(post.key);
            line.append(this.button(memo ? "メモを開く" : "メモに残す", () => openMemo(memo ? { id: memo } : {
                draft: { courseId: post.courseId, courseName: this.courseName(post), text: `${post.title}\n`, notice: { key: post.key, title: post.title } },
            })), mute);
        }
        if (this.inArchive && this.onlyCopy(post.key)) return make("p", "is-muted", `${this.synced ? "TACTからは削除されています。" : "TACTの最新の一覧を確認できていません。"}ここに残した写しを表示しています。`);
        const button = this.inArchive ? this.button("一覧に戻す", () => void this.restore([post.key])) : this.button("アーカイブ", () => void this.moveToArchive([post]));
        button.title = "E キーでもできます";
        button.insertAdjacentHTML("afterbegin", icon("archive"));
        line.append(button);
        return line;
    }

    private async toggleMute(post: Post, muted: boolean): Promise<void> {
        const name = this.courseName(post);
        try {
            const { list, mail } = await setMuted(post.courseId, muted);
            this.muted = list;
            const own = this.posts.filter(({ courseId, notice }) => notice && courseId === post.courseId);
            own.forEach(({ key }) => this.groups.delete(key));
            await this.silence();
            this.showDone(`「${name}」のお知らせの通知を${muted ? "止めました" : "再開しました"}${mail ? "" : "。TACTのメール設定は変えられませんでした"}`, () => this.toggleMute(post, !muted));
        } catch (error) {
            logger.error("通知の設定を変えられませんでした", error);
            this.showDone("通知の設定を変えられませんでした");
        }
        this.render();
    }

    private async silence(): Promise<void> {
        const keys = silenced(this.posts, this.inbox, this.muted);
        if (!keys.length) return;
        this.inbox = await recordRead(keys);
        void this.syncBell(keys);
    }

    private textOf(post: Post): { text: string; topics: Topic[] } {
        const old = this.texts.get(post.key);
        if (old) return old;
        const { title, body, attachments, createdByDisplayName } = post.notice ?? { title: post.title, body: post.returned.instructions, attachments: [], createdByDisplayName: "" };
        const made = {
            text: normalize([title, this.courseName(post), createdByDisplayName, plainText(body ?? ""), ...(attachments ?? []).map((file: any) => file.name)].join("\n")),
            topics: post.returned ? ["score" as const] : topicsOf(title ?? "", body ?? ""),
        };
        this.texts.set(post.key, made);
        return made;
    }

    private matches = (post: Post) => {
        if (this.filter === "muted" ? !(post.notice && this.muted[post.courseId]) : this.filter && !this.textOf(post).topics.includes(this.filter)) return false;
        return this.words.every(word => this.textOf(post).text.includes(word));
    };

    private async moveToArchive(posts: Post[]): Promise<void> {
        try {
            // 講義がお気に入りから外れても分かるよう、講義名も残す。
            this.archive = await addToArchive<Post>(posts.map(post => ({ ...post, courseName: this.courseName(post) })));
        } catch (error) {
            logger.error("アーカイブできませんでした", error);
            return this.showDone("アーカイブできませんでした");
        }
        this.render();
        this.showDone(`${posts.length}件をアーカイブしました`, () => this.restore(posts.map(post => post.key), false));
        void this.syncBell(posts.map(post => post.key));
    }

    private async restore(keys: string[], tell = true): Promise<void> {
        // 写しを消す前に、もとのお知らせが TACT に残っているかを確かめる。
        if (keys.some(key => this.archive[key]?.notice)) {
            await this.load(true);
            if (!this.synced) return this.showDone("TACTの最新の一覧を取得できないため、一覧に戻せません。写しはアーカイブに残っています");
        }
        const posts = keys.filter(key => !this.onlyCopy(key)).map(key => this.archive[key]).filter(Boolean);
        if (!posts.length && !keys.some(key => this.archive[key])) return this.hideDone();
        if (!posts.length) return this.showDone("TACTから削除されているため、一覧に戻せません。写しはアーカイブに残っています");
        this.archive = await takeFromArchive<Post>(posts.map(post => post.key));
        this.render();
        const left = keys.filter(key => this.archive[key]).length; // 別のタブで先に戻した分は数えない
        if (tell || left) this.showDone(`${posts.length}件を一覧に戻しました${left ? `。残りの${left}件はTACTから削除されているため、写しをアーカイブに残しています` : ""}`, () => this.moveToArchive(posts));
        else this.hideDone();
    }

    private showDone(text: string, undo?: () => Promise<void>): void {
        this.done.replaceChildren(make("span", "", text), ...(undo ? [this.button("元に戻す", () => void undo())] : []));
        this.done.hidden = false;
    }
    private hideDone(): void { this.done.hidden = true; }

    private button(label: string, run: () => void): HTMLButtonElement {
        const button = make("button", "cs-reader-action", label) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    }

    private get showCourse() { return !this.courseId || this.scope === "all"; }
    private courseName = (post: Post) => fetchCourse().find(course => course.id === post.courseId)?.name || post.courseName || post.notice?.siteTitle || post.courseId;

    private groupOf(post: Post): Mark {
        if (!this.groups.has(post.key)) this.groups.set(post.key, markOf(this.inbox, post));
        return this.groups.get(post.key)!;
    }

    private visible(): Post[] {
        if (this.inArchive) return Object.keys(this.archive).map(key => this.archive[key]).filter(post => (this.showCourse || post.courseId === this.courseId) && this.matches(post));
        return this.posts.filter(post => !this.archive[post.key] && (this.showCourse || post.courseId === this.courseId)
            // 入れた時点で返却済みだった分は、課題の画面にあるのでここには出さない。
            && (post.notice || markOf(this.inbox, post) !== "read" || (this.inbox.items[post.key]?.v ?? 0) > 0)
            && this.matches(post));
    }

    /** 返却は日時が取れないので、見つけた時刻で並べる */
    private when = (post: Post) => post.notice ? post.time : this.inbox.items[post.key]?.v || Date.now();

    private render(): void {
        const posts = this.visible().sort((a, b) => (this.inArchive ? 0 : ORDER.indexOf(this.groupOf(a)) - ORDER.indexOf(this.groupOf(b))) || this.when(b) - this.when(a));
        const narrowed = !!this.filter || this.words.length > 0;
        if (posts.length || !(this.inArchive || narrowed)) this.reader.show(posts, this.notice);
        else this.reader.message(narrowed ? "条件に合うお知らせはありません" : "アーカイブしたお知らせはありません");
        this.filterButtons.forEach(button => {
            button.setAttribute("aria-pressed", String(button.dataset.filter === this.filter));
            if (button.dataset.filter === "muted") button.hidden = this.filter !== "muted" && !Object.keys(this.muted).length;
        });
        this.readAll.textContent = narrowed ? "表示中を既読にする" : "すべて既読にする";
        this.archiveButton.setAttribute("aria-pressed", String(this.inArchive));
        this.readAll.hidden = this.inArchive;
        this.scopeButtons.forEach(button => button.setAttribute("aria-pressed", String((button.dataset.scope === "all") === this.showCourse)));
        this.readAll.disabled = !posts.some(post => markOf(this.inbox, post) !== "read");
        this.onCount(this.posts.filter(post => !this.archive[post.key] && markOf(this.inbox, post) === "new").length);
    }

    async load(force = false): Promise<void> {
        if (!this.posts.length) this.reader.message("お知らせを読み込んでいます…");
        try {
            this.scope = await fromStorage(location.hostname, SCOPE, stored => stored === "course" ? "course" : "all");
            this.archive = await loadArchive<Post>();
            this.muted = await loadMuted();
            void retryMail();
            this.memos = new Map((await loadMemos()).filter(memo => memo.notice).map((memo): [string, string] => [memo.notice!.key, memo.id]));
            const before = await loadInbox();
            const returned = await loadReturned();
            this.bases = Object.keys(returned);
            const set = (notices: any[], notice: string) => {
                this.posts = toPosts(notices, returned);
                this.texts.clear();
                this.notice = notice;
                this.inbox = visit(before, this.listed(), this.listedBases()); // 記録は最新の一覧がそろってから付ける
                this.render();
            };
            const { data, failed } = await loadNotices(force ? 0 : 10 * MINUTE, list => set(list, "更新しています…"));
            this.posts = toPosts(data, returned);
            this.texts.clear(); // 本文が書き直されていることがある
            this.synced = !failed;
            this.notice = failed ? "更新できなかったため、前回の内容を表示しています" : "";
            await this.record();
        } catch (error) {
            logger.error("お知らせの読み込みに失敗:", error);
            this.synced = false;
            this.reader.message("お知らせを読み込めませんでした。右上の再読み込みをお試しください。");
        }
    }

    /** 指定のお知らせを開く。片付けたものはアーカイブから開く。 */
    async open(key: string): Promise<void> {
        await this.load();
        this.scope = "all";
        this.inArchive = !!this.archive[key];
        this.render();
        if (this.visible().some(post => post.key === key)) this.reader.choose(key);
        else this.showDone(this.synced ? "もとのお知らせは、TACTから削除されています" : "お知らせの最新の一覧を取得できませんでした。再読み込みしてください");
    }

    private listed = () => this.posts.filter(post => this.showCourse || post.courseId === this.courseId);
    private listedBases = () => this.bases.filter(base => this.showCourse || base === this.courseId);

    /** 見せた分だけを「開いた」ことにする。この講義だけを見た時、ほかの講義の新着は残る。 */
    private async record(): Promise<void> {
        try {
            this.inbox = await recordVisit(this.listed(), this.listedBases());
        } catch (error) {
            logger.warn("開いた記録を保存できませんでした", error);
        }
        await this.silence().catch(error => logger.warn("停止中の講義を既読にできませんでした", error));
        this.render();
    }

    private async markRead(keys: string[], redraw = true): Promise<void> {
        this.inbox = await recordRead(keys);
        if (redraw) this.render();
        else this.refreshCounts();
        void this.syncBell(keys);
    }

    private async syncBell(keys: string[]): Promise<void> {
        if (await clearBell(keys)) return keys.forEach(key => bellLeft.delete(key));
        keys.forEach(key => bellLeft.add(key));
        this.showDone("TACTのベルの通知を消せませんでした");
    }

    /** 一覧は作り直さず、件数だけを直す */
    private refreshCounts(): void {
        this.reader.updateSummary(this.notice);
        this.readAll.disabled = !this.visible().some(post => markOf(this.inbox, post) !== "read");
        this.onCount(this.posts.filter(post => !this.archive[post.key] && markOf(this.inbox, post) === "new").length);
    }
}
