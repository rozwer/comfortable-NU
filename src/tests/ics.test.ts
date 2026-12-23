import { toIcs } from "../features/export/ics";

test("締切を iCalendar にする", () => {
    const text = toIcs([{ id: "a1", title: "第3回, レポート;" + "あ".repeat(40), due: Date.UTC(2026, 6, 11, 14, 59), course: "回路" }], 0);
    expect(text).toContain("UID:a1@comfortable-nu\r\n");
    expect(text).toContain("DTSTART:20260711T135900Z\r\nDTEND:20260711T145900Z\r\n");
    expect(text.replace(/\r\n /g, "")).toContain("SUMMARY:締切: 第3回\\, レポート\\;" + "あ".repeat(40) + "\r\n");
    expect(Math.max(...text.split("\r\n").map(line => new TextEncoder().encode(line).length))).toBeLessThanOrEqual(75);
});
