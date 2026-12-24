/** 名大のシラバス（誰でも見られるページ）を、TACT の講義番号から引く。 */
import { cached, eachLimited } from "../cache";

const DAY = 24 * 60 * 60 * 1000;
export const SYLLABUS_ORIGIN = "https://syllabus.adm.nagoya-u.ac.jp";
export const pageUrl = (path: string) => `${SYLLABUS_ORIGIN}/data/${path}`;

/** 別サイトなので background が取得する。path は「2026/08_2026.html」の形だけを受け付ける。 */
export async function fetchPage(path: string): Promise<string> {
    if (!/^\d{4}\/\w+\.html$/.test(path)) throw new Error("シラバス以外のページです");
    const response = await fetch(pageUrl(path), { credentials: "omit" });
    if (!response.ok) throw new Error(`シラバスを取得できませんでした（${response.status}）`);
    return response.text();
}

const ask = async (message: object): Promise<any> => {
    const response = await (chrome.runtime.sendMessage(message) as unknown as Promise<any>);
    if (!response?.success) throw new Error(response?.error ?? "拡張機能から返事がありません。ページを再読み込みしてください");
    return response;
};
export const isAllowed = async (): Promise<boolean> => (await ask({ action: "syllabusAllowed" })).allowed;
/** 許可の確認を出す。ボタンを押した直後に呼ぶ。 */
export const allow = async (): Promise<boolean> => (await ask({ action: "syllabusAllow" })).allowed;
const load = async (path: string): Promise<string> => (await ask({ action: "syllabusPage", path })).html;

/** TACT の講義サイトの ID（n_2026_0846210）にある、年度と時間割コード */
export function codeOf(siteId: string): { year: string; code: string } | undefined {
    const match = siteId.match(/^n_(\d{4})_(\w{7})$/);
    return match ? { year: match[1], code: match[2] } : undefined;
}

export const linksTo = (html: string, prefix: string) =>
    Array.from(new Set(Array.from(html.matchAll(/href="\.\/(\w+\.html)"/g), match => match[1]))).filter(file => file.startsWith(prefix));

/** 学部（コードの先頭 2 桁）の講義の一覧から、コードごとのページを集める。 */
async function indexOf(year: string, faculty: string, fresh: boolean): Promise<Record<string, string>> {
    const { data } = await cached<Record<string, string>>(`syllabus-index:${year}-${faculty}`, fresh ? 0 : 30 * DAY, async () => {
        const top = `${faculty}_${year}`;
        const groups = linksTo(await load(`${year}/${top}.html`), `${top}_`);
        const index: Record<string, string> = {};
        await eachLimited(groups, 4, async group => {
            linksTo(await load(`${year}/${group}`), `${top}_`).forEach(file => { index[file.slice(-12, -5)] = file; });
        });
        if (!Object.keys(index).length) throw new Error("シラバスの一覧を読めませんでした");
        return index;
    });
    return data;
}

export interface Syllabus { path: string; facts: [string, string][]; sections: [string, string][] }

const FACTS = ["単位数", "開講期・開講時間帯", "担当教員", "必修・選択", "科目区分", "授業形態", "使用言語", "学科・専攻", "時間割コード", "コースナンバリングコード"];
/** 学生がよく見る項目を先に出す */
const FIRST = [/成績|評価/, /教科書/, /授業の内容|授業計画|計画/, /目的/, /到達目標/];

export function parseSyllabus(html: string, path: string): Syllabus {
    const values = new Map<string, { ja: string; en: string }>();
    // 改行は <br> だけの所と、改行文字だけの所がある。
    const page = new DOMParser().parseFromString(html.replace(/\s*<br[^>]*>/g, "\n"), "text/html");
    // 項目は「見出し・区切り・本文」の 3 つのセルで並ぶ。
    page.querySelectorAll(".syllabus_detail .line_y_label").forEach(line => {
        const value = line.nextElementSibling;
        if (!value) return;
        value.querySelectorAll("tr").forEach(row => row.append("\n"));
        const text = (value.textContent ?? "").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
        const label = (line.previousElementSibling?.textContent ?? "").trim().split("\n")[0].replace(/\s/g, "");
        const name = label.replace(/【(日本語|英語)】/, "");
        const own = values.get(name) ?? { ja: "", en: "" };
        own[/【英語】/.test(label) ? "en" : "ja"] = text;
        values.set(name, own);
    });
    const all = Array.from(values, ([name, { ja, en }]): [string, string] => [name, ja || en]).filter(([name, text]) => text && !/^(科目名|学部・大学院区分)$/.test(name));
    if (!all.length) throw new Error("シラバスの形が変わっていて読めませんでした");
    const rank = ([name]: [string, string]) => { const at = FIRST.findIndex(pattern => pattern.test(name)); return at < 0 ? FIRST.length : at; };
    const facts = all.filter(([name]) => FACTS.includes(name)).sort((a, b) => FACTS.indexOf(a[0]) - FACTS.indexOf(b[0])).map(([name, text]): [string, string] => {
        const lines = text.split("\n").filter(Boolean);
        // 日本語と英語が続けて入っている項目は、日本語だけにする。
        const own = /^(開講|授業形態|使用言語)/.test(name) ? lines.filter(line => /[ぁ-んァ-ヶ一-龠]/.test(line)) : lines;
        return [name.replace("開講期・開講時間帯", "開講").replace("単位数", "単位"), (own.length ? own : lines).join("、")];
    });
    const sections: [string, string][] = [];
    all.filter(([name]) => !FACTS.includes(name)).map((item, at) => ({ item, at })).sort((a, b) => rank(a.item) - rank(b.item) || a.at - b.at).forEach(({ item: [name, text] }) => {
        // 目的と到達目標に同じ文が入っている講義は多いので、1 つにまとめる。
        const same = sections.find(section => section[1] === text);
        if (same && text.length > 40) same[0] += `・${name}`;
        else sections.push([name, text]);
    });
    return { path, facts, sections };
}

/** undefined: シラバスに載っていない講義 */
export async function loadSyllabus(siteId: string, fresh = false): Promise<Syllabus | undefined> {
    const own = codeOf(siteId);
    if (!own) return undefined;
    const file = (await indexOf(own.year, own.code.slice(0, 2), fresh))[own.code];
    if (!file) return undefined;
    const path = `${own.year}/${file}`;
    return (await cached<Syllabus>(`syllabus-page:${siteId}`, fresh ? 0 : 7 * DAY, async () => parseSyllabus(await load(path), path))).data;
}
