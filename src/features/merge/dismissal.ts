// 非表示期限はローカル時刻の yyyy/mm/dd/hh、ISO日時、ミリ秒の保存値を読み込む。
export function dismissalTime(value: unknown): number {
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
    if (typeof value !== "string") return NaN;
    const match = value.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\/(\d{1,2})$/);
    if (!match) return value.includes("/") ? NaN : Date.parse(value);
    const [year, month, day, hour] = match.slice(1).map(Number);
    const date = new Date(year, month - 1, day, hour);
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month ||
        date.getDate() !== day || date.getHours() !== hour) return NaN;
    return date.getTime();
}

/** 上と対になる保存の形。時までを残す。 */
export function dismissalText(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate()), pad(date.getHours())].join("/");
}
