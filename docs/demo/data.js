/* デモ用の架空の講義・課題・資料。日付は開いた日を基準に作る。 */
window.CNU_DEMO = (() => {
    const HOUR = 3600, DAY = 86400, WEEK = 7 * DAY;
    const today = new Date();
    const now = Math.floor(today / 1000);
    // 年度は 4 月に始まる。1〜3 月は前の年度の秋学期。
    const year = String(today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear());
    const term = today.getMonth() >= 3 && today.getMonth() <= 8 ? "春" : "秋";
    const course = (no, name, slot, teacher) => ({ id: `n_${year}_082000${no}`, name, slot, teacher, title: `${name}(${year}年度${term}/${slot}限)` });
    const courses = [
        course(1, "電磁気学II", "月2", "中村 健"),
        course(2, "線形代数学II", "月3", "小林 誠"),
        course(3, "電気回路論", "火2", "伊藤 直樹"),
        course(4, "プログラミング及び演習", "火3", "加藤 由美"),
        course(5, "信号処理", "木2", "佐藤 花子"),
        course(6, "確率・統計", "水1", "吉田 恵"),
        course(7, "電気電子工学実験", "木3", "山本 大輔"),
        course(8, "英語（コミュニケーション）", "金1", "Emma Brown")
    ];
    const id = no => courses[no - 1].id;

    // 信号処理（木2）は、直近の木曜が第 12 回になるように並べる。
    const thursday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (today.getDay() + 3) % 7, 10, 30) / 1000;
    const lecture = k => thursday - (12 - k) * WEEK;

    let serial = 0;
    const task = (title, due, more = {}) => ({
        id: "demo" + ++serial, title, instructions: "<p>PDFにまとめて提出してください。</p>",
        openTime: { epochSecond: due - 10 * DAY }, dueTime: { epochSecond: due }, closeTime: { epochSecond: due + DAY },
        dueTimeString: new Date(due * 1000).toISOString(), submissions: [], allowResubmission: false, ...more
    });
    const done = (title, due, grade) => task(title, due, {
        maxGradePoint: "100.00",
        submissions: [{ dateSubmitted: "x", dateSubmittedEpochSeconds: due - 9 * HOUR, ...(grade ? { returned: true, graded: true, grade, feedbackComment: "<p>考察がよく書けています。図の軸に単位を付けましょう。</p>" } : {}) }]
    });
    const at = (days, hour, minute = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour, minute) / 1000;
    const soon = at(0, 23, 59) - now > 3 * HOUR ? at(0, 23, 59) : at(1, 17);
    const assignments = {
        [id(5)]: [
            task("第3回レポート", soon, { openTime: { epochSecond: lecture(12) }, instructions: "<p>次の問いに答え、<strong>PDF 1ファイル</strong>にまとめて提出してください。</p><ol><li>標本化周波数を変えたときの折り返しを図で示せ。</li><li>窓関数の違いによるスペクトルの変化を比べよ。</li></ol>" }),
            done("第2回レポート", lecture(8) + WEEK, "90.00"), done("第1回レポート", lecture(4) + WEEK, "85.00")
        ],
        [id(7)]: [task("実験2 レポート", at(2, 17)), done("実験1 レポート", at(-20, 17), "92.00")],
        [id(4)]: [task("演習課題5", at(3, 23, 59)), done("演習課題4", at(-4, 23, 59)), done("演習課題3", at(-11, 23, 59), "88.00")],
        [id(3)]: [task("回路解析 課題4", at(6, 12)), done("回路解析 課題3", at(-8, 12))],
        [id(1)]: [task("第7回 演習", at(9, 10, 30)), done("第6回 演習", at(-7, 10, 30), "80.00")],
        [id(6)]: [task("中間レポート", at(16, 23, 59)), done("小課題3", at(-12, 23, 59), "95.00")]
    };

    const stamp = seconds => new Date(seconds * 1000).toISOString().replace(/\D/g, "").slice(0, 17);
    const folder = (site, path, title) => ({ title, type: "collection", container: `/content/group/${site}/${path}`, numChildren: 2, url: `https://tact.ac.thers.ac.jp/access/content/group/${site}/${path}${title}/` });
    const file = (site, path, title, size, when) => ({ title, type: "application/pdf", container: `/content/group/${site}/${path}`, size, modifiedDate: stamp(when), url: `https://tact.ac.thers.ac.jp/access/content/group/${site}/${path}${title}` });
    // 信号処理のほかの講義に置く資料（講義の並びと同じ順）
    const files = [
        ["静電場のまとめ", "定常電流と磁場", "電磁誘導", "マクスウェル方程式", "平面電磁波"],
        ["講義ノート7 固有値", "講義ノート8 対角化", "講義ノート9 二次形式", "講義ノート10 ジョルダン標準形"],
        ["過渡現象", "交流回路とフェーザ", "共振回路", "二端子対回路"],
        ["05_ポインタ", "06_構造体", "07_ファイル入出力", "演習課題5 テンプレート"],
        [],
        ["確率変数と分布", "中心極限定理", "区間推定", "仮説検定"],
        ["実験の手引き", "実験2 オペアンプ", "実験3 ディジタル回路"],
        ["Unit 5 Presentation", "Unit 6 Discussion", "Reading list"]
    ];
    const contents = {};
    for (const { id: site, name } of courses) {
        const root = { title: name, type: "collection", container: "/content/group/", url: `https://tact.ac.thers.ac.jp/access/content/group/${site}/` };
        contents[site] = [root, folder(site, "", "講義資料")];
        if (site !== id(5)) {
            const no = courses.findIndex(course => course.id === site), last = lecture(12) - (no + 1) * DAY - no * 2 * HOUR;
            files[no].forEach((title, k) => contents[site].push(file(site, "講義資料/", title + ".pdf", 180000 + (no * 7 + k * 5) % 11 * 61000, last - (files[no].length - 1 - k) * WEEK)));
        } else {
            for (let k = 1; k <= 12; k++) contents[site].push(file(site, "講義資料/", `第${k}回 スライド.pdf`, 412000 + k * 9000, lecture(k) - DAY));
            contents[site].push(folder(site, "", "演習"));
            for (const k of [3, 6, 9]) contents[site].push(file(site, "演習/", `演習問題${k / 3}.pdf`, 88000, lecture(k) + HOUR));
            contents[site].push(file(site, "", "参考書リスト.pdf", 51000, lecture(1) - 14 * DAY));
        }
    }

    const notice = (key, no, title, body, when) => ({ announcementId: key, title, body, createdOn: when * 1000, createdByDisplayName: courses[no - 1].teacher, siteId: id(no), siteTitle: courses[no - 1].title, attachments: [] });
    const announcements = [
        notice("a1", 5, "次回の教室変更", "<p>次回は<strong>ES024</strong>で行います。</p>", now - 5 * HOUR),
        notice("a2", 7, "実験の持ち物", "<p>関数電卓とグラフ用紙を持ってきてください。</p>", now - 26 * HOUR),
        notice("a3", 4, "演習課題5について", "<p>テンプレートを授業資料に置きました。</p>", now - 3 * DAY),
        notice("a4", 1, "第6回 演習の採点が終わりました", "<p>成績簿を確認してください。</p>", now - 5 * DAY),
        notice("a5", 5, "第3回レポートを公開しました", "<p>締切は課題のページを確認してください。</p>", lecture(12))
    ];

    // 信号処理だけ詳しく、ほかの講義は短く書く
    const plans = [
        ["中間試験 40%、期末試験 60%。", "静電場、定常電流、磁場、電磁誘導、マクスウェル方程式、電磁波"],
        ["小テスト 30%、期末試験 70%。", "固有値、対角化、二次形式、ジョルダン標準形、内積空間"],
        ["演習 30%、期末試験 70%。", "過渡現象、交流回路、共振回路、二端子対回路、三相交流"],
        ["演習課題（6回）100%。", "ポインタ、構造体、ファイル入出力、リスト、探索、整列"], [],
        ["中間レポート 30%、期末試験 70%。", "確率変数、中心極限定理、推定、検定、回帰"],
        ["実験レポート（4回）100%。欠席は補講で補う。", "ガイダンス、オペアンプ、ディジタル回路、マイコン、モータ"],
        ["Presentation 40%, Reports 30%, Participation 30%.", "Introductions、Presentation、Discussion、Debate、Review"]
    ];
    const syllabusOf = no => no === 5 ? syllabus : {
        path: `${year}/08_${year}.html`,
        facts: [["単位", "2"], ["開講", `${term}学期 ${courses[no - 1].slot[0]}曜日 ${courses[no - 1].slot[1]}時限`], ["担当教員", courses[no - 1].teacher], ["授業形態", { 4: "演習", 7: "実験" }[no] ?? "講義"]],
        sections: [["成績評価の方法と基準", plans[no - 1][0]], ["授業の内容", plans[no - 1][1].split("、").map((text, k) => `${k + 1}. ${text}`).join("\n")]]
    };
    const syllabus = {
        path: `${year}/08_${year}.html`,
        facts: [["単位", "2"], ["開講", `${term}学期 木曜日 2時限`], ["担当教員", "佐藤 花子"], ["必修・選択", "選択必修"], ["授業形態", "講義"]],
        sections: [
            ["成績評価の方法と基準", "レポート（3回）40%、期末試験 60%。合計60点以上を合格とする。"],
            ["授業の内容", "1. 信号とシステム\n2. フーリエ級数\n3. フーリエ変換\n4. 標本化定理\n5. 高速フーリエ変換\n6. ディジタルフィルタ"],
            ["本授業の目的", "信号を周波数で捉える考え方を身につけ、ディジタルフィルタを設計できるようになる。"]
        ]
    };
    const memo = (key, no, text, when, more = {}) => ({ id: key, courseId: id(no), courseName: courses[no - 1].title, text, createdAt: when * 1000, updatedAt: when * 1000, ...more });
    const memos = [
        memo("m1", 5, "第12回 窓関数の選び方\n・漏れを減らすならハン窓\n・周波数の近い成分を分けるなら矩形窓\n期末に出ると言っていた", lecture(12) + 2 * HOUR, { session: 12 }),
        memo("m2", 7, "実験2の持ち物\n関数電卓、グラフ用紙、USBメモリ", now - 25 * HOUR),
        memo("m3", 8, "Unit 6 の発表は3人で5分", now - 6 * DAY)
    ];
    return { memos, year, term, now, courses, assignments, contents, announcements, syllabi: courses.map((course, k) => [course.id, syllabusOf(k + 1)]) };
})();
