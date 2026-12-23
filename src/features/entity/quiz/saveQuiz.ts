import { QuizEntry } from "./types";
import { updateStorage } from "../../storage";
import { QuizzesStorage } from "../../../constant";

/** 非表示の印だけを保存する。締切などは、別のタブが取り直した新しい内容を残す。 */
export const saveQuizEntry = async (hostname: string, changedEntry: QuizEntry): Promise<void> => {
    await updateStorage<any[]>(hostname, QuizzesStorage, [], quizzes => quizzes.map(quiz =>
        ({ ...quiz, entries: quiz.entries.map((entry: any) => entry.id === changedEntry.id ? { ...entry, checkTimestamp: changedEntry.checkTimestamp } : entry) })));
};
