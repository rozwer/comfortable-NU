import { currentUser, isAway, saveHostName, setStorageDirect } from "./features/storage";
import { createLogger } from "./utils/logger";
import { icon } from "./features/shared/icons";
import { createMiniSakai, addMiniSakaiBtn } from "./minisakai";
import { getScripts, isLoggedIn, miniSakaiReady } from "./utils";
import { readUserId, useAccount, watchUpdate } from "./features/account";
import { isTactPortal, initializeTactFeatures } from "./features/tact/index";
import { collectDeadlines, loadKinds, oneAtATime } from "./features/calendar/collect";
import { describeResult } from "./features/calendar/describe";
import { fetchCourse } from "./features/api/fetch";
import { checkNewFiles } from "./features/newFileDetection";
import { showNewFileBadges } from "./components/favoritesBar";
import { cleanCache } from "./features/cache";
import { countNew } from "./features/tact/announcements";
import { syncAnnouncementPage } from "./features/tact/announcement-page";
import { showToolCount } from "./features/tact/tool-count";
import { NUSS_PORT, serveNuss } from "./features/shared/nuss";

const logger = createLogger("content_script");

// NUSS のタブでは、background から頼まれた資料をこのページのログイン状態で取得する。
if (window.location.hostname === "nuss.nagoya-u.ac.jp") {
    chrome.runtime.onConnect.addListener((port) => {
        if (port.name === NUSS_PORT) serveNuss(port);
    });
}

/**
 * Creates miniSakai.
 */
async function main() {
    watchUpdate();
    const user = isTactPortal() ? readUserId(getScripts()) : undefined;
    try {
        if (user) await useAccount(user);
    } catch (error) {
        // 分けられないまま動かすと、前の人の内容が見えてしまう。
        logger.error("保存内容を利用者ごとに分けられませんでした", error);
        return;
    }
    if (isLoggedIn()) {
        addMiniSakaiBtn();
        const hostname = window.location.hostname;
        createMiniSakai(hostname);

        miniSakaiReady();
        await saveHostName(hostname);

        // 自動同期チェックを設定
        setupAutoSyncCheck();
    }

    // TACTポータル用の機能を追加
    if (isTactPortal()) {
        // DOMが完全にロードされてから実行
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", initTactFeatures);
        } else {
            initTactFeatures();
        }
    }
}

/**
 * TACTポータル用の機能を初期化
 */
function initTactFeatures() {
    logger.debug("TACT Portal detected - initializing custom tabs");
    // ツールナビゲーションが読み込まれるまで待つ（最大30秒）
    let attempts = 0;
    const maxAttempts = 60;
    const checkToolMenu = setInterval(() => {
        attempts++;
        const toolMenu = document.querySelector("#toolMenu ul");
        if (toolMenu) {
            clearInterval(checkToolMenu);
            initializeTactFeatures();
        } else if (attempts >= maxAttempts) {
            clearInterval(checkToolMenu);
            logger.error("TACT tool menu not found after maximum attempts");
        }
    }, 500);
}

// TACTポータルでメッセージリスナーを設定
function setupAutoSyncCheck() {
    // バックグラウンドからの同期リクエストのリスナーを追加
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (isAway()) {
            sendResponse({ success: false }); // 今の利用者のタブに回してもらう
        } else if (request.action === "autoSync") {
            sendResponse({ success: true });
            void autoSync();
        } else if (request.action === "checkNewFiles") {
            // バックグラウンドからの新着ファイルチェック要求
            logger.debug("バックグラウンドから新着ファイルチェックリクエストを受信しました");
            updateNewFiles()
                .then(() => {
                    sendResponse({ success: true });
                })
                .catch((error) => {
                    logger.error("新着ファイルチェックエラー:", error);
                    sendResponse({ success: false, error: String(error) });
                });
            return true; // 非同期レスポンスを示す
        }
        return false;
    });

    // 初期同期チェック
    syncAnnouncementPage();
    setTimeout(() => void autoSync(), 5000);
    // 課題の読み込みを先に済ませてから、新しい資料を調べる
    setTimeout(() => {
        cleanCache().catch((error) => logger.warn("取り置きを整理できませんでした", error));
        updateNewFiles().catch((error) => logger.warn("新着ファイルを確認できませんでした", error));
    }, 3000);
}

async function updateNewFiles() {
    if (isAway()) return;
    const hostname = window.location.hostname;
    await checkNewFiles(hostname, fetchCourse().map((course) => course.id));
    await showNewFileBadges(hostname);
    showToolCount(await countNew());
}

const ask = (message: object) => chrome.runtime.sendMessage(message) as unknown as Promise<any>;

/** 前の同期から決めた時間がたっていれば、カレンダーに入れる。変わったことがあった時だけ知らせる。 */
const autoSync = () => oneAtATime(async (): Promise<void> => {
    if (isAway()) return;
    try {
        const { shouldSync } = await ask({ action: "checkAutoSync" });
        if (!shouldSync) return;
        const { result, error, login } = await ask({ action: "calendarSync", user: currentUser(), collected: await collectDeadlines(await loadKinds()) });
        if (login) return await warnOnce(`カレンダーに同期できません。${error}`);
        await chrome.storage.local.remove(WARNED);
        if (!result) return logger.warn("カレンダーに同期できませんでした", error);
        const text = describeResult(result);
        if (result.added || result.changed || result.removed) showSyncNotification(text);
    } catch (error) {
        logger.warn("カレンダーに同期できませんでした", error);
    }
});

const WARNED = "calendarLoginWarned";
/** ログイン切れは、直るまでに 1 度だけ知らせる。 */
async function warnOnce(text: string): Promise<void> {
    if ((await chrome.storage.local.get(WARNED))[WARNED]) return;
    await setStorageDirect({ [WARNED]: true });
    showSyncNotification(text);
}

function showSyncNotification(text: string): void {
    document.querySelector(".cs-sync-toast")?.remove();
    const toast = document.createElement("div");
    toast.className = "cs-sync-toast";
    toast.setAttribute("role", "status");
    const close = document.createElement("button");
    close.type = "button";
    close.innerHTML = icon("close");
    close.setAttribute("aria-label", "閉じる");
    close.addEventListener("click", () => toast.remove());
    toast.append(text, close);
    document.body.append(toast);
    setTimeout(() => toast.remove(), 8000);
}

main();
