/** 締切を、カレンダーアプリで開ける iCalendar 形式にする。 */
export interface Deadline { id: string; title: string; due: number; course: string }

const stamp = (time: number) => new Date(time).toISOString().replace(/[-:]|\.\d+/g, "");
const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** 1 行は UTF-8 で 75 バイトまで。続きは空白で始める。 */
function fold(line: string): string {
    const lines = [""];
    let size = 0;
    for (const char of Array.from(line)) {
        const bytes = encodeURIComponent(char).replace(/%../g, "x").length;
        if (size + bytes > 73) { lines.push(" "); size = 1; }
        lines[lines.length - 1] += char;
        size += bytes;
    }
    return lines.join("\r\n");
}

/** 締切の 1 時間前から締切までの予定にし、前日に知らせる。同じ ID なので、読み込み直しても増えない。 */
export const toIcs = (deadlines: Deadline[], now = Date.now()): string => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Comfortable NU//TACT//JA",
    ...deadlines.flatMap(({ id, title, due, course }) => [
        "BEGIN:VEVENT", `UID:${id}@comfortable-nu`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(due - 3600000)}`, `DTEND:${stamp(due)}`,
        `SUMMARY:${escape(`締切: ${title}`)}`, `DESCRIPTION:${escape(course)}`,
        "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(title)}`, "TRIGGER:-PT23H", "END:VALARM", "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
].map(fold).join("\r\n");
