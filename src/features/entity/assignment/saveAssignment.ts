import _ from "lodash";
import { Assignment, AssignmentEntry } from "./types";
import { mergeEntries } from "../../merge";
import { updateStorage } from "../../storage";
import { decodeAssignmentFromArray } from "./decode";
import { AssignmentsStorage } from "../../../constant";
import { knownAssignments } from "../../tact/coursework";
import { Course } from "../../course/types";
import { fetchCourse } from "../../api/fetch";

/** 非表示などの印を付けた課題を保存する。取り置きだけにある新しい課題は、その講義に足す。 */
export const saveAssignmentEntry = async (hostname: string, changedEntry: AssignmentEntry): Promise<void> => {
    const stored: any[] = await updateStorage<any[]>(hostname, AssignmentsStorage, [], assignments => assignments.map(assignment =>
        ({ ...assignment, entries: assignment.entries.map((entry: any) => entry.id === changedEntry.id ? { ...entry, checkTimestamp: changedEntry.checkTimestamp } : entry) })));
    if (stored.some(({ entries }) => entries.some(({ id }: any) => id === changedEntry.id))) return;
    // 取得に失敗した講義は、保存した一覧に講義ごと無い。画面には取り置きから出ているので、今の講義からも探す。
    const courses = new Map([...fetchCourse(), ...stored.map(({ course }): Course => course)].map((course): [string, Course] => [course.id, course]));
    const known = await knownAssignments(Array.from(courses.keys()));
    const courseId = Array.from(known.keys()).find(id => known.get(id)!.some(item => item.id === changedEntry.id));
    if (!courseId) return;
    await updateStorage<any[]>(hostname, AssignmentsStorage, [], assignments => assignments.some(({ course }) => course.id === courseId)
        ? assignments.map(assignment => assignment.course.id === courseId ? { ...assignment, entries: [...assignment.entries, changedEntry] } : assignment)
        : [...assignments, { course: courses.get(courseId), entries: [changedEntry], isRead: false }]);
};

/** 講義を開いたので、その講義の課題を既読にする。画面に出ている課題も保存し、次に読んだ時に新しいものと数えないようにする。 */
export const markAssignmentsRead = (hostname: string, own: Assignment) =>
    updateStorage<any[]>(hostname, AssignmentsStorage, [], assignments => {
        const stored = decodeAssignmentFromArray(assignments);
        // 取得に失敗して保存した一覧に無い講義も、既読を覚えておく。
        if (!stored.some(({ course }) => course.id === own.course.id)) return [...stored, new Assignment(own.course, own.entries, true)];
        return stored.map(assignment => {
            if (assignment.course.id !== own.course.id) return assignment;
            const known = assignment.getEntriesMap();
            // 非表示の印は、別のタブで戻したばかりかもしれないので、必ず保存してある方を使う。
            const shown = new Map(own.entries.map((entry): [string, AssignmentEntry] => {
                const copy = _.cloneDeep(entry), old = known.get(entry.id);
                if (old) copy.checkTimestamp = old.checkTimestamp;
                return [copy.id, copy];
            }));
            const entries = mergeEntries(known, shown), kept = new Set(entries.map(({ id }) => id));
            // この画面が読んだ後に、別のタブで増えた課題も残す。
            return new Assignment(assignment.course, [...entries, ...assignment.entries.filter(({ id }) => !kept.has(id))], true);
        });
    });
