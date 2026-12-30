import { Settings } from "./types";

/**
 * Decode Settings data from Storage to Settings object.
 * @param data - Data from Storage.
 * @returns {Array<Memo>} - Decoded Memo array.
 */
export const decodeSettings = (data: any): Settings => {
    const settings = new Settings();
    if (typeof data === "undefined") return settings;
    settings.appInfo = { ...settings.appInfo, ...data.appInfo };
    settings.fetchTime = { ...settings.fetchTime, ...data.fetchTime };
    // 以前の版は、空欄にした時の値（null）や負の数も保存していた。
    const interval = (value: unknown, initial: number) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : initial;
    settings.cacheInterval = {
        assignment: interval(data.cacheInterval?.assignment, settings.cacheInterval.assignment),
        quiz: interval(data.cacheInterval?.quiz, settings.cacheInterval.quiz),
    };
    settings.miniSakaiOption = { ...settings.miniSakaiOption, ...data.miniSakaiOption };
    settings.color = { ...settings.color, ...data.color };
    return settings;
};
