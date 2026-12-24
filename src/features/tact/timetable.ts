/** 時間割の画面 */
import { dueByCourse, DueMap } from "../../components/favoritesBar";
import { MaxTimestamp } from "../../constant";
import { fetchCourse } from "../api/fetch";
import { getAssignments } from "../entity/assignment/getAssignment";
import { getQuizzes } from "../entity/quiz/getQuiz";
import { getStoredSettings } from "../setting/getSetting";
import { isDismissed } from "../merge";
import { i18nMessage } from "../chrome/index";
import { icon } from "../shared/icons";
import { createLogger } from "../../utils/logger";
import { newByCourse } from "./announcements";
import { make, shortDate } from "./reader";
import {
    Course, currentTerm, Custom, customOf, DAYS, DEFAULT_TIMES, gridOf, inTerm, loadChoice, loadCustom, loadTeachers, loadStyle, loadTimes, PALETTE, Placed, place, readCourses,
    saveChoice, saveCustom, saveStyle, saveTime, shortTitle, Term, TERMS,
} from "./timetable-data";
import { BACKGROUNDS, DEFAULT_STYLE, DESIGNS, drawTimetable, FontId, FONTS, loadFont, Size, SIZES, Style, themeOf } from "./timetable-image";
import { codeOf } from "../syllabus/syllabus";
import { openSyllabus } from "../syllabus/syllabus-ui";

const logger = createLogger("timetable");
const TERM_LABELS: Record<Term, string> = {
    spring: "timetable_semester_spring", "spring-1": "timetable_semester_spring_1", "spring-2": "timetable_semester_spring_2",
    fall: "timetable_semester_fall", "fall-1": "timetable_semester_fall_1", "fall-2": "timetable_semester_fall_2",
};

class Timetable {
    readonly element = make("div", "cs-tt");
    private year = currentTerm().year;
    private term: Term = currentTerm().term;
    private all = false;
    private editing = false;
    private custom: Custom = { room: {}, color: {}, hidden: {}, teacher: {} };
    private teachers: Record<string, string> = {};
    private times = DEFAULT_TIMES;
    private style: Style = DEFAULT_STYLE;
    /** 講義ごとの次の締切と、新着のお知らせの数 */
    private notes = new Map<string, string[]>();
    /** 締切の近さ。お気に入りバーの色分けと同じ */
    private due: DueMap = new Map();
    private redraw: () => void = () => undefined;

    async start(): Promise<void> {
        this.element.append(make("p", "loading-message", "時間割を読み込んでいます…"));
        const [choice, custom, times] = [await loadChoice(), await loadCustom(), await loadTimes()];
        Object.assign(this, choice);
        this.custom = custom;
        this.times = times;
        this.style = await loadStyle();
        this.render();
        await this.fill();
        await this.loadNotes().catch(error => logger.warn("締切と新着を調べられませんでした", error));
    }

    private get courses(): Course[] { return readCourses(this.all).filter(course => inTerm(course, this.year, this.term)); }
    private get placed(): Placed[] { return place(this.courses, this.custom, this.teachers).filter(course => !customOf(this.custom, "hidden", course)); }
    private get heading() { return `${this.year}年度 ${i18nMessage(TERM_LABELS[this.term])}`; }

    /** 先生の名前は後から届くので、表を先に出しておく */
    private async fill(): Promise<void> {
        const missing = this.courses.filter(({ id }) => this.teachers[id] === undefined);
        if (!missing.length) return;
        const names = await loadTeachers(missing);
        this.teachers = { ...this.teachers, ...names };
        if (Object.keys(names).some(id => names[id])) this.redraw();
    }

    private change(next: Partial<{ year: string; term: Term; all: boolean }>): void {
        Object.assign(this, next);
        saveChoice({ year: this.year, term: this.term, all: this.all }).catch(error => logger.warn("選んだ学期を保存できませんでした", error));
        this.render();
        void this.fill();
    }

    private button(label: string, run: () => void, primary = false): HTMLButtonElement {
        const button = make("button", primary ? "cs-reader-primary" : "cs-reader-action", label) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    }

    private select<T extends string>(label: string, options: [T, string][], value: T, run: (value: T) => void): HTMLSelectElement {
        const select = make("select") as HTMLSelectElement;
        select.setAttribute("aria-label", label);
        options.forEach(([id, text]) => select.append(new Option(text, id, false, id === value)));
        select.addEventListener("change", () => run(select.value as T));
        return select;
    }

    private render(): void {
        if (this.editing) return this.renderEditor();
        const now = Number(currentTerm().year);
        const years = Array.from(new Set([...Array.from({ length: 6 }, (_, i) => String(now + 1 - i)), this.year, ...readCourses(true).map(({ year }) => year)])).sort().reverse();
        const scopes = make("span", "cs-reader-scopes");
        scopes.setAttribute("role", "group");
        [false, true].forEach(all => {
            const button = this.button(all ? "すべての講義" : "お気に入り", () => this.change({ all }));
            button.setAttribute("aria-pressed", String(all === this.all));
            scopes.append(button);
        });
        const save = this.button("画像で保存・編集", () => { this.editing = true; this.render(); }, true);
        const bar = make("div", "cs-tt-bar");
        bar.append(
            this.select("年度", years.map((year): [string, string] => [year, `${year}年度`]), this.year, year => this.change({ year })),
            this.select("学期", TERMS.map((term): [Term, string] => [term, i18nMessage(TERM_LABELS[term])]), this.term, term => this.change({ term })),
            scopes, save,
        );
        const table = make("div", "cs-tt-main");
        this.redraw = () => {
            const courses = this.placed;
            save.disabled = !this.courses.length;
            table.replaceChildren(...(courses.length ? this.table(courses) : [this.empty()]));
        };
        this.element.replaceChildren(bar, table);
        this.redraw();
    }

    private empty(): HTMLElement {
        const box = make("div", "cs-explorer-empty");
        const hidden = this.courses.length > 0;
        box.append(make("p", "", hidden ? "この学期の講義は、すべて表示しない設定です。" : `${this.heading}の講義は${this.all ? "" : "お気に入りに"}ありません。`));
        if (!hidden && !this.all && readCourses(true).some(course => inTerm(course, this.year, this.term))) box.append(this.button("すべての講義から表示する", () => this.change({ all: true })));
        return box;
    }

    private table(courses: Placed[]): Node[] {
        const { days, periods } = gridOf(courses);
        const now = new Date();
        const here = currentTerm(now);
        const live = here.year === this.year && here.term === this.term.split("-")[0];
        const today = live ? DAYS[(now.getDay() + 6) % 7] : "";
        const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        const table = make("table", "cs-tt-table");
        const head = make("tr");
        head.append(make("th"), ...days.map(day => {
            const cell = make("th", day === today ? "is-today" : "", day);
            cell.setAttribute("scope", "col");
            return cell;
        }));
        const body = make("tbody");
        for (let period = 1; period <= periods; period++) {
            const row = make("tr"), name = make("th"), time = this.times[period - 1] ?? "";
            name.setAttribute("scope", "row");
            const [from, to] = time.split(/[~〜～\-–]/).map(text => text.trim().padStart(5, "0"));
            name.append(String(period), ...(time ? [make("span", "", from), make("span", "", to)] : []));
            row.append(name, ...days.map(day => {
                const cell = make("td", day === today && time && from <= clock && clock <= to ? "is-now" : "");
                cell.append(...courses.filter(({ slots }) => slots.includes(day + period)).map(course => this.card(course, this.due.get(course.id)?.due)));
                return cell;
            }));
            body.append(row);
        }
        table.append(head, body);
        const others = courses.filter(({ slots }) => !slots.length);
        if (!others.length) return [table];
        const list = make("div", "cs-tt-others");
        list.append(make("h4", "", "曜日・時限のない講義"), ...others.map(course => this.card(course, this.due.get(course.id)?.due)));
        return [table, list];
    }

    private card(course: Placed, due?: string): HTMLElement {
        const card = make("div", "cs-tt-course");
        if (due) card.dataset.due = due;
        const link = make("a") as HTMLAnchorElement;
        link.href = course.url;
        link.title = course.title;
        link.append(make("strong", "", shortTitle(course.title)), ...[course.room, course.teacher].filter(Boolean).map(text => make("span", "", text)),
            ...(this.notes.get(course.id) ?? []).map(text => make("span", "cs-tt-note", text)));
        card.append(link);
        if (codeOf(course.id)) {
            const syllabus = make("button", "cs-tt-syllabus", "シラバス") as HTMLButtonElement;
            syllabus.type = "button";
            syllabus.addEventListener("click", () => openSyllabus(course.id));
            card.append(syllabus);
        }
        return card;
    }

    private async loadNotes(): Promise<void> {
        const now = Date.now();
        const notes = new Map<string, string[]>();
        const add = (id: string, text: string) => notes.set(id, [...(notes.get(id) ?? []), text]);
        const assignments = await getAssignments(location.hostname, fetchCourse(), true);
        const quizzes = await getQuizzes(location.hostname, fetchCourse(), true);
        this.due = dueByCourse(await getStoredSettings(location.hostname), [...assignments, ...quizzes]);
        this.redraw();
        assignments.forEach(({ course, entries }) => {
            const next = entries.filter(entry => !isDismissed(entry) && !entry.submitted && !entry.hasFinished && entry.dueTime * 1000 > now && entry.dueTime < MaxTimestamp).sort((a, b) => a.dueTime - b.dueTime)[0];
            if (next) add(course.id, `締切 ${shortDate(next.dueTime * 1000)}`);
        });
        (await newByCourse()).forEach((count, id) => add(id, `新着 ${count}件`));
        this.notes = notes;
        if (!this.editing) this.redraw();
    }

    /** 左で講義ごとの設定、右で画像。変えたらその場で保存し、画像も描き直す。 */
    private renderEditor(): void {
        const bar = make("div", "cs-tt-bar");
        const back = this.button("時間割へ戻る", () => { this.editing = false; this.render(); });
        back.insertAdjacentHTML("afterbegin", icon("back"));
        const status = make("span", "is-muted");
        status.setAttribute("role", "status");
        bar.append(back, make("strong", "", this.heading), status);

        const preview = make("div", "cs-tt-preview");
        let canvas: HTMLCanvasElement | undefined;
        const saveImage = this.button("画像を保存", () => canvas?.toBlob(blob => {
                if (!blob) { status.textContent = "画像を作れませんでした"; return; }
                const link = document.createElement("a"), url = URL.createObjectURL(blob);
                link.href = url;
                link.download = `時間割_${this.heading.replace(" ", "_")}.png`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
            }), true);
        const draw = () => {
            const { font } = this.style;
            saveImage.disabled = true; // 描き終わるまで、前の画像を保存させない
            loadFont(font).then(() => { if (this.style.font === font) paint(); }).catch(error => {
                logger.error("フォントを読み込めませんでした", error);
                status.textContent = "画像を作れませんでした。もう一度お試しください";
            });
        };
        const paint = () => {
            canvas = drawTimetable(place(this.courses, this.custom, this.teachers, themeOf(this.style).colors).filter(course => course.slots.length && !customOf(this.custom, "hidden", course)), this.style, this.heading, this.times);
            canvas.setAttribute("role", "img");
            canvas.setAttribute("aria-label", "保存する画像の見本");
            preview.replaceChildren(canvas);
            saveImage.disabled = false;
        };
        const store = (work: Promise<unknown>) => {
            draw();
            work.then(() => { status.textContent = "保存しました"; }).catch(error => {
                logger.error("時間割の設定を保存できませんでした", error);
                status.textContent = "保存できませんでした";
            });
        };

        const list = make("div", "cs-tt-list");
        const presets = make("datalist") as HTMLDataListElement;
        presets.id = "cs-tt-colors";
        presets.append(...PALETTE.map(color => new Option(color, color)));
        const listed = new Set<string>();
        const rows: { course: Course; color: HTMLInputElement; teacher: HTMLInputElement }[] = [];
        const refresh = () => {
            const now = place(this.courses, this.custom, this.teachers, themeOf(this.style).colors);
            rows.forEach(({ course, color, teacher }) => {
                const own = now.find(({ id }) => id === course.id)!;
                color.value = own.color;
                if (document.activeElement !== teacher) teacher.value = own.teacher;
            });
            draw();
        };
        this.courses.forEach(course => {
            const { id, title, slots, term } = course;
            if (listed.has(`${title}|${slots}|${term}`)) return; // 表と同じく、同じ講義のサイトは 1 つにまとめる
            listed.add(`${title}|${slots}|${term}`);
            const row = make("div", "cs-tt-row");
            const write = (field: keyof Custom, value: string | boolean) => {
                this.custom[field] = { ...this.custom[field], [id]: value };
                store(saveCustom(field, id, value));
            };
            const input = (field: "room" | "teacher", label: string) => {
                const box = make("input") as HTMLInputElement;
                box.type = "text";
                box.placeholder = label;
                box.setAttribute("aria-label", `${title}の${label}`);
                box.value = customOf(this.custom, field, course) ?? "";
                box.addEventListener("change", () => {
                    write(field, box.value.trim());
                    if (field === "teacher") refresh(); // 空にしたら TACT の名前に戻す
                });
                return box;
            };
            const color = make("input") as HTMLInputElement;
            color.type = "color";
            color.setAttribute("list", presets.id);
            color.setAttribute("aria-label", `${title}の色`);
            color.addEventListener("change", () => { write("color", color.value); showControls(); refresh(); });
            const shown = make("input") as HTMLInputElement;
            shown.type = "checkbox";
            shown.checked = !customOf(this.custom, "hidden", course);
            shown.addEventListener("change", () => { write("hidden", !shown.checked); row.classList.toggle("is-off", !shown.checked); });
            row.classList.toggle("is-off", !shown.checked);
            const name = make("label", "cs-tt-name");
            name.append(shown, make("span", "", shortTitle(title)), make("small", "is-muted", course.slots.join("・") || "時限なし（画像には出ません）"));
            const teacher = input("teacher", "先生");
            row.append(name, color, input("room", "教室"), teacher);
            rows.push({ course, color, teacher });
            list.append(row);
        });

        const times = make("details", "cs-tt-times");
        times.append(make("summary", "", "時限の時刻"), ...DEFAULT_TIMES.map((_, i) => {
            const label = make("label"), box = make("input") as HTMLInputElement;
            box.type = "text";
            box.value = this.times[i];
            box.addEventListener("change", () => {
                this.times = this.times.map((time, n) => n === i ? box.value.trim() || DEFAULT_TIMES[i] : time);
                box.value = this.times[i];
                store(saveTime(i, this.times[i]));
            });
            label.append(`${i + 1}限`, box);
            return label;
        }));

        const set = (next: Partial<Style>) => {
            this.style = { ...this.style, ...next };
            store(saveStyle(next));
            showControls();
            refresh();
        };
        const line = (label: string, ...controls: HTMLElement[]) => {
            const row = make("div", "cs-tt-option");
            row.append(make("span", "", label), ...controls);
            return row;
        };
        /** 並べたボタンから 1 つ選ぶ */
        const choice = <K extends keyof Style>(label: string, key: K, items: [Style[K], string][]) => {
            const group = make("span", "cs-reader-scopes");
            group.setAttribute("role", "group");
            group.setAttribute("aria-label", label);
            items.forEach(([value, text]) => {
                const button = this.button(text, () => set({ [key]: value } as unknown as Partial<Style>));
                button.setAttribute("aria-pressed", String(this.style[key] === value));
                group.append(button);
            });
            return line(label, group);
        };
        const check = (label: string, key: "teacher" | "room" | "time" | "empty") => {
            const wrap = make("label"), box = make("input") as HTMLInputElement;
            box.type = "checkbox";
            box.checked = this.style[key];
            box.addEventListener("change", () => set({ [key]: box.checked }));
            wrap.append(box, label);
            return wrap;
        };
        const design = make("div", "cs-tt-design");
        const showControls = () => {
            const { background, page } = this.style;
            const swatches = make("span", "cs-tt-swatches");
            BACKGROUNDS.forEach(([id, label]) => {
                const swatch = make("button", id === "custom" ? "cs-tt-swatch is-custom" : "cs-tt-swatch") as HTMLButtonElement;
                swatch.type = "button";
                swatch.title = label;
                swatch.setAttribute("aria-label", `背景: ${label}`);
                swatch.setAttribute("aria-pressed", String(background === id));
                const theme = themeOf({ background: id, page });
                swatch.style.setProperty("--swatch", `linear-gradient(135deg, ${theme.page} 50%, ${theme.plain} 50%)`);
                if (id === "custom") swatch.textContent = "他";
                swatch.addEventListener("click", () => set({ background: id }));
                swatches.append(swatch);
            });
            if (background === "custom") {
                const own = make("input") as HTMLInputElement;
                own.type = "color";
                own.value = page;
                own.setAttribute("aria-label", "背景の色");
                own.addEventListener("change", () => set({ page: own.value }));
                swatches.append(own);
            }
            design.replaceChildren(
                choice("デザイン", "design", Object.entries(DESIGNS) as [Style["design"], string][]),
                line("背景", swatches),
                choice("フォント", "font", Object.entries(FONTS) as [FontId, string][]),
                choice("文字", "scale", [[.88, "小"], [1, "中"], [1.14, "大"]]),
                choice("揃え", "align", [["left", "左"], ["center", "中央"]]),
                choice("角", "radius", [[0, "四角"], [18, "少し丸く"], [36, "丸く"]]),
                line("入れるもの", check("先生", "teacher"), check("教室", "room"), check("時刻", "time"), check("空きコマ", "empty")),
            );
            list.classList.toggle("is-plain", this.style.design === "plain");
            resetColors.hidden = this.style.design === "plain" || !this.courses.some(course => customOf(this.custom, "color", course));
        };
        const resetColors = this.button("講義の色を最初に戻す", () => {
            const ids = this.courses.filter(course => customOf(this.custom, "color", course)).map(({ id }) => id);
            ids.forEach(id => { this.custom.color = { ...this.custom.color, [id]: "" }; });
            store(ids.reduce((before, id) => before.then(() => saveCustom("color", id, "")), Promise.resolve() as Promise<unknown>));
            showControls();
            refresh();
        });
        const options = make("div", "cs-tt-options");
        options.append(
            this.select("画像の大きさ", (Object.keys(SIZES) as Size[]).map((size): [Size, string] => [size, SIZES[size].label]), this.style.size, size => set({ size })),
            saveImage,
        );
        const left = make("div", "cs-tt-settings"), right = make("div", "cs-tt-output"), body = make("div", "cs-tt-editor");
        left.append(design, presets, list, resetColors, times);
        right.append(options, preview);
        body.append(left, right);
        this.element.replaceChildren(bar, body);
        this.redraw = refresh;
        showControls();
        refresh();
    }
}

export const showTimetableModal = (): void => {
    document.querySelector(".cs-tact-overlay")?.remove();
    const overlay = make("div", "cs-tact-overlay");
    overlay.addEventListener("click", event => { if (event.target === overlay) overlay.remove(); });
    const modal = make("div", "cs-tact-modal cs-tt-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-label", "時間割");
    const header = make("div", "cs-tact-modal-header");
    const close = make("button", "cs-tact-modal-close");
    close.innerHTML = icon("close");
    close.setAttribute("aria-label", "閉じる");
    close.addEventListener("click", () => overlay.remove());
    header.append(make("h2", "", "時間割"), close);
    const content = make("div", "cs-tact-modal-content");
    const timetable = new Timetable();
    content.append(timetable.element);
    modal.append(header, content);
    overlay.append(modal);
    document.body.append(overlay);
    // 締切の色は、利用者が設定で変えられる。
    getStoredSettings(location.hostname).then(({ color }) => Object.entries(color).forEach(([name, value]) => modal.style.setProperty(`--${name}`, String(value))))
        .catch(error => logger.warn("色の設定を読めませんでした", error));
    timetable.start().catch(error => {
        logger.error("時間割を表示できませんでした", error);
        timetable.element.replaceChildren(make("p", "error-message", "時間割を表示できませんでした。開き直してください。"));
    });
};
