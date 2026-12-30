/** シラバスの画面。左で自分の講義を選ぶと、右にシラバスが出る。 */
import { createLogger } from "../../utils/logger";
import { LINK } from "../tact/memo";
import { openMemo } from "../tact/memo-ui";
import { facts, make, Reader, section } from "../tact/reader";
import { Course, currentTerm, inTerm, normalizeTerm, readCourses } from "../tact/timetable-data";
import { allow, codeOf, isAllowed, loadSyllabus, pageUrl, Syllabus } from "./syllabus";

const logger = createLogger("syllabus");
export const OPEN_SYLLABUS = "cnu-open-syllabus";
export const openSyllabus = (siteId: string) => document.dispatchEvent(new CustomEvent(OPEN_SYLLABUS, { detail: siteId }));

/** 文中の URL をリンクにする */
export function linked(text: string): HTMLElement {
    const element = make("div", "cs-reader-text cs-syllabus-text");
    let last = 0;
    // 出てきた位置で区切る。同じ URL が 2 回あっても、別の URL の前半と同じでも、その場所に付く。
    for (const match of Array.from(text.matchAll(LINK))) {
        const url = match[0], at = match.index ?? 0;
        const link = make("a", "", url) as HTMLAnchorElement;
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        element.append(text.slice(last, at), link);
        last = at + url.length;
    }
    element.append(text.slice(last));
    return element;
}

export class SyllabusUI {
    readonly element = make("div", "folder-ui-container");
    private courses: Course[] = readCourses(true).filter(({ id }) => codeOf(id));
    private reader = new Reader<Course>({
        empty: "シラバスのある講義がありません",
        summary: rows => `${rows.length}講義`,
        row: ({ id, title, year, term, slots }) => ({ id, title, sub: slots.join("・") || "時限なし", group: `${year}年度 ${term}` }),
        detail: course => [this.detail(course)],
        onRead: () => undefined,
        onReload: async () => {
            if (!await isAllowed()) return this.askPermission();
            // 一覧を作り直す時に 2 回開くことがあるので、今の講義の取り置きを先に新しくする。
            if (this.wanted) await loadSyllabus(this.wanted, true).catch(error => logger.warn("シラバスを更新できませんでした", error));
            this.show();
        },
    });

    constructor(private wanted = location.pathname.match(/\/site\/([^/]+)/)?.[1]) {
        this.element.append(this.reader.element);
        this.reader.element.classList.add("cs-syllabus-reader");
        this.reader.message("読み込んでいます…");
        isAllowed().then(allowed => allowed ? this.show() : this.askPermission()).catch(error => {
            logger.error("シラバスを開けませんでした", error);
            this.reader.message(error.message);
        });
    }

    private button(label: string, run: () => void, primary = false): HTMLButtonElement {
        const button = make("button", primary ? "cs-reader-primary" : "cs-reader-action", label) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    }

    private askPermission(): void {
        this.reader.message("");
        const box = this.reader.element.querySelector(".cs-explorer-empty")!;
        const note = make("p", "", "名大のシラバスのページを、この画面で読めるようにします。最初の1回だけ、ブラウザの確認で「許可」を押してください。");
        const button = this.button("シラバスを使う", () => {
            button.disabled = true;
            allow().then(allowed => {
                if (allowed) return this.show();
                note.textContent = "許可されなかったので、シラバスを読めません。もう一度押すと、確認が出ます。";
                button.disabled = false;
            }).catch(error => {
                logger.error("許可の確認を出せませんでした", error);
                note.textContent = `許可の確認を出せませんでした（${error.message}）`;
                button.disabled = false;
            });
        }, true);
        box.replaceChildren(note, button);
    }

    private show(): void {
        const order = ({ year, term }: Course) => `${year}${normalizeTerm(term).startsWith("fall") ? 2 : normalizeTerm(term) === "any" ? 0 : 1}${term}`;
        const courses = this.courses.slice().sort((a, b) => order(b).localeCompare(order(a)));
        this.reader.show(courses);
        const now = currentTerm();
        const first = courses.find(({ id }) => id === this.wanted) ?? (this.element.clientWidth > 700 ? courses.find(course => inTerm(course, now.year, now.term)) ?? courses[0] : undefined);
        if (first) this.reader.choose(first.id);
    }

    private detail(course: Course): HTMLElement {
        const body = make("div", "cs-syllabus");
        this.wanted = course.id; // 再読み込みでも同じ講義を開く
        body.append(make("p", "is-muted", "シラバスを読み込んでいます…"));
        loadSyllabus(course.id).then(syllabus => {
            body.replaceChildren(...(syllabus ? this.content(course, syllabus) : [make("p", "is-muted", "この講義は、名大のシラバスに載っていません。")]));
        }).catch(error => {
            logger.error("シラバスを読めませんでした", error);
            body.replaceChildren(make("p", "is-error", error.message), this.button("もう一度読み込む", () => body.replaceWith(this.detail(course))));
        });
        return body;
    }

    private content(course: Course, { path, facts: rows, sections }: Syllabus): Node[] {
        const actions = make("p", "cs-reader-archive");
        const original = make("a", "cs-reader-action", "名大のページで開く") as HTMLAnchorElement;
        original.href = pageUrl(path);
        original.target = "_blank";
        original.rel = "noopener noreferrer";
        const site = make("a", "cs-reader-action", "講義サイトへ") as HTMLAnchorElement;
        site.href = course.url;
        actions.append(this.button("メモに残す", () => openMemo({ draft: { courseId: course.id, courseName: course.title, text: `${course.title}\n` } })), original, site);
        return [facts(rows), actions, ...sections.map(([title, text]) => section(title, linked(text)))];
    }
}
