import { plainText, topicsOf } from "../features/tact/notice-text";

test.each([
    ["第3回レポート", "<p>7/11(金)23:59までに提出してください。</p>", "deadline"],
    ["演習", "<p>課題の〆切を延ばします</p>", "deadline"],
    ["第8回の課題の採点が終了しました", "", "score"],
    ["中間試験", "<p>配点は各20点です。</p><p>提出期限は来週です。</p>", "deadline,score"],
    ["授業評価アンケートのお願い", "<p>8/6までに回答してください。アンケートの回答内容により成績評価等で不利益が生じることはありません。小テストとは別です。</p>", ""],
    ["休講", "<p>1点目、当日までにリンクを送ります。</p>", ""],
    ["説明会", "<p>申込締切は10/3です。</p>", ""],
])("%s", (title, body, expected) => { expect(topicsOf(title, body).join()).toBe(expected); });

test("段落の境目を残して文字だけにする", () => { expect(plainText("<p>a&nbsp;&amp;</p><p>b<b>c</b></p>")).toBe("a &\nbc\n"); });
