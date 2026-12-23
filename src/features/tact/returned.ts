/** 返却された課題。課題の取り置きから拾うので、通信は増えない。 */
import { fetchCourse } from "../api/fetch";
import { knownAssignments } from "./coursework";

/** 講義 ID ごとの、返却された課題。返却が無い講義も空で入れ、確認済みと分かるようにする。 */
export type Returned = Record<string, any[]>;

export async function loadReturned(): Promise<Returned> {
    const returned: Returned = {};
    (await knownAssignments(fetchCourse().map(({ id }) => id))).forEach((list, id) => { returned[id] = list.filter(item => item.submissions?.[0]?.returned); });
    return returned;
}

/** 評価やコメントが後から変わったら、別の返却として数える。 */
export const returnedKey = (item: any) => {
    const { grade, feedbackComment, feedbackText } = item.submissions[0];
    const comment = `${feedbackText ?? ""}\n${feedbackComment ?? ""}`;
    let hash = 0;
    for (let i = 0; i < comment.length; i++) hash = (hash * 31 + comment.charCodeAt(i)) | 0;
    return `r:${item.id}:${grade ?? ""}|${comment.length - 1}|${(hash >>> 0).toString(36)}`;
};
