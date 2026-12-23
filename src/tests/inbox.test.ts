import { Inbox, markOf, read, visit as visitWith } from "../features/tact/inbox";

const visit = (inbox: Inbox, items: Parameters<typeof visitWith>[1], now: number) => visitWith(inbox, items, [], now);
const HOUR = 36e5;
const DAY = 24 * HOUR;
const t0 = Date.UTC(2026, 0, 1);
const item = (key: string, time = t0) => ({ key, time });
const marks = (inbox: Inbox, now: number, ...items: ReturnType<typeof item>[]) => items.map(i => markOf(inbox, i, now)).join();
const empty: Inbox = { start: 0, last: 0, items: {} };
const [a, b, c, old] = [item("a"), item("b"), item("c"), item("old", t0 - 60 * DAY)];

test("導入時は最近の分を未読、古い分を既読にする", () => {
    expect(marks(visit(empty, [a, old], t0), t0, a, old)).toBe("unread,read");
});

test("前回無かったものだけが新着になり、次に開くと未読へ移る", () => {
    let box = visit(empty, [a], t0);
    const next = t0 + DAY;
    expect(marks(box, next, a, b)).toBe("unread,new"); // 開く前の数え方も同じ
    box = visit(box, [a, b], next);
    expect(marks(box, next, a, b)).toBe("unread,new");
    // 30 分以内の開き直しでは新着のまま
    box = visit(box, [a, b, c], next + HOUR / 3);
    expect(marks(box, next, a, b, c)).toBe("unread,new,new");
    box = visit(box, [a, b, c], next + 2 * HOUR);
    expect(marks(box, next + 2 * HOUR, a, b, c)).toBe("unread,unread,unread");
});

test("本文を開くと既読になり、開き直しても戻らない", () => {
    let box = visit(visit(empty, [a], t0), [a, b], t0 + DAY);
    box = read(box, ["b"], t0 + DAY);
    expect(marks(box, t0 + DAY, a, b)).toBe("unread,read");
    expect(marks(visit(box, [a, b], t0 + 3 * DAY), t0 + 3 * DAY, a, b)).toBe("unread,read");
});

test("後から足した講義の古いお知らせは新着にしない", () => {
    const box = visit(visit(empty, [a], t0), [a, old], t0 + DAY);
    expect(marks(box, t0 + DAY, old)).toBe("read");
});

test("返却は、講義を初めて調べた時の分を既読にし、後から増えた分を新着にする", () => {
    const r = (key: string) => ({ key, time: Infinity, base: "n_1" });
    let box = visitWith(visit(empty, [a], t0), [r("r1")], ["n_1"], t0 + DAY);
    expect(marks(box, t0 + DAY, r("r1"), r("r2"))).toBe("read,new");
    box = visitWith(box, [r("r1"), r("r2")], ["n_1"], t0 + 2 * DAY);
    expect(marks(box, t0 + 2 * DAY, r("r1"), r("r2"))).toBe("read,new");
});
