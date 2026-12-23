/** お知らせの文面から、課題の締切と点数に触れているものを見分ける。検索に使う文字列もここで作る。 */
export type Topic = "deadline" | "score";

const COURSEWORK = /課題|レポート|宿題|小テスト|テスト|試験|演習|答案|提出|quiz|report|assignment|homework/i;
const WHEN = "(?:\\d|[月火水木金土日]曜|明日|本日|今週|来週|再来週|授業)";
const ACT = "(?:提出|回答|解答|受験|アップロード|再提出)";
const DEADLINE = new RegExp(`締め?切|〆切|(?:提出|解答|回答|受験)期[限間]|${WHEN}.{0,24}まで.{0,24}${ACT}|${ACT}.{0,40}${WHEN}.{0,16}まで|deadline|due date|due (?:on|by)`, "i");
const SCORE = /\d ?点(?!目|検|字|線|灯)|満点|配点|得点|点数|採点|(?:中間|期末|試験|課題|レポート)の?(?:成績|評価)|\bscores?\b|\bgrad(?:e|es|ed|ing)\b/i;
/** 授業アンケートの定型文「回答内容により成績評価等で不利益が…」など、課題の話ではない文 */
const UNRELATED = /アンケート|不利益/;

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"' };
export const plainText = (html: string) => html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot);/g, (_, name) => ENTITIES[name]).replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

export const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

export function topicsOf(title: string, body: string): Topic[] {
    const text = `${title}\n${plainText(body)}`.normalize("NFKC");
    if (!COURSEWORK.test(text) || UNRELATED.test(title)) return [];
    const lines = text.split(/[。．!\n]/).filter(line => !UNRELATED.test(line));
    return [...(lines.some(line => DEADLINE.test(line)) ? ["deadline" as const] : []), ...(lines.some(line => SCORE.test(line)) ? ["score" as const] : [])];
}
