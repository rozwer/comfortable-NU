/** 時間割の画像。曜日と時限の格子に、1 コマを 1 枚のマスで置く。 */
import { gridOf, Placed, shortTitle } from "./timetable-data";

export const SIZES = {
    phone: { label: "スマホの壁紙", width: 1170, height: 2532, top: 150, bottom: 90, left: 0, side: 24, unit: 1, heading: 120 },
    lock: { label: "ロック画面（時計の場所を空ける）", width: 1170, height: 2532, top: 740, bottom: 250, left: 0, side: 24, unit: 1, heading: 120 },
    // ウィジェットは小さく表示されるので字を大きくし、角が丸く切れる分だけ端を空ける。
    large: { label: "ウィジェット（大・ほぼ正方形）", width: 1352, height: 1416, top: 28, bottom: 44, left: 26, side: 44, unit: 1.16, heading: 0 },
    medium: { label: "ウィジェット（中・横長）", width: 1352, height: 632, top: 32, bottom: 34, left: 26, side: 40, unit: .86, heading: 0 },
    wide: { label: "パソコン", width: 1920, height: 1080, top: 24, bottom: 36, left: 0, side: 24, unit: .72, heading: 110 },
} as const;
export type Size = keyof typeof SIZES;

/** unit: 字と余白の倍率。heading: 見出しの高さ（unit を掛ける前。0 なら出さない） */
/** colorful: 講義ごとに色を分ける。plain: マスは 1 色で、教室だけに色を付ける */
export const DESIGNS = { colorful: "色分け", plain: "単色" } as const;

interface Theme { label: string; page: string; empty: string; ink: string; sub: string; accent: string; plain: string; colors: string[]; /** 講義の色を、マスでなく講義名に使う */ onTitle?: boolean }
const THEMES = {
    white: { label: "白", page: "#FEFEFE", empty: "#F5F7F9", ink: "#252626", sub: "#4E5358", accent: "#1F4E9E", plain: "#E8EDF3", colors: ["#DDE8F4", "#F4EADB", "#F6E1DD", "#DFEBDF", "#E8E3F2", "#DDECEE", "#F3E3EC", "#EFEFD9"] },
    cream: { label: "生成り", page: "#F3F0EB", empty: "#ECE8E1", ink: "#262525", sub: "#645B52", accent: "#AB522C", plain: "#FFFFFF", colors: ["#E9DCC6", "#DCE2CF", "#F0D6C9", "#D5DEE2", "#E3D8E2", "#F1E3B8", "#CFE0D8", "#E2CFC0"] },
    blue: { label: "水色", page: "#FBFDFE", empty: "#F1F6FA", ink: "#0B1733", sub: "#4D6483", accent: "#153E84", plain: "#D6E6F2", colors: ["#D3E5F1", "#BFD6E8", "#E1EDF7", "#C9DAF0", "#CDE6EA", "#D9DEF2"] },
    black: { label: "黒", page: "#0C0D0F", empty: "#141518", ink: "#FBFBFC", sub: "#C3C5CB", accent: "#FADE90", plain: "#232429", colors: ["#C7F5C7", "#A8DCF6", "#FAC6A1", "#FADE90", "#DCC8F8", "#F8BCCB", "#A9EDE0", "#D9E89B"], onTitle: true },
    green: { label: "深緑", page: "#0B2C2A", empty: "#113936", ink: "#FCFAF5", sub: "#DCE5DD", accent: "#D5F0BA", plain: "#295C4F", colors: ["#2B6353", "#27586B", "#4F6540", "#1D6D70", "#5D5A45", "#3C5478"] },
} as const;
export type Background = keyof typeof THEMES | "custom";
export const BACKGROUNDS: [Background, string][] = [...(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((id): [Background, string] => [id, THEMES[id].label]), ["custom", "自分で選ぶ"]];

export interface Style {
    size: Size; design: keyof typeof DESIGNS; background: Background; /** 自分で選んだ背景 */ page: string;
    font: FontId; align: "left" | "center"; scale: number; radius: number; empty: boolean; teacher: boolean; room: boolean; time: boolean;
}
export const DEFAULT_STYLE: Style = { size: "phone", design: "colorful", background: "white", page: "#F6E9EC", font: "gothic", align: "center", scale: 1, radius: 18, empty: true, teacher: true, room: true, time: true };

const rgb = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));
const luminance = (color: string) => { const [r, g, b] = rgb(color); return r * .299 + g * .587 + b * .114; };
export const mix = (from: string, to: string, amount: number) => {
    const end = rgb(to);
    return "#" + rgb(from).map((value, i) => ("0" + Math.round(value + (end[i] - value) * amount).toString(16)).slice(-2)).join("");
};

export function themeOf({ background, page }: Pick<Style, "background" | "page">): Theme {
    if (background !== "custom") return { ...THEMES[background], colors: [...THEMES[background].colors] };
    const dark = luminance(page) < 140, ink = dark ? "#FCFCFC" : "#252626";
    const base = dark ? THEMES.black : THEMES.white;
    return {
        label: "", page, ink, sub: mix(ink, page, .25), accent: ink, empty: mix(page, ink, .04), onTitle: dark,
        plain: mix(page, "#FFFFFF", dark ? .13 : .75), colors: base.colors.map(color => dark ? color : mix(color, page, .15)),
    };
}

const SYSTEM_FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Yu Gothic UI", "Yu Gothic", "Noto Sans JP", sans-serif';
/** どの端末でも同じ字になるよう、ゴシック以外は拡張に入れたフォントを使う。 */
export const FONTS = { gothic: "ゴシック", maru: "丸ゴシック", mincho: "明朝", klee: "手書き風" } as const;
export type FontId = keyof typeof FONTS;
const familyOf = (id: FontId) => id === "gothic" ? SYSTEM_FONT : `"cnu-${id}", ${SYSTEM_FONT}`;
const loading: Partial<Record<FontId, Promise<void>>> = {};

/** 選んだフォントを読み込む。描く前に待つ。 */
export function loadFont(id: FontId): Promise<void> {
    if (id === "gothic") return Promise.resolve();
    return loading[id] ??= (async () => {
        const file = `fonts/timetable-${id}.woff2`, { readFile } = chrome.runtime as { readFile?: (path: string) => Promise<ArrayBuffer> };
        // readFile は Safari 版だけにある（tasks/userscript-runtime.js）。書体を同梱せず、選んだ時に取りに行く。
        const bytes = readFile ? await readFile(file) : await (await fetch(chrome.runtime.getURL(file))).arrayBuffer();
        const face = new FontFace(`cnu-${id}`, bytes, { weight: "100 900" });
        (document.fonts as unknown as { add(face: FontFace): void }).add(await face.load());
    })().catch(error => {
        delete loading[id]; // 次に選んだ時に読み直す
        throw error;
    });
}

/** 語の途中で折り返さないための区切り。行の頭に来てはいけない記号は、前の語に付ける。 */
export function splitWords(text: string): string[] {
    const Segmenter = (Intl as any).Segmenter;
    const parts: string[] = Segmenter ? Array.from(new Segmenter("ja", { granularity: "word" }).segment(text), (part: any) => part.segment) : Array.from(text);
    const words: string[] = [];
    parts.forEach(part => {
        const last = words.length - 1;
        if (last >= 0 && (/^[ーぁぃぅぇぉっゃゅょァィゥェォッャュョ、。・)）\]］」』】〉》!?！？\s\dⅠ-Ⅹⅰ-ⅹＡ-Ｚ]/.test(part) || /[(（[［「『【〈《]$/.test(words[last]))) words[last] += part;
        else words.push(part);
    });
    return words;
}

/** 幅に収まるように行へ分ける。1 語が幅を超える時は、loose なら文字で切り、そうでなければ諦める。 */
export function wrapLines(words: string[], fits: (line: string) => boolean, loose: boolean): string[] | undefined {
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
        if (fits((line + word).trim())) { line += word; continue; }
        if (line.trim()) lines.push(line.trim());
        line = word.replace(/^\s+/, "");
        if (fits(line.trim())) continue;
        if (!loose) return undefined;
        const chars = Array.from(line);
        line = "";
        for (const char of chars) {
            if (line && !fits(line + char)) { lines.push(line); line = char; }
            else line += char;
        }
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
}

export function drawTimetable(courses: Placed[], style: Style, heading: string, times: string[]): HTMLCanvasElement {
    const { width, height, top, bottom, left, side, unit, heading: headingUnits } = SIZES[style.size];
    const theme = themeOf(style), centered = style.align === "center";
    const font = (size: number, weight = 600) => `${weight} ${size}px ${familyOf(style.font)}`;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    const { days, periods } = gridOf(courses);
    const gap = 12, headingHeight = headingUnits * unit, dayHeight = 70 * unit;
    const gridTop = top + headingHeight + dayHeight;
    const cellHeight = (height - gridTop - bottom - gap * (periods - 1)) / periods;
    const low = 130 * unit; // これより低いマスでは、時刻を省き、講義名を 1 行で済ませる
    const withTime = style.time && cellHeight >= low, axisWidth = (withTime ? 126 : 84) * unit, axis = left + axisWidth, axisCenter = left + axisWidth / 2;
    const cellWidth = (width - side - axis - gap * (days.length - 1)) / days.length;
    ctx.textBaseline = "middle";

    const text = (value: string, x: number, y: number, align: CanvasTextAlign) => { ctx.textAlign = align; ctx.fillText(value, x, y); };
    const box = (x: number, y: number, w: number, h: number, color: string) => {
        const r = Math.min(style.radius, h / 2, w / 2);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
        ctx.fill();
    };
    /** 幅に合わせて字を小さくし、それでも入らなければ「…」で切る */
    const oneLine = (value: string, x: number, y: number, w: number, size: number, min: number, weight: number) => {
        let shown = value;
        for (ctx.font = font(size, weight); size > min && ctx.measureText(value).width > w; ctx.font = font(--size, weight));
        while (shown.length > 1 && ctx.measureText(shown === value ? value : shown + "…").width > w) shown = shown.slice(0, -1);
        text(shown === value ? value : shown + "…", x, y, centered ? "center" : "left");
    };

    ctx.fillStyle = theme.page;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = theme.ink;
    ctx.font = font(52 * unit);
    if (headingHeight) text(heading, centered ? width / 2 : 34, top + headingHeight / 2, centered ? "center" : "left");
    ctx.font = font(35 * unit);
    days.forEach((day, i) => text(day, axis + i * (cellWidth + gap) + cellWidth / 2, top + headingHeight + dayHeight / 2 - 4, "center"));

    for (let period = 1; period <= periods; period++) {
        const y = gridTop + (period - 1) * (cellHeight + gap), middle = y + cellHeight / 2;
        const parts = withTime ? (times[period - 1] ?? "").split(/[~〜～\-–]/).map(time => time.trim()).filter(Boolean) : [];
        ctx.fillStyle = theme.ink;
        ctx.font = font(42 * unit);
        text(String(period), axisCenter, middle - parts.length * 20 * unit, "center");
        ctx.fillStyle = theme.sub;
        ctx.font = font(28 * unit, 400);
        parts.forEach((time, n) => text(time, axisCenter, middle + (12 + n * 37) * unit, "center"));
        days.forEach((day, i) => {
            const x = axis + i * (cellWidth + gap);
            const here = courses.filter(({ slots }) => slots.includes(day + period));
            if (!here.length) return style.empty ? box(x, y, cellWidth, cellHeight, theme.empty) : undefined;
            const h = (cellHeight - 8 * (here.length - 1)) / here.length;
            here.forEach((course, n) => tile(course, x, y + n * (h + 8), h));
        });
    }

    function tile(course: Placed, x: number, y: number, h: number): void {
        const colorful = style.design === "colorful";
        const fill = colorful && !theme.onTitle ? course.color : theme.plain;
        // 利用者が選んだ色でも読めるように、マスの明るさから文字の色を決める。
        const flip = (luminance(fill) < 140) !== (luminance(theme.ink) > 140);
        const ink = flip ? (luminance(fill) < 140 ? "#FCFCFC" : "#252626") : theme.ink;
        const sub = flip ? mix(ink, fill, .2) : theme.sub;
        const title = colorful && theme.onTitle ? (luminance(course.color) < 140 ? mix(course.color, "#FFFFFF", .6) : course.color) : ink;
        const pad = (h > low ? 16 : 8) * unit, inset = 12 * unit, w = cellWidth - inset * 2, at = centered ? x + cellWidth / 2 : x + inset;
        box(x, y, cellWidth, h, fill);
        const biggest = 36 * unit * style.scale, smallest = Math.max(16, 19 * unit), row = 38 * unit * Math.max(1, style.scale * .95);
        const words = splitWords(shortTitle(course.title));
        const measure = (line: string) => ctx.measureText(line).width <= w;
        /** 講義名が全部入る、いちばん大きい字を探す。まず語を切らずに試し、無ければ文字で折り返す。 */
        const fit = (space: number): { lines: string[]; size: number } | undefined => {
            for (const loose of [false, true]) {
                for (let size = biggest; size >= (loose ? smallest : smallest + 3); size--) {
                    ctx.font = font(size);
                    const lines = wrapLines(words, measure, loose);
                    const orphan = !loose && lines && lines.length > 1 && lines[lines.length - 1].length === 1 && size > smallest + 4;
                    if (lines && !orphan && lines.length * size * 1.28 <= space) return { lines, size };
                }
            }
            return undefined;
        };
        const teacherSize = 29 * unit * style.scale, teacher = style.teacher ? course.teacher : "", room = style.room ? course.room : "";
        ctx.font = font(teacherSize * .85, 400);
        const names = teacher.split(" ");
        // 1 行に入らない長い名前は、姓と名で 2 行に分ける。
        const long = names.length > 1 && !measure(teacher) ? [names[0], names.slice(1).join(" ")] : undefined;
        // 講義名が全部入る範囲で、先生と教室をなるべく多く入れる。
        const choices = [...(long ? [{ people: long, room }] : []), ...(teacher ? [{ people: [teacher], room }] : []), ...(room ? [{ people: [], room }] : []), { people: [] as string[], room: "" }]
            .map(choice => ({ ...choice, space: h - pad * 2 - row * ((choice.room ? 1 : 0) + (choice.people.length ? 1 + (choice.people.length - 1) * .88 : 0)) }));
        let chosen = choices[choices.length - 1], found = fit(chosen.space);
        for (const choice of choices) {
            const fitted = fit(choice.space);
            if (fitted) { chosen = choice; found = fitted; break; }
        }
        const space = chosen.space;
        let end = y + h - pad;
        if (chosen.room) {
            ctx.fillStyle = colorful || flip ? ink : theme.accent;
            oneLine(chosen.room, at, end - row / 2, w, 31 * unit * style.scale, 18, 600);
            end -= row;
        }
        ctx.fillStyle = sub;
        chosen.people.slice().reverse().forEach((part, n) => oneLine(part, at, end - row * (.5 + n * .88), w, teacherSize, 18, 400));
        if (!found) {
            ctx.font = font(smallest);
            const count = Math.max(1, Math.floor(space / (smallest * 1.28)));
            const lines = wrapLines(words, measure, true)!.slice(0, count);
            let last = lines[lines.length - 1];
            while (last.length > 1 && !measure(last + "…")) last = last.slice(0, -1);
            lines[lines.length - 1] = last + "…";
            found = { lines, size: smallest };
        }
        const { lines, size } = found;
        ctx.font = font(size);
        ctx.fillStyle = title;
        const first = centered ? y + pad + space / 2 - (lines.length - 1) * size * .64 : y + pad + size * .68;
        lines.forEach((line, n) => text(line, at, first + n * size * 1.28, centered ? "center" : "left"));
    }
    return canvas;
}
