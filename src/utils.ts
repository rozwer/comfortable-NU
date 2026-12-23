/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 課題ステータス分類ロジックの拡張とチェックタイムスタンプ対応を追加
 * Category   : ロジック拡張
 * -----------------------------------------------------------------
 */
// filepath: /home/rozwer/sakai/comfortable-sakai/src/utils.ts
import { FetchTime, Settings } from "./features/setting/types";
import { Course } from "./features/course/types";
import { Assignment } from "./features/entity/assignment/types";
import { getAssignments } from "./features/entity/assignment/getAssignment";
import { getQuizzes } from "./features/entity/quiz/getQuiz";
import { getMemos } from "./features/entity/memo/getMemo";
import { fromStorage } from "./features/storage";
import { AssignmentFetchTimeStorage, AssignmentsStorage, MaxTimestamp, QuizFetchTimeStorage, QuizzesStorage } from "./constant";
import { markAssignmentsRead } from "./features/entity/assignment/saveAssignment";
import { EntryProtocol } from "./features/entity/type";
import {i18nMessage} from "./features/chrome";
import { dismissalText, dismissalTime } from "./features/merge/dismissal";

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 新しい課題ステータスタイプ（notPublished、submitted、dismissed）を追加
 * Category   : タイプ定義
 * -----------------------------------------------------------------
 */
export type DueCategory = "due24h" | "due5d" | "due14d" | "dueOver14d" | "duePassed" | "notPublished" | "submitted" | "dismissed";

/**
 * Fetch entities for miniSakai.
 * @param settings - Settings for miniSakai.
 * @param courses - List of Course sites.
 * @param cacheOnly - A flag to force use cache.
 */
export async function getEntities(settings: Settings, courses: Array<Course>, cacheOnly = false, force = false) {
    const hostname = settings.appInfo.hostname;
    const currentTime = Date.now() / 1000;
    const fetchTime = await getFetchTime(hostname);
    // 講義が増えた時は、期限内でも取りに行く。
    const covered = async (key: string) => {
        const ids = await fromStorage<Set<string>>(hostname, key, stored => new Set((stored ?? []).map(({ course }: any) => course.id)));
        return courses.every(({ id }) => ids.has(id));
    };
    const useAssignments = cacheOnly || !force && shouldUseCache(fetchTime.assignment, currentTime, settings.cacheInterval.assignment) && await covered(AssignmentsStorage);
    const useQuizzes = cacheOnly || !force && shouldUseCache(fetchTime.quiz, currentTime, settings.cacheInterval.quiz) && await covered(QuizzesStorage);
    const [assignment, quiz, memo] = await Promise.all([
        getAssignments(hostname, courses, useAssignments, true, force ? 0 : settings.cacheInterval.assignment * 1000),
        getQuizzes(hostname, courses, useQuizzes, true),
        getMemos(hostname)
    ]);
    return { assignment, quiz, memo };
}

const decodeTimestamp = (data: unknown): number | null | undefined =>
    typeof data === "number" || data === null ? data : undefined;

/**
 * Decides whether to use cache or not according to last fetched time.
 * @param fetchTime - Last fetched timestamp
 * @param currentTime - Current timestamp
 * @param cacheInterval - User-configured cache time-interval
 * @returns {boolean}
 */
export const shouldUseCache = (fetchTime: number | null | undefined, currentTime: number, cacheInterval: number): boolean => {
    if (fetchTime == null) return false;
    return currentTime - fetchTime <= cacheInterval;
};

/**
 * Get last fetched time from Storage.
 * @param hostname - A PRIMARY key for storage. Usually a hostname of Sakai LMS.
 * @returns {Promise<FetchTime>>}
 */
export async function getFetchTime(hostname: string): Promise<FetchTime> {
    const assignmentTime = await fromStorage(hostname, AssignmentFetchTimeStorage, decodeTimestamp);
    const quizTime = await fromStorage(hostname, QuizFetchTimeStorage, decodeTimestamp);
    return {
        assignment: assignmentTime,
        quiz: quizTime
    };
}

export { dismissalText, dismissalTime };

type EntryStatus = { openTimeString?: string; submitted?: boolean; hasFinished?: boolean; checkTimestamp?: string | number };

function getDaysUntil(dt1: number, dt2: number, entryInfo?: EntryStatus): DueCategory {
    if (entryInfo?.submitted === true || entryInfo?.hasFinished === true) return "submitted";
    if (dismissalTime(entryInfo?.checkTimestamp) > dt1 * 1000) return "dismissed";

    // 公開日より前ならnotPublishedカテゴリを割り当て
    if (entryInfo && entryInfo.openTimeString) {
        // iOS対応: 日付文字列を堅牢にパース
        const openTime = parseDateStringSafely(entryInfo.openTimeString);
        if (openTime !== null && dt1 < openTime / 1000) {
            return "notPublished";
        }
    }
    
    // その他の場合は従来通りの期限ベースでカテゴリ判定
    let diff = dt2 - dt1;
    diff /= 3600 * 24;
    let category: DueCategory;
    if (diff > 0 && diff <= 1) {
        category = "due24h";
    } else if (diff > 1 && diff <= 5) {
        category = "due5d";
    } else if (diff > 5 && diff <= 14) {
        category = "due14d";
    } else if (diff > 14) {
        category = "dueOver14d";
    } else {
        category = "duePassed";
    }
    return category;
}

/**
 * iOS対応: 日付文字列を安全にパース
 * iOSのSafariは日付文字列の形式に厳格なため、複数の形式を試行
 * @param {string} dateString - パース対象の日付文字列
 * @returns {number | null} - パース成功時はタイムスタンプ（ミリ秒）、失敗時はnull
 */
function parseDateStringSafely(dateString: string): number | null {
    try {
        // まず、ISO 8601形式を試行
        let date = new Date(dateString);
        if (!isNaN(date.getTime())) {
            return date.getTime();
        }

        // スラッシュをハイフンに置換して再試行（iOS対応）
        const normalized = dateString.replace(/\//g, '-');
        date = new Date(normalized);
        if (!isNaN(date.getTime())) {
            return date.getTime();
        }

        // yyyy/mm/dd hh:mm:ss形式のパース
        const match = dateString.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
        if (match) {
            const year = parseInt(match[1], 10);
            const month = parseInt(match[2], 10) - 1; // 0-indexed
            const day = parseInt(match[3], 10);
            const hours = match[4] ? parseInt(match[4], 10) : 0;
            const minutes = match[5] ? parseInt(match[5], 10) : 0;
            const seconds = match[6] ? parseInt(match[6], 10) : 0;

            date = new Date(year, month, day, hours, minutes, seconds);
            if (!isNaN(date.getTime())) {
                return date.getTime();
            }
        }

        console.warn('Failed to parse date string:', dateString);
        return null;
    } catch (e) {
        console.error('Error parsing date string:', dateString, e);
        return null;
    }
}

/**
 * Format Date object to consistent string format
 * モバイルでの表示不具合を修正: 環境に依存しない明示的なフォーマットを使用
 * @param {Date} date - Date object to format
 * @returns {string} - Formatted date string (YYYY/M/D HH:MM:SS)
 */
export function formatDateToString(date: Date): string {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hours = date.getHours();
    const minutes = ("00" + date.getMinutes()).slice(-2);
    const seconds = ("00" + date.getSeconds()).slice(-2);
    return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Format timestamp for miniSakai.
 * @param {number | undefined} timestamp - Target timestamp
 * @returns {string}
 */
function formatTimestamp(timestamp: number | null | undefined): string {
    if (timestamp == null) return "---";
    const date = new Date(timestamp * 1000);
    return formatDateToString(date);
}

/**
 * Get the closest timestamp of given Entries.
 * @param settings - Settings for miniSakai.
 * @param entries - Entries of each Entity.
 */
export const getClosestTime = (settings: Settings, entries: Array<EntryProtocol>): number => {
    const option = settings.miniSakaiOption;
    const appInfo = settings.appInfo;
    return entries
        .filter((e) => {
            if (!option.showCompletedEntry && dismissalTime(e.checkTimestamp) > appInfo.currentTime * 1000) return false;
            return settings.appInfo.currentTime <= e.getTimestamp(appInfo.currentTime, option.showLateAcceptedEntry);
        })
        .reduce(
            (prev, e) => Math.min(e.getTimestamp(appInfo.currentTime, option.showLateAcceptedEntry), prev),
            MaxTimestamp
        );
};

/**
 * Get script tag.
 * @returns {Array<HTMLScriptElement>}
 */
export const getScripts = (): Array<HTMLScriptElement> => {
    return Array.from(document.getElementsByTagName("script"));
};

/**
 * Check if user is logged-in to Sakai LMS.
 */
function isLoggedIn(): boolean {
    const scripts = getScripts();
    for (const script of scripts) {
        try {
            // JSON.parseベースで安全に判定
            const match = script.text.match(/var\s+portal\s*=\s*(\{[\s\S]*?\});/);
            if (match) {
                const portalData = JSON.parse(match[1]);
                if (portalData.loggedIn === true) return true;
            }
        } catch {
            // JSON.parse失敗時はフォールバック
        }
        // フォールバック: より柔軟な正規表現
        if (script.text.match(/"loggedIn"\s*:\s*true/)) return true;
    }
    return false;
}

/**
 * Get Course site ID of current page.
 * @param currentHref - Current href.
 * @returns {string | undefined}
 */
export const getCourseSiteID = (currentHref: string): string | undefined => {
    let courseID: string | undefined;
    const reg = new RegExp("(https?://[^/]+)/portal/site/([^/]+)");
    if (currentHref.match(reg)) {
        courseID = currentHref.match(reg)?.[2];
    }
    return courseID;
};

/**
 * Update a read flag of visited Course site.
 * Only Assignments have read flags as of now.
 * @param currentHref - Current href.
 * @param assignments - List of Assignments
 * @param hostname -  A key for storage. Usually a hostname of Sakai LMS.
 */
export const updateIsReadFlag = (currentHref: string, assignments: Array<Assignment>, hostname: string) => {
    const courseID = getCourseSiteID(currentHref);
    if (courseID === undefined) return;
    const own = assignments.find(assignment => assignment.course.id === courseID);
    if (!own || own.isRead || !own.entries.length) return;
    own.isRead = true;
    markAssignmentsRead(hostname, own).catch(error => console.warn("既読を保存できませんでした", error));
};

/**
 * Changes miniSakai loading state to ready state.
 */
function miniSakaiReady(): void {
    const loadingIcon = document.getElementsByClassName("cs-loading")[0];
    if (!loadingIcon) return;
    const hamburgerIcon = document.createElement("img");
    hamburgerIcon.src = chrome.runtime.getURL("img/miniSakaiBtn.png");
    hamburgerIcon.className = "cs-minisakai-btn";
    loadingIcon.className = "cs-minisakai-btn-div";
    loadingIcon.append(hamburgerIcon);
}

/**
 * Get remaining time-string for miniSakai.
 * @param dueInSeconds
 * @returns {string} - i18n formatted string
 */
export function getRemainTimeString(dueInSeconds: number): string {
    if (dueInSeconds === MaxTimestamp) return chrome.i18n.getMessage("due_not_set");
    const seconds = Math.max(0, dueInSeconds - Date.now() / 1000);
    const day = Math.floor(seconds / (3600 * 24));
    const hours = Math.floor((seconds - day * 3600 * 24) / 3600);
    const minutes = Math.floor((seconds - (day * 3600 * 24 + hours * 3600)) / 60);
    const [unit, ...args] = day ? ["remain_days", day, hours] : hours ? ["remain_hours", hours, minutes] : ["remain_minutes", minutes];
    return i18nMessage(String(unit), args.map(String));
}

/**
 * Create date string for miniSakai.
 * @param seconds - Target timestamp.
 * @returns {string}
 */
export function createDateString(seconds: number | null | undefined): string {
    if (seconds === MaxTimestamp || seconds === undefined || seconds === null) return "----/--/--";
    const date = new Date(seconds * 1000);
    const year = date.getFullYear() === new Date().getFullYear() ? "" : `${date.getFullYear()}/`;
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${year}${date.getMonth() + 1}/${date.getDate()}(${"日月火水木金土"[date.getDay()]}) ${date.getHours()}:${minutes}`;
}

export { getDaysUntil, formatTimestamp, isLoggedIn, miniSakaiReady };
