import { Assignment } from "../entity/assignment/types";
import { Quiz } from "../entity/quiz/types";
import { Course } from "../course/types";
import { decodeAssignmentFromAPI } from "../entity/assignment/decode";
import { decodeQuizFromAPI } from "../entity/quiz/decode";
import { courseAssignments } from "../tact/coursework";

/* Sakai のURLを取得する */
export const getBaseURL = (): string => {
    let baseURL = "";
    const match = location.href.match("(https?://[^/]+)/portal");
    if (match) {
        baseURL = match[1];
    }
    return baseURL;
};

/* Sakai のお気に入り欄からCourseを取得する（結果はページ内でキャッシュ） */
let cachedCourses: Array<Course> | null = null;
export const fetchCourse = (): Array<Course> => {
    if (cachedCourses) return cachedCourses;
    const baseURL = getBaseURL();
    const elementCollection = document.getElementsByClassName("fav-sites-entry");
    const elements = Array.prototype.slice.call(elementCollection);
    const courses: Array<Course> = [];
    for (const elem of elements) {
        const name = elem.querySelector("div a[href]");
        if (!name) continue;
        const m = name.href.match("(https?://[^/]+)/portal/site-?[a-z]*/([^/]+)");
        if (m && m[2][0] !== "~") {
            const course: Course = {
                id: m[2],
                name: name.title,
                link: baseURL + "/portal/site/" + m[2]
            };
            courses.push(course);
        }
    }
    if (courses.length > 0) cachedCourses = courses;
    return courses;
};

/** TACT の API を読む。ブラウザが持っている古い応答は使わず、15 秒で諦める。 */
export async function fetchDirect(path: string, useCache = false): Promise<any> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(getBaseURL() + path, {
            credentials: "include",
            cache: useCache ? "default" : "no-cache",
            signal: controller.signal
        });
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

/** maxAge ミリ秒以内に、ほかの画面が取った課題があればそれを使う。 */
export const fetchAssignment = async (course: Course, maxAge = 0): Promise<Assignment> => {
    const { data, failed } = await courseAssignments(course.id, maxAge);
    if (failed) throw new Error("課題を更新できませんでした");
    return new Assignment(course, decodeAssignmentFromAPI({ assignment_collection: data }), false);
};

export const fetchQuiz = async (course: Course, useCache = false): Promise<Quiz> => {
    const data = await fetchDirect(`/direct/sam_pub/context/${course.id}.json`, useCache);
    return new Quiz(course, decodeQuizFromAPI(data), true);
};
