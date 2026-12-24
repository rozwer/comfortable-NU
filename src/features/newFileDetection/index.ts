/**
 * 新着ファイル検知機能
 * 資料の更新日時を前回見た時点と比べ、新しいものがある講義に印を付ける。印の表示は favoritesBar.ts が行う。
 *
 *   chrome.storage.local[hostname]["fileCheckedTimestamps"]: { [courseId]: number }  ここまで確認した更新日時（ミリ秒）
 *   chrome.storage.local[hostname]["newFileFlags"]:          { [courseId]: boolean }
 */

import { fromStorage, updateStorage } from "../storage";
import { eachLimited } from "../cache";
import { courseContent } from "../tact/content";
import { parseContentTime } from "../tact/file-storage";
import type { TactContentItem } from "../tact/tact-api";
import { createLogger } from "../../utils/logger";

const logger = createLogger("newFileDetection");

/** ストレージキー */
export const FileCheckedTimestampsStorage = "fileCheckedTimestamps";
export const NewFileFlagsStorage = "newFileFlags";

/** コース別最終チェック時刻の型 */
export type FileCheckedTimestamps = { [courseId: string]: number };

/** コース別新着フラグの型 */
export type NewFileFlags = { [courseId: string]: boolean };

const HALF_HOUR = 30 * 60 * 1000;

/** 一番新しい資料の更新日時。フォルダは中身と関係なく変わるので見ない。 */
const latestTime = (items: TactContentItem[]) => items.reduce((latest, item) =>
    item.type === "collection" ? latest : Math.max(latest, parseContentTime(item.modifiedDate) ?? 0), 0);

/** 以前の版は秒で保存していた。 */
const toMillis = (time: number | undefined) => !time ? 0 : time < 1e11 ? time * 1000 : time;

/**
 * 複数コースのファイルをチェックし、新着フラグとチェック時刻をストレージに保存する。
 * 30 分以内に取った一覧があればそれを使う。
 */
export async function checkNewFiles(hostname: string, courseIds: string[]): Promise<void> {
    if (courseIds.length === 0) return;
    const latest: Record<string, number> = {};
    await eachLimited(courseIds, 6, async courseId => {
        try {
            const { data, failed } = await courseContent(courseId, HALF_HOUR);
            if (!failed) latest[courseId] = latestTime(data);
        } catch (error) {
            logger.warn(`${courseId} の新着を確認できませんでした`, error);
        }
    });

    const found: NewFileFlags = {};
    await updateStorage<FileCheckedTimestamps>(hostname, FileCheckedTimestampsStorage, {}, checked => {
        for (const courseId of Object.keys(latest)) {
            const last = toMillis(checked[courseId]);
            // 初めて見る講義は、今ある資料を確認済みとして扱う。
            if (last && latest[courseId] > last) found[courseId] = true;
            checked[courseId] = Math.max(latest[courseId], last || (latest[courseId] ? 0 : Date.now()));
        }
        return checked;
    });
    if (Object.keys(found).length) {
        await updateStorage<NewFileFlags>(hostname, NewFileFlagsStorage, {}, flags => ({ ...flags, ...found }));
    }
}

/** 資料を開いたので、今ある分を確認済みにして印を消す。 */
export async function markFilesSeen(hostname: string, courseId: string, items: TactContentItem[]): Promise<void> {
    await updateStorage<FileCheckedTimestamps>(hostname, FileCheckedTimestampsStorage, {}, checked =>
        ({ ...checked, [courseId]: Math.max(latestTime(items), toMillis(checked[courseId])) || Date.now() }));
    await updateStorage<NewFileFlags>(hostname, NewFileFlagsStorage, {}, flags => ({ ...flags, [courseId]: false }));
}

/**
 * 指定コースの新着フラグを読み込んで返す。
 * ストレージアクセス失敗時は空オブジェクトを返す。
 */
export async function getNewFileFlags(hostname: string): Promise<NewFileFlags> {
    return fromStorage<NewFileFlags>(hostname, NewFileFlagsStorage, (data) =>
        data && typeof data === "object" ? data : {}
    );
}
