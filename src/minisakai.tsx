/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 時間割ボタンとカレンダー同期ボタンをヘッダーに追加
 * Category   : UI機能拡張
 * -----------------------------------------------------------------
 */
// filepath: /home/rozwer/sakai/comfortable-sakai/src/minisakai.tsx
import React from "react";
import { createRoot } from "react-dom/client";
import { MiniSakaiRoot } from "./components/main";
import { Settings } from "./features/setting/types";


/**
 * Toggle state for miniSakai
 */
let toggle = false;

/**
 * Change visibility of miniSakai.
 */
export const toggleMiniSakai = (): void => {
    if (toggle) {
        // Hide miniSakai
        miniSakai.classList.remove("cs-show");
        miniSakai.classList.add("cs-hide");
        document.getElementById("cs-cover")?.remove();
    } else {
        // Display miniSakai
        miniSakai.classList.remove("cs-hide");
        miniSakai.classList.add("cs-show");
        document.dispatchEvent(new Event("cs-mini-open"));
        const cover = document.createElement("div");
        cover.id = "cs-cover";
        document.getElementsByTagName("body")[0].appendChild(cover);
        cover.onclick = toggleMiniSakai;
    }
    toggle = !toggle;
};

document.addEventListener("keydown", event => {
    // 上に開いている日付の画面などは、そちらを先に閉じる。
    if (event.key === "Escape" && toggle && !event.defaultPrevented && !document.querySelector(".cs-datepicker-overlay, .cs-tact-overlay, .cs-sync-modal")) toggleMiniSakai();
});

export const miniSakai = document.createElement("div");
miniSakai.id = "miniSakai";
miniSakai.classList.add("cs-minisakai", "cs-tab");

export const hamburger = document.createElement("button");
hamburger.className = "cs-loading";
hamburger.addEventListener("click", toggleMiniSakai);

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : 時間割表示ボタンを追加（TACTポータル用）
 * Category   : UI機能拡張
 * -----------------------------------------------------------------
 */
// 時間割ボタンの作成
export const scheduleButton = document.createElement("button");
scheduleButton.className = "cs-header-btn cs-schedule-btn";
scheduleButton.innerHTML = `<img src="${chrome.runtime.getURL("img/scheduleBtn.svg")}" alt="schedule">`;
scheduleButton.addEventListener("click", () => {
    // 時間割タブを表示
    import("./features/tact/timetable").then(({ showTimetableModal }) => {
        showTimetableModal();
    });
});

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : カレンダー同期ボタンを追加（Googleカレンダー連携用）
 * Category   : UI機能拡張
 * -----------------------------------------------------------------
 */
// お気に入りボタンの作成
export const favoriteButton = document.createElement("button");
favoriteButton.className = "cs-header-btn cs-favorite-btn";
favoriteButton.innerHTML = `<img src="${chrome.runtime.getURL("img/favoriteBtn.svg")}" alt="sync">`;
favoriteButton.addEventListener("click", () => {
    // Googleカレンダー同期モーダルを表示
    import("./calendarSync").then(({ showSyncModal }) => {
        showSyncModal();
    });
});

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2026-03-15
 * Changes    : 提出率トラッカーボタンを追加
 * Category   : UI機能拡張
 * -----------------------------------------------------------------
 */
// 提出率トラッカーボタンの作成
export const submissionTrackerButton = document.createElement("button");
submissionTrackerButton.className = "cs-header-btn cs-submission-tracker-btn";
submissionTrackerButton.title = "提出率";
submissionTrackerButton.innerHTML = `<img src="${chrome.runtime.getURL("img/trackerBtn.svg")}" alt="tracker">`;
submissionTrackerButton.addEventListener("click", () => {
    import("./features/submissionTracker").then(({ showSubmissionTrackerModal }) => {
        showSubmissionTrackerModal();
    });
});


/**
 * Add a button to open miniSakai.
 */
export function addMiniSakaiBtn(): void {
    const topbar = document.getElementById("mastLogin")
        || document.querySelector(".Mrphs-headerLogo")
        || document.querySelector("nav.Mrphs-topHeader");
    if (!topbar) return;
    try {
        /**
         * -----------------------------------------------------------------
         * Modified by: roz
         * Date       : 2025-05-28
         * Changes    : 新しいボタン（カレンダー同期・時間割）をヘッダーに追加
         * Category   : UI機能拡張
         * -----------------------------------------------------------------
         */
        // 二重挿入防止: すでにDOMに存在する場合はスキップ
        if (!topbar.contains(favoriteButton)) topbar.appendChild(favoriteButton);
        if (!topbar.contains(scheduleButton)) topbar.appendChild(scheduleButton);
        if (!topbar.contains(submissionTrackerButton)) topbar.appendChild(submissionTrackerButton);
        if (!topbar.contains(hamburger)) topbar.appendChild(hamburger);
    } catch (e) {
        console.log("could not launch miniSakai.");
    }
}

/**
 * Insert miniSakai into Sakai LMS.
 * @param hostname - A PRIMARY key for storage. Usually a hostname of Sakai LMS.
 */
export function createMiniSakai(hostname: string) {
    const parent = document.getElementsByClassName("Mrphs-mainHeader")[0];
    const ref = document.getElementsByClassName("Mrphs-sites-nav")[0];
    (parent || document.body).insertBefore(miniSakai, ref?.parentElement === parent ? ref : null);
    const root = createRoot(miniSakai);
    root.render(<MiniSakaiRoot subset={false} hostname={hostname} />);
}

/** TACT に入っている公式のダークテーマを、このブラウザの中だけで切り替える。TACT 側で選ばれているダークには触らない。 */
function darkenTact(on: boolean): void {
    const root = document.documentElement;
    if (on && !root.classList.contains("sakaiUserTheme-dark")) {
        root.classList.add("sakaiUserTheme-dark");
        root.dataset.cnuTactDark = "";
    } else if (!on && "cnuTactDark" in root.dataset) {
        root.classList.remove("sakaiUserTheme-dark");
        delete root.dataset.cnuTactDark;
    }
    try {
        // 次のページを開いた瞬間から効かせる（public/js/theme.js が読む）
        if ("cnuTactDark" in root.dataset) localStorage.setItem("cnu-tact-dark", "1");
        else localStorage.removeItem("cnu-tact-dark");
    } catch { /* 保存できなくても、本体の読み込み後に効く */ }
}

/**
 * Sets color theme to CSS custom property.
 * @param settings - Settings for miniSakai.
 * @param isSubSakai - SubSakai or not.
 */
export const applyColorSettings = (settings: Settings, isSubSakai: boolean): void => {
    let bodyStyles: HTMLElement;
    if (!isSubSakai) {
        bodyStyles = document.querySelector<HTMLElement>(".Mrphs-mainHeader") || miniSakai;
    } else {
        bodyStyles = document.querySelector("#subSakai") as HTMLElement;
    }
    if (!bodyStyles) return;
    const panel = isSubSakai ? bodyStyles : miniSakai;
    const theme = settings.appInfo.useDarkTheme ? "dark" : "light";
    panel.dataset.csTheme = theme;
    // エクスプローラーや時間割など、TACT に重ねて開く画面も同じ配色にする（対象は comfortable-nu.css）。
    document.documentElement.dataset.cnuTheme = theme;
    if (!isSubSakai) darkenTact(settings.appInfo.useDarkTheme && settings.appInfo.darkTact);
    for (const colorName of Object.getOwnPropertyNames(settings.color)) {
        // @ts-ignore
        const color = settings.color[colorName];
        bodyStyles.style.setProperty(`--${colorName}`, color);
    }
};
