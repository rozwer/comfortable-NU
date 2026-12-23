import { currentTerm, gridOf, inTerm, normalizeTerm, parseCourse, place, shortTitle, teacherIn } from "../features/tact/timetable-data";
import { wrapLines } from "../features/tact/timetable-image";

const url = "https://tact.ac.thers.ac.jp/portal/site/n_2026_1";
const course = (name: string) => parseCourse(name, url)!;

test("講義名から年度・学期・曜日と時限を読む", () => {
    expect(course("電子回路(実験)(2026年度秋/月３限,木二限)_2")).toMatchObject({ id: "n_2026_1", title: "電子回路(実験)", year: "2026", term: "秋", slots: ["月3", "木2"] });
    expect(course("集中講義(2026年度通年集中（春秋）/その他)").slots).toEqual([]);
    expect(parseCourse("Home", url)).toBeUndefined();
});

test("学期の表記をそろえ、選んだ学期に合う講義を選ぶ", () => {
    expect(["春", "春１期", "秋２期", "秋集中", "Spring", "通年集中（春秋）", "未確定"].map(normalizeTerm)).toEqual(["spring", "spring-1", "fall-2", "fall", "spring", "any", "any"]);
    const fits = (name: string, term: any) => inTerm(course(`x(2026年度${name}/月１限)`), "2026", term);
    expect([fits("秋１期", "fall"), fits("秋", "fall-1"), fits("秋２期", "fall-1"), fits("春", "fall"), fits("未確定", "fall")]).toEqual([true, true, false, false, true]);
    expect(currentTerm(new Date(2027, 1, 1))).toEqual({ year: "2026", term: "fall" });
});

test("説明文から先生の名前を取り出す", () => {
    expect(teacherIn("回路(2025年度秋/火２限)/Circuits(2025,Fall/Tue2)(河口 信夫/KAWAGUCHI Nobuo)(0846210)")).toBe("河口 信夫");
    expect(teacherIn("(2025,Fall/Tue2)(附属学校)")).toBe("");
});

test("色は決めたものを優先し、残りは重ならないよう割り当てる", () => {
    const list = ["a", "b", "c"].map((title, i) => ({ ...course(`${title}(2026年度秋/${"月火土"[i]}${i + 1}限)`), id: title }));
    const placed = place(list, { room: { a: "ES024" }, color: { b: "#C2DCFD", c: "#ffffff" }, hidden: {}, teacher: { a: "別の先生" } }, { a: "先生", b: "先生" });
    expect(new Set(placed.map(({ color }) => color)).size).toBe(3);
    expect(placed.map(({ room, teacher }) => room + teacher)).toEqual(["ES024別の先生", "先生", ""]);
    expect(gridOf(list)).toEqual({ days: ["月", "火", "水", "木", "金", "土"], periods: 5 });
    expect(shortTitle("[遠隔]電気実験")).toBe("電気実験");
});

test("語の途中で折り返さず、入らない時だけ文字で切る", () => {
    const fits = (line: string) => line.length <= 4;
    expect(wrapLines(["電気", "回路", "論"], fits, false)).toEqual(["電気回路", "論"]);
    expect(wrapLines(["マーケティング", "論"], fits, false)).toBeUndefined();
    expect(wrapLines(["マーケティング", "論"], fits, true)).toEqual(["マーケテ", "ィング論"]);
});

test("年度の前にクラスが入る講義と、続きの時限を読む", () => {
    expect(course("物理学実験(Aクラス, 2024年度秋/火１限,火２限)")).toMatchObject({ title: "物理学実験 Aクラス", year: "2024", term: "秋", slots: ["火1", "火2"] });
    expect(course("実験(2026年度秋/火3-5限,木1・2限)").slots).toEqual(["火3", "火4", "火5", "木1", "木2"]);
});
