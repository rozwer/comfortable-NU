/** @jest-environment jsdom */
import { getDaysUntil, dismissalText, dismissalTime } from "../utils";
import { AssignmentEntry } from "../features/entity/assignment/types";
import { hasSubmission } from "../features/entity/assignment/decode";

const now = new Date(2026, 0, 25, 10).getTime() / 1000;
const due = now + 3600;

describe("miniSakai の振り分け", () => {
    test("提出済みの小テストは期限の色を付けず、非表示との重複も避ける", () => {
        expect(getDaysUntil(now, due, { hasFinished: true })).toBe("submitted");
        expect(getDaysUntil(now, due, { submitted: true, checkTimestamp: due * 1000 })).toBe("submitted");
    });

    test.each([due * 1000, new Date(due * 1000).toISOString(), "2026/01/25/11"])(
        "保存形式 %s で非表示にし、指定時刻に一覧へ戻す", checkTimestamp => {
            expect(getDaysUntil(now, due + 1, { checkTimestamp })).toBe("dismissed");
            expect(getDaysUntil(due, due + 1, { checkTimestamp })).toBe("due24h");
        }
    );

    test("存在しない日を翌月の非表示期限として扱わない", () => {
        expect(dismissalTime("2026/02/31/10")).toBeNaN();
        expect(dismissalTime("2028/02/29/10")).toBe(new Date(2028, 1, 29, 10).getTime());
    });

    test("遅延受付を有効にしても提出期限までは通常の締切で分類する", () => {
        const entry = new AssignmentEntry("1", "演習", due, due + 7 * 86400, false);
        expect(getDaysUntil(now, entry.getTimestamp(now, true), entry)).toBe("due24h");
        expect(getDaysUntil(due + 1, entry.getTimestamp(due + 1, true), entry)).toBe("due14d");
        expect(getDaysUntil(due + 1, entry.getTimestamp(due + 1, false), entry)).toBe("duePassed");
    });

    test("提出日時のない下書きは提出数に含めない", () => {
        expect(hasSubmission({ submissions: [{ dateSubmitted: "" }] })).toBe(false);
        expect(hasSubmission({ submissions: [{ dateSubmitted: "2026-02-10" }] })).toBe(true);
        expect(hasSubmission({ submissions: [{ dateSubmitted: null, returned: true }] })).toBe(true); // 返却済み
    });
});

test("消した日時は、保存の形にしても同じ時刻に戻る", () => {
    const date = new Date(2027, 0, 5, 9);
    expect(dismissalTime(dismissalText(date))).toBe(date.getTime());
});
