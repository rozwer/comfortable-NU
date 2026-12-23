import { Assignment, AssignmentEntry } from "./types";
import { Course } from "../../course/types";
import { MaxTimestamp } from "../../../constant";
import { isDismissed } from "../../merge";

/**
 * Decode Assignment data from Sakai REST API to AssignmentEntry array.
 * @param data - Data from Sakai REST API.
 * @returns {Array<AssignmentEntry>} - Decoded AssignmentEntry array.
 */
/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-19
 * Changes    : 課題データのデコード時に提出状態と再提出情報を取得
 * Category   : データ処理
 * -----------------------------------------------------------------
 */
/** 提出が済んでいるか。紙で出した課題などは提出日時が無いまま返却されるので、返却済みも含める。 */
export function hasSubmission(assignment: { submissions?: { dateSubmitted?: unknown; returned?: unknown }[] } | undefined): boolean {
    const submission = assignment?.submissions?.[0];
    return Boolean(submission?.dateSubmitted || submission?.returned);
}

export function assignmentTime(assignment: any, field: "dueTime" | "openTime" | "closeTime"): number | undefined {
    const seconds = assignment?.[field]?.epochSecond;
    const time = seconds != null ? Number(seconds) * 1000 : Date.parse(assignment?.[field + "String"]);
    return Number.isFinite(time) ? time : undefined;
}
/** 秒。締切が無い課題は「期限なし」の値にする */
const dueSeconds = (json: any) => { const time = assignmentTime(json, "dueTime"); return time === undefined ? MaxTimestamp : time / 1000; };
const closeSeconds = (json: any) => { const time = assignmentTime(json, "closeTime"); return time === undefined ? dueSeconds(json) : time / 1000; };

const openTime = (json: any) => { const time = assignmentTime(json, "openTime"); return time === undefined ? undefined : new Date(time).toISOString(); };

export const decodeAssignmentFromAPI = (data: Record<string, any>): Array<AssignmentEntry> => {
    return data.assignment_collection
        .filter((json: any) => {
            // 提出済み課題は closeTime が過去でも保持する
            if (hasSubmission(json)) return true;
            return closeSeconds(json) >= Date.now() / 1000;
        })
        .map((json: any) => {
            // ユーザーによる提出状態を確認
            const submitted = hasSubmission(json);
            let allowResubmitNumber = "-1"; // デフォルト値
            
            // 提出物情報がある場合は提出状態を取得
            if (json.submissions && json.submissions.length > 0) {
                // 再提出可能回数を取得（プロパティに存在する場合）
                if (json.submissions[0].properties && json.submissions[0].properties.allow_resubmit_number) {
                    allowResubmitNumber = json.submissions[0].properties.allow_resubmit_number;
                }
            }
            
            // allowResubmissionフィールドをチェック
            // allowResubmissionがfalseの場合は再提出不可として0に設定
            if (json.allowResubmission === false) {
                allowResubmitNumber = "0";
            }
            
            return new AssignmentEntry(
                json.id,
                json.title,
                dueSeconds(json),
                closeSeconds(json),
                false,
                openTime(json),
                submitted,
                allowResubmitNumber
            );
        });
};

/**
 * Decode Assignment data from Storage to Assignment array.
 * @param data - Data from Storage.
 * @returns {Array<Assignment>} - Decoded Assignment array.
 */
export const decodeAssignmentFromArray = (data: Array<any>): Array<Assignment> => {
    const assignments: Array<Assignment> = [];
    if (typeof data === "undefined") return assignments;
    for (const assignment of data) {
        const course: Course = new Course(assignment.course.id, assignment.course.name, assignment.course.link);
        const isRead: boolean = assignment.isRead;
        const entries: Array<AssignmentEntry> = [];
        /**
         * -----------------------------------------------------------------
         * Modified by: roz
         * Date       : 2025-05-19
         * Changes    : 課題データの格納時に提出状態と再提出情報を取得
         * Category   : データ処理
         * -----------------------------------------------------------------
         */
        for (const e of assignment.entries) {
            const entry = new AssignmentEntry(
                e.id, 
                e.title, 
                e.dueTime, 
                e.closeTime, 
                false, // 以前の版の手動チェック。提出したかは submitted で決める
                e.openTimeString || null,
                e.submitted || false,
                e.allowResubmitNumber || "-1",
                e.checkTimestamp || null
            );
            // 締切が延びた時に戻せるよう、非表示の印が付いたものは締切後も残す。
            if (entry.submitted || entry.getCloseDateTimestamp > Date.now() / 1000 || isDismissed(entry)) entries.push(entry);
        }
        assignments.push(new Assignment(course, entries, isRead));
    }
    return assignments;
};
