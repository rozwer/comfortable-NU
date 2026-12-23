/** 課題・小テスト・メモの 1 行。一覧、提出済み、非表示、ポップアップで同じものを使う。 */
import React from "react";
import { i18nMessage } from "../features/chrome";
import { Course } from "../features/course/types";
import { AssignmentEntry } from "../features/entity/assignment/types";
import { MemoEntry } from "../features/entity/memo/types";
import { QuizEntry } from "../features/entity/quiz/types";
import { icon } from "../features/shared/icons";
import { createDateString, dismissalTime, getRemainTimeString } from "../utils";
import { entryKey, EntryUnion } from "./entryTab";
import { EntryTitle } from "./entryTitle";

export type EntryWithCourse = { entry: EntryUnion; course: Course };
export type EntryAction = { icon: Parameters<typeof icon>[0]; label: string; run: (row: EntryWithCourse) => void };
/** left は左に縦に並べる丸ボタン、right は右端のボタン */
export type EntryActions = { left: EntryAction[]; right?: EntryAction };
export type Tone = "danger" | "warning" | "success" | "other" | "submitted";

/** 遅れて出せる課題は、締切を過ぎたら受付終了までの時間を見せる。 */
function deadline(entry: EntryUnion): number {
    return entry instanceof AssignmentEntry && entry.isDuePassed(Date.now() / 1000) ? entry.closeTime : entry.dueTime;
}

function resubmitText(entry: EntryUnion): string {
    const count = entry instanceof AssignmentEntry ? entry.allowResubmitNumber : undefined;
    if (count === "-1") return i18nMessage("resubmit_unlimited");
    if (count === "0") return i18nMessage("resubmit_none");
    return Number(count) > 0 ? i18nMessage("resubmit_count", [String(count)]) : "";
}

function EntryRow(props: EntryWithCourse & { isSubset: boolean; actions: EntryActions }) {
    const { entry, course } = props;
    const due = deadline(entry);
    const kind = entry instanceof QuizEntry ? "quiz" : entry instanceof MemoEntry ? "memo" : "";
    const late = entry instanceof AssignmentEntry && entry.dueTime < entry.closeTime && due === entry.closeTime;
    const until = dismissalTime(entry.checkTimestamp) / 1000;
    const resubmit = resubmitText(entry);
    const button = (action: EntryAction, className: string) => (
        <button type="button" key={action.icon} className={className} title={action.label} aria-label={`${action.label}: ${entry.title}`}
            onClick={() => action.run({ entry, course })} dangerouslySetInnerHTML={{ __html: icon(action.icon) }} />
    );
    return (
        <div className="cs-entry">
            {!props.isSubset && <div className="cs-entry-left">{props.actions.left.map(action => button(action, "cs-entry-round"))}</div>}
            <div className="cs-entry-main">
                <p className="cs-entry-due">
                    <span className="cs-assignment-date">{createDateString(due)}</span>
                    <span className="cs-assignment-time-remain">{getRemainTimeString(due)}</span>
                </p>
                <p className="cs-entry-title">
                    {late && <span className="cs-badge cs-badge-late">{i18nMessage("late")}</span>}
                    {kind && <span className="cs-badge">{i18nMessage(kind)}</span>}
                    <EntryTitle entry={entry} courseID={course.id} isSubset={props.isSubset} />
                </p>
                {resubmit && <p className="cs-entry-note">{resubmit}</p>}
                {until > Date.now() / 1000 && until < entry.getCloseDate() &&
                    <p className="cs-entry-note">{i18nMessage("hidden_until", [createDateString(until)])}</p>}
            </div>
            {!props.isSubset && props.actions.right && button(props.actions.right, "cs-entry-side")}
        </div>
    );
}

/** 講義ごとの枠に分け、枠も中身も締切の近い順に並べる。 */
export function EntryCourses(props: {
    rows: EntryWithCourse[];
    tone: Tone | ((earliest: number) => Tone);
    isSubset: boolean;
    actions: (entry: EntryUnion) => EntryActions;
}) {
    const courses = new Map<string, EntryWithCourse[]>();
    const rows = [...props.rows].sort((a, b) => deadline(a.entry) - deadline(b.entry) || a.entry.title.localeCompare(b.entry.title));
    for (const row of rows) courses.set(row.course.id, [...courses.get(row.course.id) ?? [], row]);
    return (
        <>
            {[...courses].map(([id, rows]) => {
                const tone = typeof props.tone === "string" ? props.tone : props.tone(deadline(rows[0].entry));
                const name = rows[0].course.name ?? "unknown course";
                return (
                    <div key={id} className={`cs-entry-course cs-assignment-${tone}`}>
                        {props.isSubset
                            ? <div className="cs-course-name">{name}</div>
                            : <a className="cs-course-name" href={`/portal/site/${id}`}>{name}</a>}
                        {rows.map(row => <EntryRow key={entryKey(row.entry)} {...row} isSubset={props.isSubset} actions={props.actions(row.entry)} />)}
                    </div>
                );
            })}
        </>
    );
}
