/** 講義メモの保存。拡張の保存領域に置くので、TACT のサイトデータを消しても残る。 */
import { fromStorage, isAway, updateStorage, withLock } from "../storage";

export interface Memo {
    id: string;
    /** 講義に付けないメモは空 */
    courseId: string;
    courseName: string;
    /** 1 行目を題として扱う */
    text: string;
    createdAt: number;
    updatedAt: number;
    archived?: boolean;
    /** バインダーで書いた時の、授業の回 */
    session?: number;
    /** 元になったお知らせ */
    notice?: { key: string; title: string };
}
interface Store { moved?: boolean; notes: Record<string, Memo> }

const AREA = "cnu-memos";
const KEY = "memos";
/** 以前の保存場所（TACT のページの localStorage） */
const OLD_KEY = "tact-lecture-notes";
const EMPTY: Store = { notes: {} };

export const titleOf = (memo: Memo) => memo.text.split("\n").map(line => line.trim()).find(Boolean) ?? "新しいメモ";
export const LINK = /https?:\/\/[^\s<>"「」『』（）、。]+/g;
export const linksIn = (text: string) => Array.from(new Set(text.match(LINK) ?? []));

/** 以前の形のメモ。リンクは別の欄だったので、本文の末尾へ「題 URL」の行で移す。 */
export function fromOld(list: unknown): Memo[] {
    if (!Array.isArray(list)) return [];
    return list.filter(note => note && typeof note.id === "string").map(note => {
        const links = (Array.isArray(note.links) ? note.links : []).filter((link: any) => link?.url)
            .map((link: any) => /^リンク \d+$/.test(link.title ?? "") || !link.title ? link.url : `${link.title} ${link.url}`);
        const createdAt = Date.parse(note.createdAt) || Date.now();
        return {
            id: note.id, courseId: note.lectureId ?? "", courseName: note.lectureName ?? "",
            text: [note.note ?? "", links.join("\n")].filter(Boolean).join("\n\n"), createdAt, updatedAt: Date.parse(note.updatedAt) || createdAt,
        };
    });
}

function readOld(): any[] {
    try {
        const list = JSON.parse(localStorage.getItem(OLD_KEY) ?? "[]");
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

/** 書いてからまだ保存していない画面。閉じてすぐ開き直しても、続きから書けるようにする。 */
export const waiting = new Set<() => Promise<unknown>>();

/** 初回だけ以前のメモを移す。元の分は、前の版に戻した時のために残しておく。 */
export async function loadMemos(): Promise<Memo[]> {
    await Promise.all(Array.from(waiting, flush => flush()));
    // 保存の途中なら、終わるのを待ってから読む。
    let store = await withLock("cnu-update", () => fromStorage<Store>(AREA, KEY, stored => stored ?? EMPTY));
    if (!store.moved) {
        const old = fromOld(readOld());
        store = await updateStorage<Store>(AREA, KEY, EMPTY, now => now.moved ? now : { moved: true, notes: { ...Object.fromEntries(old.map(memo => [memo.id, memo])), ...now.notes } });
    }
    return Object.keys(store.notes).map(id => store.notes[id]);
}

/** 変えたがまだ保存していない項目 */
const edits = new WeakMap<Memo, Set<keyof Memo>>();
/** この画面で作り、まだ一度も保存していないメモの id */
const fresh = new Set<string>();
export function editMemo(memo: Memo, change: Partial<Memo>): void {
    Object.assign(memo, change);
    edits.set(memo, new Set([...Array.from(edits.get(memo) ?? []), ...Object.keys(change) as (keyof Memo)[]]));
}

/**
 * 変えた項目だけを書き、別のタブで変えたほかの項目を残す。空になったメモは残さない。
 * 保存できたら画面のメモにも別のタブの変更を入れ、変わったものがあれば true を返す。別のタブで消されていれば、本文が空になる。
 */
export async function saveMemo(memo: Memo): Promise<boolean> {
    const keys = edits.get(memo), mine = { ...memo };
    edits.delete(memo);
    let saved: Memo;
    try {
        await updateStorage<Store>(AREA, KEY, EMPTY, store => {
            const notes = { ...store.notes }, old = notes[mine.id];
            const own = Object.fromEntries(Array.from(keys ?? [], key => [key, mine[key]]));
            // 別のタブで消したメモを、講義や回を変えただけで本文ごと戻さない。
            if (!old && keys && !keys.has("text") && !fresh.has(mine.id)) {
                saved = { ...mine, text: "" };
                return store;
            }
            saved = old && keys ? { ...old, ...own, updatedAt: Math.max(old.updatedAt, mine.updatedAt) } : mine;
            if (saved.text.trim()) notes[mine.id] = saved;
            else delete notes[mine.id];
            return { ...store, notes };
        });
    } catch (error) {
        edits.set(memo, new Set([...Array.from(keys ?? []), ...Array.from(edits.get(memo) ?? [])]));
        if (!keys && edits.get(memo)!.size === 0) edits.delete(memo);
        throw error;
    }
    fresh.delete(memo.id);
    if (edits.has(memo)) return false; // 保存の間に続きを書いた。次の保存で合わせる
    const changed = differs(memo, saved!);
    Object.assign(memo, { archived: undefined, session: undefined }, saved!);
    return changed;
}
const differs = (a: Memo, b: Memo) => a.text !== b.text || a.courseId !== b.courseId || a.session !== b.session || !!a.archived !== !!b.archived;

/** 片付けた印だけを変え、別のタブで書いた本文を残す。 */
export const archiveMemo = (id: string, archived: boolean) => updateStorage<Store>(AREA, KEY, EMPTY, store =>
    store.notes[id] ? { ...store, notes: { ...store.notes, [id]: { ...store.notes[id], archived } } } : store);

/** ほかのタブや画面での変更を受け取る。返した関数で止める。 */
export function watchMemos(run: (memos: Memo[]) => void): () => void {
    const watch = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        const store: Store | undefined = area === "local" ? changes[AREA]?.newValue?.[KEY] : undefined;
        if (store && !isAway()) run(Object.keys(store.notes).map(id => store.notes[id]));
    };
    chrome.storage.onChanged.addListener(watch);
    return () => chrome.storage.onChanged.removeListener(watch);
}

/** 画面のメモに、保存された内容を重ねる。書いている途中（busy）のものは画面の側を残す。 */
export function mergeMemos(mine: Memo[], stored: Memo[], busy: (memo: Memo) => boolean): { memos: Memo[]; changed: boolean } {
    const own = new Map(mine.map(memo => [memo.id, memo]));
    let changed = false;
    const memos = stored.map(memo => {
        const old = own.get(memo.id);
        own.delete(memo.id);
        if (!old) { changed = true; return memo; }
        if (!busy(old) && (memo.updatedAt > old.updatedAt || (memo.updatedAt === old.updatedAt && differs(memo, old)))) {
            Object.assign(old, { archived: undefined, session: undefined }, memo);
            changed = true;
        }
        return old;
    });
    own.forEach(memo => {
        if (busy(memo) || !memo.text.trim()) memos.push(memo);
        else changed = true; // ほかで消された
    });
    return { memos, changed };
}

export async function deleteMemo(id: string): Promise<void> {
    await updateStorage<Store>(AREA, KEY, EMPTY, store => {
        const notes = { ...store.notes };
        delete notes[id];
        return { ...store, notes };
    });
    const old = readOld();
    if (old.some(note => note?.id === id)) localStorage.setItem(OLD_KEY, JSON.stringify(old.filter(note => note?.id !== id)));
}

export const newMemo = (courseId: string, courseName: string, text = "", notice?: Memo["notice"]): Memo => {
    const now = Date.now(), id = `note_${now}_${Math.random().toString(36).slice(2, 11)}`;
    fresh.add(id);
    return { id, courseId, courseName, text, createdAt: now, updatedAt: now, ...(notice && { notice }) };
};

/** 講義ごとにまとめた Markdown */
export function toMarkdown(memos: Memo[]): string {
    const courses = new Map<string, Memo[]>();
    memos.forEach(memo => {
        const name = memo.courseName || "講義なし";
        courses.set(name, [...(courses.get(name) ?? []), memo]);
    });
    const day = (time: number) => { const d = new Date(time); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
    return Array.from(courses.entries()).map(([name, list]) => [`# ${name}`, ...list.map(memo => {
        const title = titleOf(memo);
        const rest = memo.text.replace(/^\s+/, "").slice(title.length).trim();
        return [`## ${title}`, `更新: ${day(memo.updatedAt)}`, rest].filter(Boolean).join("\n\n");
    })].join("\n\n")).join("\n\n") + "\n";
}
