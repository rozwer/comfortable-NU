/** 時間割に使う講義の情報と、利用者が付けた色・教室など。 */
import { TimetableShowAllCoursesStorage, TimetableTermStorage, TimetableYearStorage } from "../../constant";
import { fetchDirect } from "../api/fetch";
import { cached, eachLimited } from "../cache";
import { fromStorage, toStorage, updateStorage } from "../storage";
import { DEFAULT_STYLE, Style } from "./timetable-image";
import { createLogger } from "../../utils/logger";

const logger = createLogger("timetable");
const DAY = 24 * 60 * 60 * 1000;
export const DAYS = ["月", "火", "水", "木", "金", "土", "日"];
export const TERMS = ["spring", "spring-1", "spring-2", "fall", "fall-1", "fall-2"] as const;
export type Term = typeof TERMS[number];

export interface Course {
    id: string;
    title: string;
    year: string;
    /** 「春」「秋２期」など、TACT の表記のまま */
    term: string;
    /** 「月3」の形。集中講義などは空 */
    slots: string[];
    url: string;
}
export interface Placed extends Course { room: string; teacher: string; color: string }

export function normalizeTerm(term: string): Term | "any" {
    const text = term.normalize("NFKC").toLowerCase();
    const half = /春|前期|spring/.test(text) ? "spring" : /秋|後期|fall/.test(text) ? "fall" : undefined;
    if (!half || /通年/.test(text)) return "any";
    const part = /ii|2|二/.test(text) ? "-2" : /i(?!ng)|1|一/.test(text) ? "-1" : "";
    return `${half}${part}` as Term;
}

/** 「電子回路(2026年度秋/月３限,木２限)」を読む */
export function parseCourse(name: string, url: string): Course | undefined {
    // 「(Aクラス, 2024年度秋/火１限,火２限)」のように、年度の前にクラスが入る講義もある。
    const match = name.match(/^(.+)\((?:([^()]*?)\s*[,，、]\s*)?(\d{4})年度([^/\\]*)[/\\]([^)]*)\)/);
    const id = url.match(/\/portal\/site-?[a-z]*\/([^/?#]+)/)?.[1];
    if (!match || !id) return undefined;
    const number = (period: string) => /\d/.test(period) ? Number(period) : "一二三四五六七八".indexOf(period) + 1;
    // 「火3-5限」「月1・2限」のような書き方も読む。
    const slots = Array.from(match[5].normalize("NFKC").matchAll(/([月火水木金土日])\s*((?:[一二三四五六七八]|\d+)(?:\s*[-~〜–・,、]\s*(?:[一二三四五六七八]|\d+))*)\s*限/g)).flatMap(([, day, text]) => {
        const periods = text.match(/[一二三四五六七八]|\d+/g)!.map(number);
        const [from, to] = [periods[0], periods[periods.length - 1]];
        const range = /[-~〜–]/.test(text) && to >= from && to <= 8;
        return (range ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : periods).map(period => day + period);
    });
    return { id, title: match[1].trim() + (match[2] ? ` ${match[2].trim()}` : ""), year: match[3], term: match[4].trim(), slots: Array.from(new Set(slots)), url };
}

/** TACT の画面にある講義。all: お気に入り以外も含める */
export function readCourses(all: boolean): Course[] {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(all ? ".fav-sites-entry .fav-title a" : '.Mrphs-sitesNav__menuitem a.link-container[title]'));
    const found = new Map<string, Course>();
    links.forEach(link => {
        const course = parseCourse(link.title || link.textContent?.trim() || "", link.href);
        if (course && !found.has(course.id)) found.set(course.id, course);
    });
    return Array.from(found.values());
}

/** 春学期を選ぶと春１期・春２期も出す。春１期を選ぶと、通しの春学期の講義も出す。 */
export const inTerm = (course: Course, year: string, term: Term) => {
    const own = normalizeTerm(course.term);
    if (course.year !== year) return false;
    return own === "any" || own === term || own.split("-")[0] === term.split("-")[0] && (!own.includes("-") || !term.includes("-"));
};

/** 今の学期。年度は 4 月から */
export function currentTerm(now = new Date()): { year: string; term: Term } {
    const month = now.getMonth() + 1;
    return { year: String(now.getFullYear() - (month < 4 ? 1 : 0)), term: month >= 4 && month <= 9 ? "spring" : "fall" };
}

const SEEN = "timetableSeenIn";
const stamp = () => { const { year, term } = currentTerm(); return `${year}-${term}`; };

/** 前に選んだ学期。学期が変わったら、今の学期に戻す。 */
export async function loadChoice(): Promise<{ year: string; term: Term; all: boolean }> {
    const text = (key: string) => fromStorage<string>(location.hostname, key, stored => stored === undefined ? "" : String(stored));
    const all = await fromStorage<boolean>(location.hostname, TimetableShowAllCoursesStorage, stored => stored === true);
    const [year, term] = [await text(TimetableYearStorage), await text(TimetableTermStorage)];
    if (await text(SEEN) !== stamp() || !year || !TERMS.includes(term as Term)) return { ...currentTerm(), all };
    return { year, term: term as Term, all };
}

export async function saveChoice({ year, term, all }: { year: string; term: Term; all: boolean }): Promise<void> {
    await toStorage(location.hostname, TimetableYearStorage, year);
    await toStorage(location.hostname, TimetableTermStorage, term);
    await toStorage(location.hostname, TimetableShowAllCoursesStorage, all);
    await toStorage(location.hostname, SEEN, stamp());
}

/** 講義サイトの説明にある「(河口 信夫/KAWAGUCHI Nobuo)」から先生の名前を取り出す */
export function teacherIn(description: string): string {
    for (const [, name, roman] of description.matchAll(/\(([^()/]+)\/([A-Z][^()]*)\)/g)) {
        if (!/\d|年度/.test(name) && !/\d/.test(roman)) return name.replace(/\s+/g, " ").trim();
    }
    return "";
}

export async function loadTeachers(courses: Course[]): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    await eachLimited(courses, 5, async ({ id }) => {
        try {
            const { data } = await cached<string>(`teacher:${id}`, 7 * DAY, async () => {
                const site = await fetchDirect(`/direct/site/${id}.json`);
                return teacherIn(site.description ?? "") || teacherIn(site.shortDescription ?? "") || site.contactName || "";
            });
            names[id] = data;
        } catch (error) {
            logger.warn("先生の名前を取得できませんでした", error);
        }
    });
    return names;
}

// 色・教室などは、講義 ID ごとに保存する。以前の版は講義名ごとで、同じ名前の別の講義にも付いていた。
const KEYS = { room: "cs-timetable-classrooms", color: "cs-timetable-course-colors", hidden: "cs-timetable-dropped-courses", teacher: "cs-timetable-teachers" } as const;
type Field = keyof typeof KEYS;
export type Custom = Record<Field, Record<string, any>>;

export async function loadCustom(): Promise<Custom> {
    const read = (field: Field) => fromStorage<Record<string, any>>(location.hostname, KEYS[field], stored => stored ?? {});
    return { room: await read("room"), color: await read("color"), hidden: await read("hidden"), teacher: await read("teacher") };
}

/** その講義の分だけを書き換える。空にした時も、以前の版の値に戻らないよう記録する。 */
export const saveCustom = (field: Field, courseId: string, value: string | boolean) =>
    updateStorage<Record<string, any>>(location.hostname, KEYS[field], {}, stored => {
        return { ...stored, [courseId]: value };
    });
export const customOf = (custom: Custom, field: Field, { id, title }: Pick<Course, "id" | "title">) => custom[field][id] ?? custom[field][title];

const TIMES = "cs-timetable-period-times";
export const DEFAULT_TIMES = ["08:45~10:15", "10:30~12:00", "13:00~14:30", "14:45~16:15", "16:30~18:00", "18:15~19:45"];
export const loadTimes = () => fromStorage<string[]>(location.hostname, TIMES, stored => DEFAULT_TIMES.map((time, i) => stored?.[i] || time));
export const saveTime = (index: number, time: string) =>
    updateStorage<string[]>(location.hostname, TIMES, [], stored => DEFAULT_TIMES.map((first, i) => i === index ? time : stored[i] || first));

const IMAGE = "cs-timetable-image";
export const loadStyle = () => fromStorage<Style>(location.hostname, IMAGE, stored => ({ ...DEFAULT_STYLE, ...(stored ?? {}) }));
export const saveStyle = (change: Partial<Style>) => updateStorage<Partial<Style>>(location.hostname, IMAGE, {}, stored => ({ ...stored, ...change }));

export const PALETTE = ["#DBE6F6", "#F7E4D2", "#D3EBE2", "#F5EDC6", "#F3DCE4", "#E3EDCF", "#E3DDF3", "#D3EAF1", "#F5D9D4", "#E9E3D4"];

/** 色を決めていない講義には、重ならないように順に割り当てる。白は「未設定」（以前の版の初期値）。 */
export function place(courses: Course[], custom: Custom, teachers: Record<string, string>, palette = PALETTE): Placed[] {
    const own = (course: Course) => {
        const color = customOf(custom, "color", course);
        return /^#[0-9a-f]{6}$/i.test(color ?? "") && color.toLowerCase() !== "#ffffff" ? color as string : undefined;
    };
    const taken = new Set(courses.map(course => own(course)?.toUpperCase()));
    const free = palette.filter(color => !taken.has(color.toUpperCase()));
    const auto = free.length ? free : palette;
    let next = 0;
    const colors = new Map<string, string>();
    // 同じ講義のサイトが複数ある時は 1 つにまとめる。
    const same = new Set<string>();
    return courses.filter(({ title, slots, term }) => { const key = `${title}|${slots}|${term}`; return !same.has(key) && !!same.add(key); }).map(course => {
        const { title } = course;
        const color = own(course) ?? colors.get(title) ?? auto[next++ % auto.length];
        if (!colors.has(title)) colors.set(title, color); // 春１期と春２期など、同じ名前の講義は同じ色にそろえる
        return { ...course, room: customOf(custom, "room", course) ?? "", teacher: customOf(custom, "teacher", course) || teachers[course.id] || "", color };
    });
}

/** 表に出す曜日と時限の数。土日と 6 限以降は、講義がある時だけ出す。 */
export function gridOf(courses: Course[]): { days: string[]; periods: number } {
    const slots = courses.flatMap(({ slots }) => slots);
    const last = Math.max(0, ...DAYS.map((day, i) => slots.some(slot => slot[0] === day) ? i : 0));
    return { days: DAYS.slice(0, Math.max(5, last + 1)), periods: Math.max(5, ...slots.map(slot => Number(slot.slice(1)))) };
}

/** 画面や画像に出す短い名前。「[遠隔]」などの印は外す。 */
export const shortTitle = (title: string) => title.replace(/^\s*[[［【][^\]］】]*[\]］】]\s*/, "") || title;
