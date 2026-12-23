import { Memo, MemoEntry } from "./types";
import { updateStorage } from "../../storage";
import { decodeMemoFromArray } from "./decode";
import { MemosStorage } from "../../../constant";
import { Course } from "../../course/types";

const change = async (hostname: string, edit: (memos: Memo[]) => Memo[]): Promise<void> => {
    await updateStorage<Memo[]>(hostname, MemosStorage, [], stored => edit(decodeMemoFromArray(stored)));
};

export const saveMemoEntry = (hostname: string, changedEntry: MemoEntry) => change(hostname, memos => {
    memos.forEach(memo => { memo.entries = memo.entries.map(entry => entry.id === changedEntry.id ? changedEntry : entry); });
    return memos;
});

export const saveNewMemoEntry = (hostname: string, memoEntry: MemoEntry, course: Course) => change(hostname, memos => {
    if (memos.some(({ entries }) => entries.some(({ id }) => id === memoEntry.id))) return memos; // 別のタブで先に戻した
    const memo = memos.find(memo => memo.course.id === course.id);
    if (!memo) return [...memos, new Memo(course, [memoEntry])];
    memo.entries.push(memoEntry);
    return memos;
});

export const removeMemoEntry = (hostname: string, memoEntry: MemoEntry) => change(hostname, memos => {
    memos.forEach(memo => { memo.entries = memo.entries.filter(({ id }) => id !== memoEntry.id); });
    return memos;
});
