import { findNotice } from "../features/tact/announcement-page";
import { alertsFor } from "../features/tact/bell";

const at = (h: number) => new Date(2026, 6, 2, h, 4, 30).getTime();
const N = (announcementId: string, title: string, h: number, siteId = "s1") => ({ announcementId, title, createdOn: at(h), siteId });

test("題と日時が合うお知らせを選び、決めきれない時は選ばない", () => {
    const list = [N("a", "休講", 9), N("b", "休講", 12), N("c", "休講", 12, "s2"), N("d", "補講", 9)];
    expect(findNotice(list, " 休講 ", "日付 2026/07/02 9:04", "s1")?.announcementId).toBe("a");
    expect(findNotice(list, "休講", "2026/07/02 12:04", "s2")?.announcementId).toBe("c");
    expect(findNotice(list, "休講", "2026/07/02 12:04")).toBeUndefined();
    expect(findNotice(list, "休講", "日時なし", "s1")).toBeUndefined();
    expect(findNotice(list, "補講", "日時なし", "s1")?.announcementId).toBe("d");
});

test("ベルは、そのお知らせと、返却された課題の評価の通知だけを選ぶ", () => {
    const A = (id: number, event: string, ref: string) => ({ id, event, ref });
    const alerts = [
        A(1, "annc.new", "/announcement/msg/s1/main/x"), A(2, "annc.revise.availability", "/announcement/msg/s1/main/x"), A(3, "annc.new", "/announcement/msg/s1/main/y"),
        A(4, "asn.new.assignment", "/assignment/a/s1/k"), A(5, "asn.grade.submission", "/assignment/s/s1/k/sub"), A(6, "asn.grade.submission", "/assignment/s/s1/m/sub"),
    ];
    expect(alertsFor(alerts, ["n:x"]).map(a => a.id)).toEqual([1, 2]);
    expect(alertsFor(alerts, ["r:k:9.00|12"]).map(a => a.id)).toEqual([5]);
});
