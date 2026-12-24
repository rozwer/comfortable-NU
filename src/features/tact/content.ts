/** 講義の資料一覧。エクスプローラーと新着の確認で同じ取り置きを使う。 */
import { cached } from "../cache";
import { fetchDirect } from "../api/fetch";
import type { TactContentItem } from "./tact-api";

export const courseContent = (courseId: string, maxAge: number, onStale?: (items: TactContentItem[]) => void) =>
    cached<TactContentItem[]>(`content:${courseId}`, maxAge, async () => {
        const items = (await fetchDirect(`/direct/content/site/${courseId}.json`)).content_collection;
        if (!Array.isArray(items)) throw new Error("授業資料の一覧を取得できませんでした");
        return items.map(({ title, type, container, url, webLinkUrl, size, modifiedDate, numChildren }) =>
            ({ title, type, container, url, webLinkUrl, size, modifiedDate, numChildren }));
    }, onStale);
