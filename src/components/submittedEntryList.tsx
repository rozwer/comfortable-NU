/**
 * 提出済み課題リスト表示コンポーネント
 * 提出済み課題の一覧表示と管理機能
 */
/**
 * -----------------------------------------------------------------
 * Created by: roz
 * Date       : 2025-05-20
 * Changes    : 提出済み課題のリスト表示用コンポーネント
 * Category   : UI追加
 * -----------------------------------------------------------------
 */
import React, { useMemo, useState, useEffect } from "react";
import { Course } from "../features/course/types";
import { EntryAction, EntryCourses, EntryWithCourse } from "./entryRow";
import { MemoAddInfo } from "./entryTab";
import { MaxTimestamp } from "../constant";
import { useTranslation } from "./helper";
import { getSakaiCourses } from "../features/course/getCourse";

/**
 * -----------------------------------------------------------------
 * Added by: roz
 * Date       : 2025-05-20
 * Changes    : 提出済みタブでのメモ追加機能
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
// EntryTab.tsxからコピーしたAddMemoBoxコンポーネント
function SubmittedAddMemoBox(props: { 
    shown: boolean; 
    courses: Course[]; 
    onMemoAdd: (memo: MemoAddInfo) => Promise<boolean>;
    onClose?: () => void;
    initialContent?: string;
    initialCourseId?: string;
    initialDueTime?: number;
}) {
    const defaultDueDate = (): string => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        return formatDueDate(d.getTime() / 1000);
    };

    // 既存の締め切り時間があれば使用する
    const formatDueDate = (timestamp?: number): string => {
        // 締切を過ぎてから出した課題は、過ぎた日時のままでは追加できない。
        if (!timestamp || timestamp === MaxTimestamp || timestamp * 1000 <= Date.now()) return defaultDueDate();
        const date = new Date(timestamp * 1000); // UnixタイムスタンプをJSの日付に変換
        
        // 日本時間（JST）でdatetime-local形式に変換
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        
        return `${year}-${month}-${day}T${hours}:${minutes}`;
    };

    const courseName = useTranslation("todo_box_course_name");
    const memoLabel = useTranslation("todo_box_memo");
    const dueDate = useTranslation("todo_box_due_date");
    const addBtnLabel = useTranslation("todo_box_add");

    const [selectedCourseID, setSelectedCourseID] = useState(props.initialCourseId || props.courses[0]?.id || "");
    const [todoContent, setTodoContent] = useState(props.initialContent || "");
    const [todoDue, setTodoDue] = useState(formatDueDate(props.initialDueTime));

    // propsが変更されたときに状態を更新
    useEffect(() => {
        if (props.initialCourseId) {
            setSelectedCourseID(props.initialCourseId);
        }
        if (props.initialContent) {
            setTodoContent(props.initialContent);
        }
        if (props.initialDueTime) {
            setTodoDue(formatDueDate(props.initialDueTime));
        }
    }, [props.initialCourseId, props.initialContent, props.initialDueTime]);

    const options = useMemo(() => {
        return props.courses.map((course) => {
            return (
                <option value={course.id} key={`memo-option-${course.id}`}>
                    {course.name}
                </option>
            );
        });
    }, [props.courses]);

    if (!props.shown) {
        return <div></div>;
    }

    return (
        <div className='cs-memo-box addMemoBox'>
            <div className='cs-memo-item'>
                <p>{courseName}</p>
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
                    id='todo-add-submitted'
                    onClick={() => {
                        if (selectedCourseID === "" || todoDue === "") return;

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
                            setTodoDue(formatDueDate());
                            props.onClose?.();
                        });
                    }}
                    disabled={selectedCourseID === "" || todoDue === ""}
                >
                    {addBtnLabel}
                </button>
            </div>
        </div>
    );
}

export function SubmittedEntryList(props: {
    entriesWithCourse: EntryWithCourse[];
    isSubset: boolean;
    showMemoBox: boolean;
    onMemoAdd: (memo: MemoAddInfo) => Promise<boolean>;
    onToggleMemoBox: (show: boolean) => void;
}) {
    const [selected, setSelected] = useState<EntryWithCourse | null>(null);
    // 閉じたら選んだ課題を忘れ、上の + で開き直した時は空の欄から始める。
    useEffect(() => { if (!props.showMemoBox) setSelected(null); }, [props.showMemoBox]);
    const addMemo: EntryAction = {
        icon: "plus",
        label: useTranslation("todo_box_add"),
        run: row => { setSelected(row); props.onToggleMemoBox(true); }
    };
    return (
        <>
            {!props.isSubset && props.showMemoBox && (
                <SubmittedAddMemoBox
                    shown
                    courses={getSakaiCourses()}
                    onMemoAdd={props.onMemoAdd}
                    onClose={() => props.onToggleMemoBox(false)}
                    initialContent={selected ? `[提出済課題] ${selected.entry.title}` : ""}
                    initialCourseId={selected?.course.id}
                    initialDueTime={selected?.entry.dueTime}
                />
            )}
            <EntryCourses rows={props.entriesWithCourse} tone="submitted" isSubset={props.isSubset} actions={() => ({ left: [addMemo] })} />
        </>
    );
}
