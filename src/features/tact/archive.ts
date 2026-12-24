/**
 * お知らせのアーカイブ。一覧から片付けたものの写しで、期限はなく、自動では消えない。
 * TACT から消えても読めるよう本文ごと残す。取り置き（cache）とは別の場所に置き、容量不足の掃除にも巻き込まない。
 */
import { fromStorage, updateStorage } from "../storage";

export const ARCHIVE_AREA = "cnu-archive";
const KEY = "posts";
export type Archive<T> = Record<string, T & { key: string }>;

export const loadArchive = <T>() => fromStorage<Archive<T>>(ARCHIVE_AREA, KEY, stored => stored ?? {});
export const addToArchive = <T>(posts: (T & { key: string })[]) => updateStorage<Archive<T>>(ARCHIVE_AREA, KEY, {}, archive => {
    const next = { ...archive };
    posts.forEach(post => { next[post.key] = post; });
    return next;
});
export const takeFromArchive = <T>(keys: string[]) => updateStorage<Archive<T>>(ARCHIVE_AREA, KEY, {}, archive => {
    const next = { ...archive };
    keys.forEach(key => { delete next[key]; });
    return next;
});
