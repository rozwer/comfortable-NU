import { Assignment } from "./types";
import { decodeAssignmentFromAPI, decodeAssignmentFromArray } from "./decode";
import { Course } from "../../course/types";
import { fetchAssignment } from "../../api/fetch";
import { fromStorage } from "../../storage";
import { mergeEntities } from "../../merge";
import { knownAssignments } from "../../tact/coursework";
import { refreshEntities } from "../refresh";
import { AssignmentFetchTimeStorage, AssignmentsStorage } from "../../../constant";

/** 課題の中身は共通の取り置きから出し、こちらに保存した分からは非表示や既読だけを使う。課題タブなどが先に取り直した分も反映される。 */
async function overlay(stored: Assignment[], courses: Course[]): Promise<Assignment[]> {
    // 拡張のポップアップには講義の一覧が無いので、保存してある講義を使う。
    const all = courses.length ? courses : stored.map(({ course }) => course);
    const known = await knownAssignments(all.map(({ id }) => id));
    return all.flatMap(course => {
        const old = stored.filter(assignment => assignment.course.id === course.id);
        const list = known.get(course.id);
        return list ? mergeEntities(old, [new Assignment(course, decodeAssignmentFromAPI({ assignment_collection: list }), false)]) : old;
    });
}

export const getAssignments = async (
    hostname: string,
    courses: Course[],
    useCache: boolean,
    includeCachedOnError = false,
    maxAge = 0
): Promise<Assignment[]> => {
    if (useCache) return overlay(await fromStorage(hostname, AssignmentsStorage, decodeAssignmentFromArray), courses);
    const fresh = await refreshEntities(hostname, courses, decodeAssignmentFromArray, course => fetchAssignment(course, maxAge), AssignmentsStorage, AssignmentFetchTimeStorage, includeCachedOnError);
    return includeCachedOnError ? overlay(fresh, courses) : fresh;
};
