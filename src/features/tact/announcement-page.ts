/**
 * TACT のお知らせページに、未読の印とアーカイブを反映する。TACT で本文を開いた時は、こちらも既読にする。
 * TACT 自身は既読もアーカイブも持たないので、表示を重ねるだけで、お知らせそのものは変えない。
 */
import { isAway } from "../storage";
import { createLogger } from "../../utils/logger";
import { loadNotices } from "./announcements";
import { ARCHIVE_AREA, loadArchive } from "./archive";
import { clearBell } from "./bell";
import { loadInbox, markOf, recordRead } from "./inbox";
import { make } from "./reader";

const logger = createLogger("announcement-page");
const MINUTE = 60 * 1000;
const LINKS = '.portletBody a[href*="itemReference=/announcement/msg/"]';
let showArchived = false;

const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
const minuteOf = (time: number) => {
    const d = new Date(time);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join("-");
};

/** 本文の画面の URL には ID が残らないので、題と日時で探す。決めきれない時は何も返さない。 */
export function findNotice(notices: any[], title: string, text: string, siteId?: string, exact = false): any | undefined {
    const same = notices.filter(notice => plain(notice.title) === plain(title));
    const dates = new Set((text.match(/\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}/g) ?? []).map(date => date.split(/\D/).map(Number).join("-")));
    const dated = same.filter(notice => dates.has(minuteOf(Number(notice.createdOn))));
    if (dated.length === 1) return dated[0];
    // 取り置きには、いま開いている新しい方がまだ無いことがある。題だけで決めると、前の同名のお知らせを既読にしてしまう。
    if (!dated.length && exact) return undefined;
    const here = (dated.length ? dated : same).filter(notice => notice.siteId === siteId);
    return here.length === 1 ? here[0] : undefined;
}

async function noteOpened(): Promise<void> {
    const body = document.querySelector(".portletBody .message-body")?.closest(".portletBody");
    const title = body?.querySelector(".page-header h1")?.textContent;
    if (!body || !title) return;
    const facts = body.querySelector(".form-horizontal")?.textContent ?? "";
    const siteId = location.pathname.match(/\/site\/([^/]+)/)?.[1];
    const find = async (maxAge: number) => findNotice((await loadNotices(maxAge)).data, title, facts, siteId, maxAge > 0);
    const notice = await find(10 * MINUTE) ?? await find(0);
    if (!notice) return;
    const key = `n:${notice.announcementId}`;
    await recordRead([key]);
    await clearBell([key]);
}

async function decorate(): Promise<void> {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(LINKS));
    if (!links.length) return;
    const [{ data }, inbox, archive] = await Promise.all([loadNotices(10 * MINUTE), loadInbox(), loadArchive()]);
    const times = new Map(data.map(notice => [notice.announcementId, Number(notice.createdOn) || 0]));
    let archived = 0;
    links.forEach(link => {
        const id = link.href.match(/\/announcement\/msg\/[^/]+\/[^/]+\/([^&?#]+)/)?.[1];
        const row = link.closest<HTMLElement>("tr");
        if (!id || !row) return;
        const key = `n:${id}`, kept = !!archive[key];
        if (kept) archived++;
        row.classList.toggle("cs-notice-archived", kept);
        row.hidden = kept && !showArchived;
        link.classList.toggle("cs-notice-unread", !kept && times.has(id) && markOf(inbox, { key, time: times.get(id)! }) !== "read");
    });
    document.querySelector(".cs-notice-bar")?.remove();
    if (!archived) return;
    const bar = make("p", "cs-notice-bar", `アーカイブ済み ${archived}件`);
    const button = make("button", "cs-reader-action", showArchived ? "隠す" : "表示する") as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", () => { showArchived = !showArchived; void refresh(); });
    bar.append(button);
    links[0].closest("table")?.before(bar);
}

const refresh = () => decorate().catch(error => logger.warn("お知らせページに反映できませんでした", error));

export function syncAnnouncementPage(): void {
    noteOpened().catch(error => logger.warn("既読を記録できませんでした", error));
    void refresh();
    // 拡張の画面や別のタブでの操作を、開いたままのページにも反映する。
    let timer: ReturnType<typeof setTimeout> | undefined;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || isAway() || !(changes[location.hostname] || changes[ARCHIVE_AREA]) || !document.querySelector(LINKS)) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(refresh, 200);
    });
}
