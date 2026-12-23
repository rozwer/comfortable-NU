/** カレンダーに入れる締切を TACT から集める。TACT のページで動く。 */
import type { CalendarItem, Collected } from "../../../types/calendar-sync";
import { MaxTimestamp } from "../../constant";
import { fetchCourse } from "../api/fetch";
import { getAssignments } from "../entity/assignment/getAssignment";
import { getQuizzes } from "../entity/quiz/getQuiz";
import { setStorageDirect, withLock } from "../storage";

export interface Kinds { assignment: boolean; quiz: boolean }
const KINDS = "calendarSyncKinds";
export const loadKinds = async (): Promise<Kinds> => ({ assignment: true, quiz: true, ...(await chrome.storage.local.get(KINDS))[KINDS] });
/** 変えた種類だけを書く。別のタブで変えた方を消さない。 */
export const saveKinds = (change: Partial<Kinds>) => withLock("cnu-update", async () => setStorageDirect({ [KINDS]: { ...await loadKinds(), ...change } }));

/** これから締切が来るもの。期限のない小テストは除く。 */
export async function collectDeadlines(kinds: Kinds): Promise<Collected> {
    const courses = fetchCourse();
    const now = Date.now();
    const lists = {
        assignment: kinds.assignment ? await getAssignments(location.hostname, courses, false) : [],
        quiz: kinds.quiz ? await getQuizzes(location.hostname, courses, false) : [],
    };
    const types = (["assignment", "quiz"] as const).filter(type => kinds[type]);
    // 返ってくるのは、最新の内容を取れた講義だけ。
    const missed = courses.filter(({ id }) => types.some(type => !(lists[type] as { course: { id: string } }[]).some(({ course }) => course.id === id))).length;
    // 片方の種類だけ取れない時は、取れた方だけを入れる。
    if (!courses.length || types.every(type => !lists[type].length)) throw new Error("TACTから締切を取得できませんでした。TACTにログインしているか確かめてください");
    const pick = (type: CalendarItem["type"], list: { course: { id: string; name?: string; link: string }; entries: any[] }[]) => list.flatMap(({ course, entries }) => entries
        .filter(({ id, dueTime }) => id && dueTime && dueTime < MaxTimestamp && dueTime * 1000 > now)
        .map((entry): CalendarItem => ({
            type, id: String(entry.id), title: entry.title || "無題", due: entry.dueTime * 1000, course: course.name ?? "", courseId: course.id, url: course.link,
            done: !!(entry.submitted || entry.hasFinished),
        })));
    return {
        items: [...pick("assignment", lists.assignment), ...pick("quiz", lists.quiz)],
        courses: { assignment: lists.assignment.map(({ course }) => course.id), quiz: lists.quiz.map(({ course }) => course.id) },
        missed,
    };
}

/** 複数のタブが同時に同期して、先に集めた古い内容で上書きするのを防ぐ。集める所から同期まで、1 つずつ行う。 */
export const oneAtATime = <T>(run: () => Promise<T>) => withLock("cnu-calendar", run);
