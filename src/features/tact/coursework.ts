/** 講義の課題。ミニサカイ・課題タブ・提出率・返却・カレンダー・バインダーが、同じ取り置きを使う。 */
import { cached, peekCaches } from "../cache";
import { fetchDirect } from "../api/fetch";

const key = (courseId: string) => `assignments:${courseId}`;
const seconds = (time: any) => time?.epochSecond == null ? undefined : { epochSecond: time.epochSecond };

/** 画面で使う項目だけを残す。提出した本文や学生の情報は保存しない。 */
function slim(item: any): any {
    const { id, title, context, instructions, attachments, dueTimeString, closeTimeString, openTimeString, maxGradePoint, submissionType, allowResubmission } = item;
    const s = item.submissions?.[0];
    return {
        id, title, context, instructions, attachments, dueTimeString, closeTimeString, openTimeString, maxGradePoint, submissionType, allowResubmission,
        dueTime: seconds(item.dueTime), closeTime: seconds(item.closeTime), openTime: seconds(item.openTime),
        submissions: s ? [{
            returned: s.returned, late: s.late, grade: s.grade, dateSubmitted: s.dateSubmitted, dateSubmittedEpochSeconds: s.dateSubmittedEpochSeconds,
            feedbackText: s.feedbackText, feedbackComment: s.feedbackComment, feedbackAttachments: s.feedbackAttachments,
            properties: s.properties?.allow_resubmit_number ? { allow_resubmit_number: s.properties.allow_resubmit_number } : undefined,
        }] : [],
    };
}

export const courseAssignments = (courseId: string, maxAge: number, onStale?: (list: any[]) => void) =>
    cached<any[]>(key(courseId), maxAge, async () => {
        const list = (await fetchDirect(`/direct/assignment/site/${courseId}.json`)).assignment_collection;
        if (!Array.isArray(list)) throw new Error("課題の一覧を取得できませんでした");
        return list.map(slim);
    }, onStale);

/** 取り置きのある講義だけを返す。通信はしない。 */
export async function knownAssignments(courseIds: string[]): Promise<Map<string, any[]>> {
    const found = await peekCaches<any[]>(courseIds.map(key));
    return new Map(courseIds.filter(id => found[key(id)]).map((id): [string, any[]] => [id, found[key(id)]]));
}

/** 提出や確認をする TACT の画面を、新しいタブで開く */
export async function openAssignment(courseId: string, id: string): Promise<void> {
    const url = new URL((await fetchDirect(`/direct/assignment/deepLink/${courseId}/${id}.json`)).data.assignmentUrl);
    if (url.origin !== location.origin) throw new Error("想定外の URL です");
    window.open(url.href, "_blank", "noopener");
}
