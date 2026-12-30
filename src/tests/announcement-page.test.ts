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

test("端末が日本時間でなくても、TACT が出す日本時間の日時で選ぶ", () => {
    const jst = (id: string, h: number, siteId = "s1") => ({ announcementId: id, title: "休講", createdOn: Date.UTC(2026, 6, 2, h - 9, 4, 30), siteId });
    expect(new Date(jst("a", 9).createdOn).getHours()).toBe(0); // テストは UTC で動く。日本時間 9:04 は、端末では 0:04
    const list = [jst("a", 9), jst("b", 12)];
    expect(findNotice(list, "休講", "2026/07/02 9:04", "s1")?.announcementId).toBe("a");
    expect(findNotice(list, "休講", "2026/07/02 12:04", "s1")?.announcementId).toBe("b");
    // 取り置きで探す間は、変更前と同じく決めない。取り直してから日本時間で照らす。
    expect(findNotice(list, "休講", "2026/07/02 9:04", "s1", true)).toBeUndefined();
    // 端末の時間帯で合うものがあれば、変更前と同じくそれを選ぶ（日本時間 18:04 は、端末では 9:04）。
    expect(findNotice([...list, jst("c", 18, "s2")], "休講", "2026/07/02 9:04", "s1", true)?.announcementId).toBe("c");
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
