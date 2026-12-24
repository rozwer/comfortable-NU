/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 新しい課題ステータスタイプのマッピング追加とコース色情報管理機能を追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
// filepath: /home/rozwer/sakai/comfortable-sakai/src/components/favoritesBar.ts
import { DueCategory, getDaysUntil } from "../utils";
import { Settings } from "../features/setting/types";
import { EntityProtocol, EntryProtocol } from "../features/entity/type";
import { MaxTimestamp } from "../constant";
import { getNewFileFlags, NewFileFlags } from "../features/newFileDetection";

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : コース色情報を他のモジュールと共有するためのグローバル変数を追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 新しい課題ステータスタイプ（submitted, notPublished, dismissed）に対応するマッピングを追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
const dueCategoryClassMap: { [key in DueCategory]: string } = {
    due24h: "cs-tab-danger",
    due5d: "cs-tab-warning",
    due14d: "cs-tab-success",
    dueOver14d: "cs-tab-other",
    duePassed: "cs-tab-default",
    notPublished: "cs-tab-default",
    submitted: "cs-tab-default",
    dismissed: "cs-tab-default",
};

type CourseMap = Map<string, { entries: EntryProtocol[]; isRead: boolean }>;
export type DueMap = Map<string, { due: DueCategory; isRead: boolean }>;

const createCourseMap = (entities: EntityProtocol[]): CourseMap => {
    const courseMap = new Map<string, { entries: EntryProtocol[]; isRead: boolean }>();
    for (const entity of entities) {
        let entries = courseMap.get(entity.course.id);
        if (entries === undefined) {
            entries = { entries: [], isRead: true };
            courseMap.set(entity.course.id, entries);
        }
        entries.entries.push(...entity.entries);
        entries.isRead = entries.isRead && (entity.isRead || entity.entries.length === 0);
    }
    return courseMap;
};

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 課題の提出状態、公開日情報、チェックタイムスタンプを考慮したカテゴリマッピングに変更
 * Category   : ロジック拡張
 * -----------------------------------------------------------------
 */
/** 講義 ID ごとに、いちばん近い締切の区分を決める。時間割の色にも使う。 */
export const dueByCourse = (settings: Settings, entities: EntityProtocol[]): DueMap => createDueMap(settings, createCourseMap(entities));

const createDueMap = (settings: Settings, courseMap: CourseMap): DueMap => {
    const dueMap = new Map<string, { due: DueCategory; isRead: boolean }>();
    const now = Date.now() / 1000;
    for (const [courseID, entries] of courseMap.entries()) {
        if (entries.entries.length === 0) continue;

        // すべてのエントリーに対してカテゴリを計算して優先度の高いものを選択する
        let highestPriorityCategory: DueCategory = "duePassed"; // デフォルト値（優先度最低）
        const categoryPriority: { [key in DueCategory]: number } = {
            due24h: 5, // 最高優先度
            due5d: 4,
            due14d: 3,
            dueOver14d: 2,
            duePassed: 1,
            notPublished: 0,
            submitted: 0,
            dismissed: 0,
        };

        let isRead = true;

        for (const entry of entries.entries) {
            const entryDueTime = entry.getTimestamp(now, settings.miniSakaiOption.showLateAcceptedEntry);
            if (entryDueTime === MaxTimestamp) continue;
            const entryCategory = getDaysUntil(now, entryDueTime, entry);
            if (entryCategory === "submitted" || entryCategory === "dismissed" ||
                entryCategory === "duePassed" || entryCategory === "notPublished") continue;

            // 既存のカテゴリより優先度が高ければ更新
            if (categoryPriority[entryCategory] > categoryPriority[highestPriorityCategory]) {
                highestPriorityCategory = entryCategory;
            }

            // 既読状態を確認
            isRead = isRead && (entries.isRead || entries.entries.length === 0);
        }

        // 何かしらのエントリが見つかった場合のみ追加
        if (highestPriorityCategory !== "duePassed" || entries.entries.length > 0) {
            dueMap.set(courseID, { due: highestPriorityCategory, isRead: isRead });
        }
    }
    return dueMap;
};

/** 新しい資料がある講義のタブに印を付け、無い講義からは外す。 */
export async function showNewFileBadges(hostname: string): Promise<void> {
    // 読めない時は印なしで続ける
    const flags: NewFileFlags = await getNewFileFlags(hostname).catch(() => ({}));
    document.querySelectorAll<HTMLElement>(".Mrphs-sitesNav__menuitem").forEach(tab => {
        const href = tab.querySelector<HTMLAnchorElement>("a.link-container")?.href;
        const courseId = href?.match(/\/portal\/site-?[a-z]*\/([^/]+)/)?.[1];
        tab.classList.toggle("cs-new-file-badge", !!courseId && !!flags[courseId]);
    });
}

/**
 * Add notification badge for new Assignment/Quiz and new File
 */
export async function createFavoritesBar(settings: Settings, entities: EntityProtocol[]): Promise<void> {
    const defaultTab = document.querySelectorAll(".Mrphs-sitesNav__menuitem");
    const defaultTabCount = Object.keys(defaultTab).length;

    const courseMap = createCourseMap(entities);
    const dueMap = createDueMap(settings, courseMap);

    await showNewFileBadges(settings.appInfo.hostname);

    for (let j = 0; j < defaultTabCount; j++) {
        const aTag = defaultTab[j].getElementsByClassName("link-container")[0] as HTMLAnchorElement | undefined;
        const href = aTag?.href;
        const hrefContent = href?.match("(https?://[^/]+)/portal/site-?[a-z]*/([^/]+)");
        if (hrefContent === undefined || hrefContent === null) {
            continue;
        }
        const courseID = hrefContent[2];
        if (courseID === undefined) continue;
        const courseInfo = dueMap.get(courseID);
        if (courseInfo === undefined) continue;

        const tabClass = dueCategoryClassMap[courseInfo.due];
        const aTagCount = defaultTab[j].getElementsByTagName("a").length;

        // Apply color to course button
        for (let i = 0; i < aTagCount; i++) {
            defaultTab[j].getElementsByTagName("a")[i].classList.add(tabClass);
        }
        defaultTab[j].classList.add(tabClass);
        // Put notification badge (未読課題/クイズ、または新着ファイルがあれば表示)
        if (!courseInfo.isRead) {
            defaultTab[j].classList.add("cs-notification-badge");
        }
    }
}

export const resetFavoritesBar = (): void => {
    /**
     * -----------------------------------------------------------------
     * Modified by: roz
     * Date       : 2025-05-28
     * Changes    : cs-tab-defaultクラスをリセット対象に追加
     * Category   : バグ修正
     * -----------------------------------------------------------------
     */
    const classList = [
        "cs-notification-badge",
        "cs-new-file-badge",
        "cs-tab-danger",
        "cs-tab-warning",
        "cs-tab-success",
        "cs-tab-other",
        "cs-tab-default",
    ];
    for (const c of classList) {
        const q = document.querySelectorAll(`.${c}`);
        // @ts-ignore
        for (const _ of q) {
            _.classList.remove(`${c}`);
        }
    }
};
