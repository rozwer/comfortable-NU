/** 課題の一覧と本文 */
import { fetchCourse } from "../api/fetch";
import { assignmentTime, hasSubmission } from "../entity/assignment/decode";
export { assignmentTime };
import { icon } from "../shared/icons";
import { richText } from "../shared/rich-text";
import { createLogger } from "../../utils/logger";
import { openAssignment } from "./coursework";
import { openMemo } from "./memo-ui";
import { normalize, plainText } from "./notice-text";
import { attachments, facts, make, Reader, section, shortDate, timeLeft, Tone } from "./reader";

const logger = createLogger("assignments");
const GROUPS = ["これから", "提出・返却済み", "締め切り済み"];

export function assignmentState(assignment: any, now = Date.now()): { label: string; tone: Tone; group: number; late?: boolean } {
    const submission = assignment.submissions?.[0];
    if (submission?.returned) return { label: "返却済み", tone: "success", group: 1 };
    if (hasSubmission(assignment)) return { label: submission.late ? "提出済み（遅れ）" : "提出済み", tone: "success", group: 1 };
    const due = assignmentTime(assignment, "dueTime");
    const close = assignmentTime(assignment, "closeTime") ?? due;
    const closed = close !== undefined && close < now;
    // 紙で出す課題や出席の記録。TACT では提出の有無が分からない。
    if (assignment.submissionType === "NON_ELECTRONIC_ASSIGNMENT_SUBMISSION") return { label: "オンライン提出なし", tone: "muted", group: closed ? 2 : 0 };
    if ((assignmentTime(assignment, "openTime") ?? 0) > now) return { label: "公開前", tone: "muted", group: 0 };
    if (closed) return { label: "未提出", tone: "muted", group: 2 };
    return { label: "未提出", tone: "error", group: 0, late: due !== undefined && due < now };
}

/** これから出すものは締切の近い順、終わったものは新しい順 */
export function sortAssignments(list: any[], now = Date.now()): any[] {
    const keyed = list.map(item => ({ item, group: assignmentState(item, now).group, due: assignmentTime(item, "dueTime") }));
    return keyed.sort((a, b) => a.group - b.group
        || (a.group ? (b.due ?? 0) - (a.due ?? 0) : (a.due ?? Infinity) - (b.due ?? Infinity) || 0)
        || String(a.item.title).localeCompare(String(b.item.title), "ja", { numeric: true })).map(({ item }) => item);
}

const number = (value: unknown) => /^\d+(\.\d+)?$/.test(String(value ?? "")) ? String(Number(value)) : undefined;
export function grade(assignment: any): string | undefined {
    const submission = assignment.submissions?.[0];
    if (!submission?.returned || !submission.grade) return undefined;
    const score = number(submission.grade);
    const max = number(assignment.maxGradePoint);
    return score === undefined ? submission.grade : max ? `${score} / ${max}` : score;
}

/** 一覧に出す状態。成績が付いていれば、返却済みの代わりに見せる。 */
export function resultOf(assignment: any): ReturnType<typeof assignmentState> {
    const state = assignmentState(assignment), result = grade(assignment);
    return result ? { ...state, label: `評価 ${result}` } : state;
}

/** 提出や確認をする TACT の画面 */
function openInTact(assignment: any): HTMLElement {
    const canSubmit = assignmentState(assignment).group === 0 && assignment.submissionType !== "NON_ELECTRONIC_ASSIGNMENT_SUBMISSION";
    const button = make("button", "cs-reader-primary", canSubmit ? "TACTで提出する" : "TACTで開く") as HTMLButtonElement;
    button.type = "button";
    const note = make("span", "cs-reader-status");
    button.addEventListener("click", async () => {
        button.disabled = true;
        note.textContent = "";
        try {
            await openAssignment(assignment.context, assignment.id);
        } catch (error) {
            logger.warn("課題のページを開けませんでした", error);
            note.textContent = "開けませんでした。TACTの「課題」から開いてください。";
        } finally {
            button.disabled = false;
        }
    });
    const line = make("p", "cs-reader-actions");
    line.append(button, note);
    return line;
}

export function createAssignments(dir: () => string, onReload: () => Promise<void>): Reader<any> {
    const search = make("label", "cs-reader-search");
    search.innerHTML = `${icon("search")}<input type="search" placeholder="課題名・説明を検索" aria-label="課題を検索">`;
    const reader = new Reader<any>({
        empty: "課題はありません",
        onReload,
        filters: [search],
        summary: rows => {
            const count = rows.filter(row => row.state?.tone === "error").length;
            return count ? `未提出 ${count}件` : "提出が必要な課題はありません";
        },
        row: item => {
            const state = resultOf(item);
            const due = assignmentTime(item, "dueTime");
            const left = state.tone !== "error" || due === undefined ? "" : state.late ? "期限切れ・受付中" : timeLeft(due);
            return {
                id: String(item.id), title: item.title || "無題の課題", group: GROUPS[state.group], state,
                sub: [due === undefined ? "期限なし" : shortDate(due), left].filter(Boolean).join("　"),
            };
        },
        detail: item => [noteButton(item), ...assignmentDetail(item, dir())],
    });
    // 届いた一覧を覚えておき、検索の語を含むものだけを見せる。
    const show = reader.show.bind(reader);
    let items: any[] = [], notice: string | undefined, words: string[] = [];
    const render = () => {
        const found = items.filter(item => {
            const text = words.length ? normalize(`${item.title} ${plainText(item.instructions ?? "")}`) : "";
            return words.every(word => text.includes(word));
        });
        if (items.length && !found.length) reader.message("見つかりませんでした");
        else show(found, notice);
    };
    reader.show = (next, message) => { items = next; notice = message; render(); };
    search.addEventListener("input", event => {
        words = normalize((event.target as HTMLInputElement).value).split(/\s+/).filter(Boolean);
        render();
    });
    return reader;
}

function noteButton(item: any): HTMLElement {
    const button = make("button", "cs-reader-action", "メモに残す") as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", () => {
        const courseId = String(item.context ?? "");
        const due = assignmentTime(item, "dueTime");
        openMemo({ draft: { courseId, courseName: fetchCourse().find(({ id }) => id === courseId)?.name ?? courseId, text: `${item.title}\n${due === undefined ? "" : `締切 ${shortDate(due)}\n`}` } });
    });
    const line = make("p", "cs-reader-archive");
    line.append(button);
    return line;
}

export function assignmentDetail(item: any, dir: string): (Node | undefined)[] {
    const state = assignmentState(item);
    const submission = item.submissions?.[0];
    const due = assignmentTime(item, "dueTime");
    const close = assignmentTime(item, "closeTime");
    const sent = Number(submission?.dateSubmittedEpochSeconds);
    const comment = submission?.returned && [submission.feedbackText, submission.feedbackComment].filter(Boolean).join("<br>");
    return [
        facts([
            ["提出期限", due === undefined ? "なし" : shortDate(due)],
            ["遅れての提出", state.group === 0 && close !== undefined && due !== undefined && close > due ? `${shortDate(close)} まで` : undefined],
            ["状態", make("span", `is-${state.tone}`, state.label)],
            ["提出日時", submission?.dateSubmitted ? (sent ? shortDate(sent * 1000) : submission.dateSubmitted) : undefined],
            ["再提出", state.group === 1 && item.allowResubmission && submission?.properties?.allow_resubmit_number !== "0" && (close ?? 0) > Date.now() ? `${shortDate(close)} まで` : undefined],
            ["評価", grade(item)],
        ]),
        openInTact(item),
        comment ? section("先生からのコメント", wrap(comment)) : undefined,
        submission?.returned ? attachments(submission.feedbackAttachments, dir, "返却されたファイル") : undefined,
        section("課題の説明", item.instructions ? wrap(item.instructions) : make("p", "is-muted", "説明はありません")),
        attachments(item.attachments, dir),
    ];
}

export function wrap(html: string): HTMLElement {
    const element = make("div", "cs-reader-text");
    element.append(richText(html));
    return element;
}
