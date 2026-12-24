/** 提出率の画面。左で講義を選ぶと、右にその講義の課題が並ぶ。 */
import { icon } from "../shared/icons";
import { fetchCourse } from "../api/fetch";
import { eachLimited } from "../cache";
import { getStoredSettings } from "../setting/getSetting";
import { createLogger } from "../../utils/logger";
import { Course } from "../course/types";
import { assignmentState, assignmentTime, sortAssignments } from "../tact/assignments";
import { courseAssignments, knownAssignments } from "../tact/coursework";
import { make, Reader, shortDate, Tone } from "../tact/reader";

const logger = createLogger("submission");

export interface Item { title: string; due?: number; label: string; tone: Tone; submitted: boolean; closed: boolean }
export interface CourseSummary { courseId: string; courseName: string; items: Item[] }

/** 提出の有無が分からない課題（紙での提出など）と、公開前の課題は数えない。 */
export function summarize(course: Course, list: any[], now = Date.now()): CourseSummary {
    const items = sortAssignments(list, now).flatMap((assignment): Item[] => {
        const { label, tone, group } = assignmentState(assignment, now);
        if (label === "オンライン提出なし" || label === "公開前") return [];
        return [{ title: assignment.title || "無題の課題", due: assignmentTime(assignment, "dueTime"), label, tone, submitted: group === 1, closed: group === 2 }];
    });
    return { courseId: course.id, courseName: course.name ?? course.id, items };
}

/** withClosed: 締め切られた未提出も分母に入れる */
export function rateOf(items: Item[], withClosed: boolean): { submitted: number; total: number; rate?: number } {
    const counted = items.filter(({ submitted, closed }) => submitted || withClosed || !closed);
    const submitted = counted.filter(item => item.submitted).length;
    return { submitted, total: counted.length, rate: counted.length ? Math.round(submitted / counted.length * 100) : undefined };
}

const yearOf = (name: string) => name.match(/(\d{4})年度/)?.[1];

/** 取り直しを待つ間は onStale で前回の内容を返す。状態は締切で変わるので、集計は保存せず毎回計算する。 */
async function fetchAll(force: boolean, onStale: (courses: CourseSummary[]) => void): Promise<{ courses: CourseSummary[]; failed: number }> {
    const courses = fetchCourse().filter(({ name }) => name !== "Home");
    const { cacheInterval } = await getStoredSettings(location.hostname);
    const known = await knownAssignments(courses.map(({ id }) => id));
    if (known.size) onStale(courses.flatMap(course => known.has(course.id) ? [summarize(course, known.get(course.id)!)] : []));
    let failed = 0;
    const summaries = await eachLimited(courses, 6, async course => {
        try {
            const result = await courseAssignments(course.id, force ? 0 : cacheInterval.assignment * 1000);
            if (result.failed) failed++;
            return summarize(course, result.data);
        } catch {
            failed++;
            return undefined;
        }
    });
    const found = summaries.filter((summary): summary is CourseSummary => !!summary);
    if (!found.length) throw new Error("課題を取得できませんでした");
    return { courses: found, failed };
}

const bar = (rate: number) => {
    const track = make("span", "cs-rate-bar"), fill = make("span");
    fill.style.width = `${rate}%`;
    track.append(fill);
    return track;
};

function createRates(): { element: HTMLElement; load: () => Promise<void> } {
    let courses: CourseSummary[] = [];
    let notice = "";
    let withClosed = false;
    const total = make("div", "cs-rate-total");
    const closed = make("label", "cs-rate-option"), box = make("input") as HTMLInputElement;
    box.type = "checkbox";
    closed.append(box, "締め切られた未提出も数える");
    const render = () => {
        // 新しい年度を上に、その中では提出率の低い順に並べる。
        const shown = courses.filter(({ items }) => rateOf(items, withClosed).total)
            .sort((a, b) => (yearOf(b.courseName) ?? "").localeCompare(yearOf(a.courseName) ?? "") || rateOf(a.items, withClosed).rate! - rateOf(b.items, withClosed).rate!);
        const { submitted, total: count, rate } = rateOf(shown.flatMap(({ items }) => items), withClosed);
        total.replaceChildren(...(rate === undefined ? [] : [make("strong", "", `${rate}%`), make("span", "", `${count}件中 ${submitted}件を提出`), bar(rate)]));
        reader.show(shown, notice);
    };
    box.addEventListener("change", () => { withClosed = box.checked; render(); });
    const load = async (force = false) => {
        try {
            const { courses: found, failed } = await fetchAll(force, stale => { courses = stale; notice = "更新しています…"; render(); });
            courses = found;
            notice = failed ? `${failed}件の講義は更新できませんでした` : "";
            render();
        } catch (error) {
            logger.error("提出率を集計できませんでした", error);
            reader.message("課題を取得できませんでした。右上の再読み込みをお試しください。");
        }
    };
    const reader = new Reader<CourseSummary>({
        empty: "課題のある講義はありません",
        onReload: () => load(true),
        filters: [total, closed],
        summary: rows => `${rows.length}講義`,
        row: ({ courseId, courseName, items }) => {
            const { submitted, total, rate } = rateOf(items, withClosed);
            const year = yearOf(courseName);
            return { id: courseId, title: courseName.replace(/\(\d{4}年度/, "("), sub: `${submitted} / ${total}件`, state: { label: `${rate}%`, tone: "muted" }, group: year ? `${year}年度` : "その他" };
        },
        detail: ({ items }) => {
            const { rate } = rateOf(items, withClosed);
            const table = make("table", "cs-rate-table"), body = make("tbody");
            items.forEach(({ title, due, label, tone, closed }) => {
                const row = make("tr");
                row.append(make("td", "", title), make("td", "is-muted", due === undefined ? "期限なし" : shortDate(due)), make("td", `is-${tone}`, closed ? "未提出（締切済み）" : label));
                body.append(row);
            });
            table.append(body);
            return [bar(rate ?? 0), table];
        },
    });
    reader.element.classList.add("cs-rate");
    reader.message("提出状況を集計しています…");
    return { element: reader.element, load };
}

export const showSubmissionTrackerModal = (): void => {
    const existing = document.querySelector(".cs-tact-overlay .cs-rate");
    document.querySelector(".cs-tact-overlay")?.remove();
    if (existing) return; // もう一度押したら閉じる
    const overlay = make("div", "cs-tact-overlay");
    overlay.addEventListener("click", event => { if (event.target === overlay) overlay.remove(); });
    const modal = make("div", "cs-tact-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-label", "提出率");
    const header = make("div", "cs-tact-modal-header");
    const close = make("button", "cs-tact-modal-close");
    close.innerHTML = icon("close");
    close.setAttribute("aria-label", "閉じる");
    close.addEventListener("click", () => overlay.remove());
    header.append(make("h2", "", "提出率"), close);
    const content = make("div", "cs-tact-modal-content"), holder = make("div", "folder-ui-container");
    const { element, load } = createRates();
    holder.append(element);
    content.append(holder);
    modal.append(header, content);
    overlay.append(modal);
    document.body.append(overlay);
    void load();
};
