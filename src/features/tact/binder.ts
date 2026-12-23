/**
 * バインダー: 講義の資料・課題・お知らせ・メモを、授業の回ごとに分ける。
 * 名前に「第3回」などの番号があればそれを使い、無ければ授業の曜日と公開した日から決める。
 */
import { fromStorage, updateStorage } from "../storage";
import { Course, DAYS, normalizeTerm } from "./timetable-data";

const DAY = 24 * 60 * 60 * 1000;

export type Kind = "file" | "assignment" | "notice" | "memo";
export interface Item<T = any> {
    key: string;
    kind: Kind;
    title: string;
    /** 公開した時刻 */
    time?: number;
    /** 資料が入っているフォルダ。外側から順に */
    folders?: string[];
    /** 書いた時に決まっている回（メモ） */
    session?: number;
    data: T;
}
export interface Session { no: number; date?: number; items: Item[] }
/** 利用者が直した分。moved は項目の key → 回（0 は「講義全体」） */
export interface Fix { start?: string; moved?: Record<string, number> }

// ---- 回の番号を読む ----

const find = (text: string, patterns: RegExp[]) => {
    for (const pattern of patterns) {
        const value = Number(text.match(pattern)?.[1]);
        if (value) return value;
    }
    return undefined;
};
const clean = (text: string) => text.normalize("NFKC").replace(/\.(?=\d*[a-z])[a-z0-9]{1,5}$/i, "").trim();
/** 「第3回」「3回目」「Lecture 3」のように、回だとはっきり分かるもの */
export const surely = (text: string) => find(clean(text), [/第\s*(\d{1,2})\s*[回講週]/, /(?:^|\D)(\d{1,2})\s*回目/, /(?:^|[^a-z])(?:lec(?:ture)?|week)[ ._-]*(\d{1,2})(?!\d)/i]);
/** 「03_回路」「スライド3」のように、回らしいもの */
export const maybe = (text: string) => find(clean(text), [/^(\d{1,2})(?:[ ._-](?!\d)|(?=[^\d\s._/月-]))/, /(?:^|[^a-z])(?:no|vol|chap(?:ter)?)[ ._-]*(\d{1,2})(?!\d)/i, /[^\d/.-](\d{1,2})$/]);

const EXERCISE = /課題|レポート|演習|問題|小テスト|宿題|report|quiz|homework/i;
/** 「第1回レポート」の回は、授業の回とは限らない */
const COUNTED = new RegExp(`第\\s*[\\d０-９]+\\s*回\\s*の?\\s*(?:${EXERCISE.source})`, "i");

function numberOf({ title, folders = [] }: Item, max: number): { no: number; sure: boolean; name: string } | undefined {
    const names = [title, ...folders.slice().reverse()];
    for (const [read, sure] of [[surely, true], [maybe, false]] as const) {
        for (const name of names) {
            const no = read(name);
            if (no && no <= max) return { no, sure, name };
        }
    }
    return undefined;
}

// ---- 授業の日を決める ----

const STARTS: Record<string, [number, number]> = { spring: [4, 10], "spring-1": [4, 10], "spring-2": [6, 10], fall: [10, 1], "fall-1": [10, 1], "fall-2": [12, 1], any: [4, 10] };
const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
/** 連休と年末年始は授業が無い */
const isBreak = (date: Date) => {
    const day = (date.getMonth() + 1) * 100 + date.getDate();
    return day >= 1228 || day <= 105 || day >= 503 && day <= 505;
};

export function countOf(course: Course): number {
    const term = normalizeTerm(course.term);
    if (term === "any") return 30;
    return term.includes("-") && weekdays(course).length < 2 ? 8 : 15;
}
const weekdays = ({ slots }: Course) => Array.from(new Set(slots.map(slot => (DAYS.indexOf(slot[0]) + 1) % 7)));

/** 授業のある曜日の日付を順に並べる。始まりは学期の目安より 1 週早くしておく。 */
function classDays(course: Course, start?: string): number[] {
    const days = weekdays(course);
    if (!days.length) return [];
    const [month, date] = STARTS[normalizeTerm(course.term)];
    const from = start ? new Date(`${start}T00:00`) : new Date(Number(course.year), month - 1, date - 7);
    const list: number[] = [];
    if (start) list.push(from.getTime()); // 第1回だけ別の曜日のこともある
    for (let i = start ? 1 : 0; i < 330; i++) {
        const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
        if (days.includes(day.getDay()) && !isBreak(day)) list.push(day.getTime());
    }
    return list;
}

/** 公開した時刻から、それがどの授業日の分かを決める。2 日前からは次の授業の準備とみなす。 */
function dayFor(days: number[], time: number): number {
    const next = days.findIndex(day => day + DAY > time);
    if (next < 0) return days.length - 1;
    return days[next] - time <= 2 * DAY ? next : next - 1;
}

/**
 * 番号のある項目の公開日に合うよう、各回を授業日に割り当てる。
 * 休講で後ろへずれることはあるが、前へは戻らない。返り値は days の添字。
 */
function layOut(items: Item[], days: number[], count: number, steps: number[], base: number, fixed: boolean): number[] {
    const votes = new Map<number, Map<number, number>>(); // 回 → 授業日 → 件数
    const perDay = new Map<number, Set<number>>();
    const dated = items.filter(item => item.kind === "file" || item.kind === "notice").flatMap(item => {
        const found = numberOf(item, count);
        return found && !(found.sure ? COUNTED.test(found.name) : EXERCISE.test([item.title, ...item.folders ?? []].join("/"))) && item.time && item.time > days[0] - 7 * DAY && item.time < days[days.length - 1] ? [{ ...found, time: item.time }] : [];
    });
    const certain = dated.filter(({ sure }) => sure);
    const used = new Set(certain.map(({ no }) => no)).size > 1 ? certain : dated;
    used.forEach(({ no, time }) => { const day = midnight(time); perDay.set(day, (perDay.get(day) ?? new Set()).add(no)); });
    // 何回分もまとめて公開した日は、授業日の手掛かりにならない。
    used.filter(({ time }) => perDay.get(midnight(time))!.size < 3).forEach(({ no, time }) => {
        const day = dayFor(days, time), own = votes.get(no) ?? new Map<number, number>();
        votes.set(no, own.set(day, (own.get(day) ?? 0) + 1));
    });
    const SHIFTS = 7;
    let best: { score: number; at: number[] } | undefined;
    for (const step of steps) {
        let rows: { score: number; at: number[] }[] = Array.from({ length: SHIFTS }, (_, shift) => ({ score: fixed && shift ? -Infinity : shift === base ? .5 : 1 - Math.abs(shift - base), /* 目安から離れるほど、裏付けを多く求める */ at: [] }));
        for (let no = 1; no <= count; no++) {
            rows = rows.map((_, shift) => {
                let from = rows[shift];
                for (let before = 0; before < shift; before++) if (no > 1 && rows[before].score - 1.5 > from.score) from = { ...rows[before], score: rows[before].score - 1.5 };
                const day = Math.min(days.length - 1, shift + step * (no - 1));
                return { score: from.score + Math.min(2, votes.get(no)?.get(day) ?? 0), at: [...from.at, day] };
            });
        }
        rows.forEach(row => { if (!best || row.score > best.score) best = row; });
    }
    return best!.at;
}

// ---- 分ける ----

export function bind(course: Course, items: Item[], fix: Fix = {}): Session[] {
    const count = countOf(course);
    const days = classDays(course, fix.start);
    const perWeek = weekdays(course).length;
    const [month, date] = STARTS[normalizeTerm(course.term)];
    const base = fix.start ? 0 : days.findIndex(day => day >= new Date(Number(course.year), month - 1, date).getTime());
    // 週 2 日の講義には、1 日で 1 回と数えるものと、1 週で 1 回と数えるものがある。
    const steps = perWeek < 2 || normalizeTerm(course.term).includes("-") ? [1] : [perWeek, 1];
    const at = days.length ? layOut(items, days, count, steps, base, !!fix.start) : [];
    const sessions: Session[] = Array.from({ length: count + 1 }, (_, no) => ({ no, date: no ? days[at[no - 1]] : undefined, items: [] }));

    const byDate = (time?: number) => {
        if (!time || !at.length || time < days[at[0]] - 2 * DAY) return 0;
        const day = dayFor(days, time);
        if (day > at[count - 1] + 1) return 0;
        let no = 0;
        at.forEach((own, i) => { if (own <= day) no = i + 1; });
        return no;
    };
    const plain = new Map<number, number>(); // 番号の無い資料を、同じ日にまとめて公開した件数
    items.forEach(item => { if (item.kind === "file" && item.time && !numberOf(item, count)) plain.set(midnight(item.time), (plain.get(midnight(item.time)) ?? 0) + 1); });
    const numbers = new Map<number, number>(); // 番号の付いた資料を、同じ日に公開した件数
    items.forEach(item => { if (item.kind === "file" && item.time && numberOf(item, count)) numbers.set(midnight(item.time), (numbers.get(midnight(item.time)) ?? 0) + 1); });
    const place = (item: Item): number => {
        const moved = fix.moved?.[item.key] ?? item.session;
        if (moved !== undefined && moved <= count) return moved;
        const found = numberOf(item, count);
        const guess = byDate(item.time);
        // 「演習問題2」も、2 回目の授業とは限らない。1 件ずつ公開されていて日付と合わなければ、日付で決める。
        if (item.kind === "file" && found && !found.sure && guess && Math.abs(found.no - guess) > 1 && EXERCISE.test(item.title) && numbers.get(midnight(item.time!))! < 3) return guess;
        if (item.kind === "file") return found?.no ?? (item.time && plain.get(midnight(item.time))! >= 8 ? 0 : guess);
        if (!found || item.kind === "memo") return guess;
        // 「レポート2」は 2 回目の授業とは限らない。日付と合う時だけ番号を使う。
        return !guess || Math.abs(found.no - guess) <= 1 || item.kind === "notice" && found.sure && !COUNTED.test(found.name) ? found.no : guess;
    };
    items.forEach(item => sessions[place(item)].items.push(item));
    const order: Kind[] = ["file", "assignment", "notice", "memo"];
    sessions.forEach(session => session.items.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)
        || a.title.localeCompare(b.title, "ja", { numeric: true })));
    // 通年でない講義に 16 回以上は無い。使っていない末尾の回は、通年の時だけ省く。
    if (count > 15) while (sessions.length > 16 && !sessions[sessions.length - 1].items.length) sessions.pop();
    return sessions;
}

/** 今日の回。無ければ次の回、学期が終わっていれば undefined。 */
export const currentSession = (sessions: Session[], now = Date.now()) => {
    const next = sessions.find(({ no, date }) => no > 0 && date !== undefined && date + DAY > now);
    return next && next.date! - now < 7 * DAY ? next.no : undefined;
};

/** シラバスの授業計画から、回ごとの内容を読む。番号が 1 から続いている時だけ使う。 */
export function parsePlan(text: string): Map<number, string> {
    const plan = new Map<number, string>();
    let expected = 1;
    text.normalize("NFKC").split("\n").forEach(line => {
        const match = line.match(/^\s*[(<[【]?\s*(?:第\s*)?(\d{1,2})(?:\s*[-~〜–,、・]\s*(?:第\s*)?(\d{1,2}))?\s*(?:回目?|週目?|講)?\s*[)>\]】]?\s*[:.,、)\s]?\s*(\S.*)$/);
        if (!match) return;
        const from = Number(match[1]), to = Math.max(from, Number(match[2]) || from);
        if (from !== expected || to > 30) return;
        for (let no = from; no <= to; no++) plan.set(no, match[3].trim());
        expected = to + 1;
    });
    return plan.size >= 5 ? plan : new Map();
}

// ---- 直した分の保存 ----

const KEY = "binder";
const all = (stored: any): Record<string, Fix> => stored ?? {};
export const loadFix = async (courseId: string): Promise<Fix> => (await fromStorage(location.hostname, KEY, all))[courseId] ?? {};
export const changeFix = async (courseId: string, edit: (fix: Fix) => Fix): Promise<Fix> =>
    (await updateStorage<Record<string, Fix>>(location.hostname, KEY, {}, stored => ({ ...stored, [courseId]: edit(stored[courseId] ?? {}) })))[courseId];
