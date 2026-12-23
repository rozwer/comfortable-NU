import { NUSS_PORT, serveNuss } from "./features/shared/nuss";
import { OWNER, setStorageDirect } from "./features/storage";
import { fetchPage, SYLLABUS_ORIGIN } from "./features/syllabus/syllabus";
import { canSync, forget, nativeAuth, usesWeb, WEB, webSession } from "./features/calendar/auth";
import { getAccount, LoginRequired } from "./features/calendar/google";
import type { Collected, SyncResult } from "../types/calendar-sync";
import { inOrder, syncCalendar } from "./features/calendar/sync";
import { createLogger } from "./utils/logger";
import { NEW_FILE_CHECK_ALARM_NAME, DEFAULT_NEW_FILE_CHECK_INTERVAL } from "./constant";
const logger = createLogger("background");

// カレンダー同期用のアラーム名
const CALENDAR_SYNC_ALARM_NAME = "calendarSyncAlarm";

// 初期化処理
function init() {
    logger.debug("Service Worker初期化");
    // アラームの設定
    setupCalendarSyncAlarm().catch((error) => logger.error("同期のタイマーを用意できませんでした", error));
    setupNewFileCheckAlarm();
}

// 新着ファイルチェック用のアラームをセットアップ
async function setupNewFileCheckAlarm(): Promise<void> {
    return new Promise<void>((resolve) => {
        chrome.storage.local.get(["newFileCheckInterval"], (result) => {
            if (chrome.runtime.lastError) {
                logger.error("Failed to read newFileCheckInterval:", chrome.runtime.lastError.message);
                resolve();
                return;
            }
            const interval: number =
                typeof result.newFileCheckInterval === "number"
                    ? result.newFileCheckInterval
                    : DEFAULT_NEW_FILE_CHECK_INTERVAL;

            chrome.alarms.get(NEW_FILE_CHECK_ALARM_NAME, (alarm) => {
                // background は起きるたびにここを通る。作り直すと残り時間が戻り、いつまでも鳴らない。
                if (alarm?.periodInMinutes === interval) return resolve();
                chrome.alarms.create(NEW_FILE_CHECK_ALARM_NAME, { periodInMinutes: interval });
                logger.debug(`新着ファイルチェックアラームをセット: ${interval}分間隔`);
                resolve();
            });
        });
    });
}

/**
 * 新着ファイルチェックを実行する。
 * TACTタブが開いていればそのタブに checkNewFiles メッセージを送信する。
 */
async function performNewFileCheck(): Promise<void> {
    await askTab("checkNewFiles");
}

const SYLLABUS = { origins: [`${SYLLABUS_ORIGIN}/*`] };

interface SyncSettings { interval: number; enabled: boolean; loggedIn: boolean; last: number }
async function syncSettings(): Promise<SyncSettings> {
    const stored = await chrome.storage.local.get(["calendarSyncInterval", "autoSyncEnabled", "userAuthenticatedExplicitly", "lastSyncTime"]);
    return { interval: stored.calendarSyncInterval || 240, enabled: stored.autoSyncEnabled !== false, loggedIn: canSync() && !!stored.userAuthenticatedExplicitly, last: stored.lastSyncTime || 0 };
}

// カレンダー同期用のアラームをセットアップ
async function setupCalendarSyncAlarm(): Promise<void> {
    const { interval, enabled, loggedIn } = await syncSettings();
    const alarm = await chrome.alarms.get(CALENDAR_SYNC_ALARM_NAME);
    if (!enabled || !loggedIn) {
        if (alarm) await chrome.alarms.clear(CALENDAR_SYNC_ALARM_NAME);
    } else if (alarm?.periodInMinutes !== interval) {
        // 新着の確認と同じく、設定が同じなら残り時間を戻さない。
        chrome.alarms.create(CALENDAR_SYNC_ALARM_NAME, { periodInMinutes: interval });
    }
}

/** 開いている TACT のタブに頼む。タブが無ければ、次に TACT を開いた時に行う。 */
async function askTab(action: "autoSync" | "checkNewFiles"): Promise<void> {
    for (const { id } of await chrome.tabs.query({ url: "https://tact.ac.thers.ac.jp/*" })) {
        try {
            // 前の人の画面が残っているタブは断るので、次のタブに頼む。
            if ((await chrome.tabs.sendMessage(id!, { action }) as any)?.success) return;
        } catch (error) {
            logger.debug("このタブには頼めませんでした", error); // 休止中や、拡張の更新前から開いているタブ
        }
    }
}

const ACCOUNT = "calendarAccountId";
/** 前に試した時刻。失敗が続く間、ページを開くたびに全講義を取り直さないようにする */
const TRIED = "calendarTriedAt";
const RETRY = 30 * 60 * 1000;

async function sync(collected: Collected, restore: boolean, user?: string): Promise<SyncResult> {
    await sameUser(user);
    const { interval, enabled, loggedIn } = await syncSettings();
    if (!loggedIn) throw new LoginRequired(); // 待つ間にログアウトした
    let { [ACCOUNT]: account } = await chrome.storage.local.get(ACCOUNT);
    if (!account) await setStorageDirect({ [ACCOUNT]: account = (await getAccount()).id }); // 以前の版でログインしたまま
    await setStorageDirect({ [TRIED]: Date.now() });
    const result = await syncCalendar(collected, account, restore);
    // 手動やページを開いた時の同期とずれると、次のタイマーが早すぎて 1 回飛ぶ。終わった時刻から数え直す。
    if (enabled) chrome.alarms.create(CALENDAR_SYNC_ALARM_NAME, { delayInMinutes: interval + 1, periodInMinutes: interval });
    return result;
}

/** 頼んだ人が、まだ TACT の利用者か。順番や認証を待つ間に別の人へ替わっていれば断る。 */
async function sameUser(user?: string): Promise<void> {
    if (user && (await chrome.storage.local.get(OWNER))[OWNER] !== user) throw new Error("別の人がTACTにログインしました。ページを再読み込みしてください");
}

/** web: Chrome のログイン画面が出ない時に、Web 認証で開く */
async function login(user?: string, web = false) {
    await sameUser(user);
    // Google の画面は開いたまま放置されうる。順番待ちに入れると、ほかの処理まで止まる。
    web ||= await usesWeb();
    const account = web ? (await webSession(true)).account : await getAccount(true);
    return inOrder(async () => {
        await sameUser(user).catch(async error => {
            await forget(); // 次の人の同期先にしない
            throw error;
        });
        await setStorageDirect({ userAuthenticatedExplicitly: true, [ACCOUNT]: account.id, [WEB]: web });
        await setupCalendarSyncAlarm();
        return account;
    });
}

async function logout(user?: string): Promise<void> {
    await sameUser(user);
    await forget();
    await chrome.storage.local.remove(["userAuthenticatedExplicitly", "lastSyncTime", ACCOUNT, TRIED, WEB]);
    await setupCalendarSyncAlarm();
}

// Google Calendar sync background script
chrome.runtime.onConnect.addListener((port) => {
    if (port.name === NUSS_PORT) serveNuss(port);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    (async () => {
        try {
            switch (request.action) {
                case "syllabusAllowed":
                    sendResponse({ success: true, allowed: await new Promise<boolean>(resolve => chrome.permissions.contains(SYLLABUS, resolve)) });
                    break;
                case "syllabusAllow": // ボタンを押した操作が、メッセージと一緒にここまで伝わる
                    sendResponse({ success: true, allowed: await new Promise<boolean>(resolve => chrome.permissions.request(SYLLABUS, resolve)) });
                    break;
                case "syllabusPage":
                    sendResponse({ success: true, html: await fetchPage(request.path) });
                    break;
                case "calendarLogin":
                    sendResponse({ success: true, account: await login(request.user, !!request.web) });
                    break;
                case "calendarAccount":
                    sendResponse({ success: true, unavailable: canSync() ? undefined : "setup", native: nativeAuth(), account: await inOrder(async () => (await syncSettings()).loggedIn ? getAccount() : undefined) });
                    break;
                case "calendarLogout":
                    await inOrder(() => logout(request.user));
                    sendResponse({ success: true });
                    break;
                case "calendarSync":
                    sendResponse({ success: true, result: await inOrder(() => sync(request.collected, !!request.restore, request.user)) });
                    break;
                case "checkAutoSync": {
                    const { interval, enabled, loggedIn, last } = await syncSettings();
                    const { [TRIED]: tried = 0 } = await chrome.storage.local.get(TRIED);
                    sendResponse({ success: true, shouldSync: enabled && loggedIn && last + interval * 60 * 1000 <= Date.now() && tried + RETRY <= Date.now() });
                    break;
                }
                case "updateSyncInterval":
                    await setupCalendarSyncAlarm();
                    sendResponse({ success: true });
                    break;
                case "updateNewFileCheckInterval": {
                    // 新着ファイルチェック間隔が変更されたらアラームも更新
                    await setupNewFileCheckAlarm();
                    sendResponse({ success: true });
                    break;
                }
                default:
                    sendResponse({ success: false, error: "Unknown action" });
            }
        } catch (error: any) {
            logger.error("Background script error:", error);
            sendResponse({ success: false, error: error?.message || String(error), login: error instanceof LoginRequired });
        }
    })();
    return true; // async response
});

// アラームイベントのリスナー
chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === CALENDAR_SYNC_ALARM_NAME) {
        logger.debug("カレンダー同期アラームが発火しました");
        await askTab("autoSync");
    } else if (alarm.name === NEW_FILE_CHECK_ALARM_NAME) {
        logger.debug("新着ファイルチェックアラームが発火しました");
        await performNewFileCheck();
    }
});

// serviceWorkerの起動時に初期化
init();
