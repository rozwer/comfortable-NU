import { Quiz } from "./types";
import { decodeQuizFromArray } from "./decode";
import { Course } from "../../course/types";
import { fetchQuiz } from "../../api/fetch";
import { fromStorage } from "../../storage";
import { refreshEntities } from "../refresh";
import { QuizFetchTimeStorage, QuizzesStorage } from "../../../constant";

export const getQuizzes = async (
    hostname: string,
    courses: Course[],
    useCache: boolean,
    includeCachedOnError = false
): Promise<Quiz[]> => {
    if (useCache) {
        const stored = await fromStorage(hostname, QuizzesStorage, decodeQuizFromArray);
        return courses.length ? stored.filter(quiz => courses.some(({ id }) => id === quiz.course.id)) : stored;
    }
    return refreshEntities(hostname, courses, decodeQuizFromArray, course => fetchQuiz(course), QuizzesStorage, QuizFetchTimeStorage, includeCachedOnError);
};
