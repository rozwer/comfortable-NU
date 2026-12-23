/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 課題ステータス判定ロジック拡張と表示制御機能改善
 * Category   : ロジック拡張
 * -----------------------------------------------------------------
 */
// filepath: /home/rozwer/sakai/comfortable-sakai/src/components/entryTab.tsx
import React, { useMemo, useState, useEffect } from "react";
import { Assignment, AssignmentEntry } from "../features/entity/assignment/types";
import { Course } from "../features/course/types";
import { Memo, MemoEntry } from "../features/entity/memo/types";
import { Quiz, QuizEntry } from "../features/entity/quiz/types";
import { DueCategory, getDaysUntil } from "../utils";
import { EntryActions, EntryCourses, EntryWithCourse, Tone } from "./entryRow";
import { useTranslation } from "./helper";
import { getSakaiCourses } from "../features/course/getCourse";
import { Settings } from "../features/setting/types";

// Every type in EntityUnion must implement IEntity
export type EntityUnion = Assignment | Quiz | Memo;
// Every type in EntryUnion must implement IEntry
export type EntryUnion = AssignmentEntry | QuizEntry | MemoEntry; // TODO: add Quiz, Memo, ...

export function entryKey(entry: EntryUnion): string {
    const kind = entry instanceof AssignmentEntry ? "assignment" : entry instanceof QuizEntry ? "quiz" : "memo";
    return kind + ":" + entry.getID();
}

export type MemoAddInfo = { course: Course; content: string; due: number };

const tones = { due24h: "danger", due5d: "warning", due14d: "success", dueOver14d: "other" } as const;
const isShown = (due: DueCategory): due is keyof typeof tones => due in tones;

/** 締切の近さで決まる枠の色 */
export function dueTone(due: number): Tone {
    const category = getDaysUntil(Date.now() / 1000, due);
    return isShown(category) ? tones[category] : "other";
}

export function EntryTab(props: {
    isSubset: boolean;
    showMemoBox: boolean;
    entities: EntityUnion[];
    showEmpty: boolean;
    settings: Settings;
    actions: (entry: EntryUnion) => EntryActions;
    onMemoAdd: (memo: MemoAddInfo) => Promise<boolean>;
}) {
    const emptyMessage = useTranslation("no_pending");
    const { showLateAcceptedEntry, hideUnpublishedAssignments } = props.settings.miniSakaiOption;
    const now = Date.now() / 1000;
    const rows: Record<keyof typeof tones, EntryWithCourse[]> = { due24h: [], due5d: [], due14d: [], dueOver14d: [] };
    for (const entity of props.entities) {
        const course = entity.getCourse();
        for (const entry of entity.entries) {
            const category = getDaysUntil(now, entry.getTimestamp(now, showLateAcceptedEntry), entry);
            // 未公開の課題は、設定で出す時だけ最後に入れる。提出済みと非表示は別のタブに出る。
            const due = category === "notPublished" && !hideUnpublishedAssignments ? "dueOver14d" : category;
            if (isShown(due)) rows[due].push({ entry, course });
        }
    }
    const shown = (Object.keys(tones) as (keyof typeof tones)[]).filter(due => rows[due].length);

    return (
        <>
            {!props.isSubset && <AddMemoBox shown={props.showMemoBox} courses={getSakaiCourses()} onMemoAdd={props.onMemoAdd} />}
            {props.showEmpty && !shown.length && <p className="cs-empty-message">{emptyMessage}</p>}
            {shown.map(due => <EntryCourses key={due} rows={rows[due]} tone={tones[due]} isSubset={props.isSubset} actions={props.actions} />)}
        </>
    );
}

function AddMemoBox(props: { shown: boolean; courses: Course[]; onMemoAdd: (memo: MemoAddInfo) => Promise<boolean> }) {
    const defaultDueDate = (): string => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        // ローカルタイムで "YYYY-MM-DDTHH:mm" を生成（toISOString は UTC なので使わない）
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const courseName = useTranslation("todo_box_course_name");
    const memoLabel = useTranslation("todo_box_memo");
    const dueDate = useTranslation("todo_box_due_date");
    const addBtnLabel = useTranslation("todo_box_add");

    const [selectedCourseID, setSelectedCourseID] = useState(props.courses[0]?.id ?? "");
    const [todoContent, setTodoContent] = useState("");
    const [todoDue, setTodoDue] = useState(defaultDueDate);
    const [searchQuery, setSearchQuery] = useState("");

    const filteredCourses = useMemo(() => {
        if (!searchQuery.trim()) {
            return props.courses;
        }
        return props.courses.filter(course => 
            course.name?.toLowerCase().includes(searchQuery.toLowerCase())
        );
    }, [props.courses, searchQuery]);

    // 検索クエリが変更されたときに、選択されたコースIDが現在フィルタリングされたリストに存在しない場合は最初のコースに設定
    useEffect(() => {
        if (filteredCourses.length > 0 && !filteredCourses.some(course => course.id === selectedCourseID)) {
            setSelectedCourseID(filteredCourses[0].id);
        }
    }, [filteredCourses, selectedCourseID]);

    const options = useMemo(() => {
        if (filteredCourses.length === 0) {
            return [
                <option value="" key="no-courses" disabled>
                    検索結果がありません
                </option>
            ];
        }
        return filteredCourses.map((course) => {
            return (
                <option value={course.id} key={`memo-option-${course.id}`}>
                    {course.name}
                </option>
            );
        });
    }, [filteredCourses]);

    if (!props.shown) {
        return null;
    }

    return (
        <div className='cs-memo-box addMemoBox'>
            <div className='cs-memo-item'>
                <p>{courseName}</p>
                <div className='cs-course-search-container'>
                    <input
                        type='text'
                        className='cs-course-search-input'
                        placeholder='講義名で検索...'
                        value={searchQuery}
                        onChange={(ev) => setSearchQuery(ev.target.value)}
                    />
                </div>
                <label>
                    <select
                        className='todoLecName'
                        value={selectedCourseID}
                        onChange={(ev) => setSelectedCourseID(ev.target.value)}
                    >
                        {options}
                    </select>
                </label>
            </div>
            <div className='cs-memo-item'>
                <p>{memoLabel}</p>
                <label>
                    <input
                        type='text'
                        className='todoContent'
                        value={todoContent}
                        onChange={(ev) => setTodoContent(ev.target.value)}
                    />
                </label>
            </div>
            <div className='cs-memo-item'>
                <p>{dueDate}</p>
                <label>
                    <input
                        type='datetime-local'
                        className='todoDue'
                        value={todoDue}
                        onChange={(ev) => setTodoDue(ev.target.value)}
                    />
                </label>
            </div>
            <div className='cs-memo-item'>
                <button
                    type='submit'
                    id='todo-add'
                    onClick={() => {
                        if (!filteredCourses.some(course => course.id === selectedCourseID) || todoDue === "") return;

                        let selectedCourse: Course | undefined = undefined;
                        for (const course of props.courses) {
                            if (course.id === selectedCourseID) {
                                selectedCourse = course;
                                break;
                            }
                        }
                        if (selectedCourse === undefined) return;

                        void props.onMemoAdd({
                            course: selectedCourse,
                            content: todoContent,
                            due: Date.parse(todoDue) / 1000
                        }).then(saved => {
                            if (!saved) return;
                            setTodoContent("");
                            setTodoDue(defaultDueDate());
                        });
                    }}
                    disabled={!filteredCourses.some(course => course.id === selectedCourseID) || todoDue === ""}
                >
                    {addBtnLabel}
                </button>
            </div>
        </div>
    );
}
