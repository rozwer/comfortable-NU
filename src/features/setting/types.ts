import { CurrentTime, VERSION } from "../../constant";

type AppInfo = {
    version: string;
    hostname: string;
    currentTime: number;
    useDarkTheme: boolean;
    /** ダークテーマの時、TACT のページも暗くする */
    darkTact: boolean;
};

export type FetchTime = {
    assignment: number | null | undefined;
    quiz: number | null | undefined;
};

type CacheInterval = {
    assignment: number;
    quiz: number;
};

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-19
 * Changes    : 未公開課題を非表示にする設定オプションを追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
type DisplayOption = {
    showCompletedEntry: boolean;
    showLateAcceptedEntry: boolean;
    hideUnpublishedAssignments: boolean;
    overlayFullScreen: boolean;
    /** 複数の資料を ZIP にまとめて保存する。オフなら選んだフォルダへそのまま保存する */
    downloadAsZip: boolean;
};

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-01-27
 * Changes    : カレンダー自動同期のon/off設定オプションを追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
type CalendarSyncOption = {
    autoSyncEnabled: boolean;
};

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2026-03-15
 * Changes    : 新着ファイル検知の設定オプションを追加
 * Category   : 機能拡張
 * -----------------------------------------------------------------
 */
type NewFileDetectionOption = {
    /** 新着ファイルチェックの間隔（分）。デフォルト 30 分 */
    checkIntervalMinutes: number;
};

type CSColor = {
    topDanger: string;
    topWarning: string;
    topSuccess: string;
    topOther: string;
    miniDanger: string;
    miniWarning: string;
    miniSuccess: string;
    miniOther: string;
    timetableDanger: string;
    timetableWarning: string;
    timetableSuccess: string;
    timetableOther: string;
};

export class Settings {
    appInfo: AppInfo = {
        version: VERSION,
        hostname: window.location.hostname,
        currentTime: CurrentTime,
        useDarkTheme: false,
        darkTact: false,
    };
    fetchTime: FetchTime = {
        assignment: undefined,
        quiz: undefined,
    };
    cacheInterval: CacheInterval = {
        assignment: 120,
        quiz: 600,
    };
    miniSakaiOption: DisplayOption = {
        showCompletedEntry: true,
        showLateAcceptedEntry: false,
        hideUnpublishedAssignments: true,
        overlayFullScreen: false,
        downloadAsZip: false,
    };
    calendarSyncOption: CalendarSyncOption = {
        autoSyncEnabled: true,
    };
    newFileDetectionOption: NewFileDetectionOption = {
        checkIntervalMinutes: 30,
    };
    color: CSColor = {
        topDanger: "#f78989",
        topWarning: "#fdd783",
        topSuccess: "#8bd48d",
        topOther: "#adadad",
        miniDanger: "#e85555",
        miniWarning: "#d7aa57",
        miniSuccess: "#62b665",
        miniOther: "#777777",
        timetableDanger: "#e85555",
        timetableWarning: "#d7aa57",
        timetableSuccess: "#62b665",
        timetableOther: "#777777",
    };

    setFetchtime(fetchTime: FetchTime) {
        this.fetchTime = fetchTime;
    }

    setTheme(useDark: boolean) {
        this.appInfo.useDarkTheme = useDark;
    }
}
