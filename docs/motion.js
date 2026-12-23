/* 本文に置いた窓が見えた時の、1 回きりの動き。どれも本物の画面を動かし、最後はそのまま触れる状態で終わる。
   窓の中を押すかキーを打つと、その場で止める。 */
(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate) return;
    const wait = ms => new Promise(done => setTimeout(done, ms));
    const STOP = new Error("止めた");
    const ARC = "cubic-bezier(.6,0,.2,1)", DROP = "cubic-bezier(.35,0,.15,1)";
    const element = (tag, name, ...children) => { const made = document.createElement(tag); made.className = name; made.append(...children); return made; };

    /** 窓の中で動く矢印。target まで動いて押す */
    function cursor(slot, signal) {
        const ghost = element("div", "ghost");
        ghost.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26"><path d="M5 3v17l4.6-4.2 2.9 6.6 3.2-1.4-2.9-6.4 6.2-.4Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        let at = { x: slot.clientWidth * .82, y: slot.clientHeight + 20 };
        slot.append(ghost);
        signal.addEventListener("abort", () => ghost.remove());
        const check = () => { if (signal.aborted) throw STOP; };
        return {
            async to(target, press = true) {
                const area = slot.getBoundingClientRect(), rect = target.getBoundingClientRect();
                const next = { x: rect.left - area.left + Math.min(rect.width / 2, 60), y: rect.top - area.top + rect.height / 2 };
                // 狭い画面では、押す物が窓の外に隠れていることがある
                const shown = next.y > 0 && next.y < area.height && next.x < area.width;
                ghost.style.opacity = shown ? 1 : 0;
                if (shown) {
                    const far = Math.hypot(next.x - at.x, next.y - at.y);
                    await ghost.animate([{ transform: `translate(${at.x}px, ${at.y}px)` }, { transform: `translate(${next.x}px, ${next.y}px)` }], { duration: 380 + Math.min(520, far), easing: DROP, fill: "forwards" }).finished;
                    at = next;
                }
                check();
                if (!press) return;
                ghost.classList.remove("is-down");
                void ghost.offsetWidth;
                ghost.classList.add("is-down");
                await wait(130);
                check();
            },
            async rest(ms) { await wait(ms); check(); },
            async leave() {
                await ghost.animate({ opacity: 0 }, { duration: 350, fill: "forwards" }).finished;
                ghost.remove();
            }
        };
    }

    const seen = (box, selector) => [...box.querySelectorAll(selector)].filter(item => item.getClientRects().length); // 裏のタブの物を除く
    const named = (box, text) => seen(box, "button").find(button => button.textContent.trim() === text);
    const row = (slot, text) => seen(slot, ".cs-reader-row").find(item => item.textContent.includes(text));
    /** 拡張が入力欄へカーソルを移しても、ページやスマホのキーボードを動かさない */
    const quiet = run => {
        const { focus } = HTMLElement.prototype;
        HTMLElement.prototype.focus = function () {};
        try { run(); } finally { HTMLElement.prototype.focus = focus; }
    };
    /** 右側に出た内容を、上から順に置く */
    const deal = slot => [...slot.querySelectorAll(".cs-reader-detail > *, .cs-syllabus > *")].forEach((part, index) => part.animate([{ opacity: 0, transform: "translateY(22px)" }, { opacity: 1, transform: "none" }], { duration: 480, delay: index * 65, easing: DROP, fill: "backwards" }));
    /** 並びが変わる操作をして、残った行を前の位置から滑らせる */
    const slide = async (list, key, run, hand) => {
        const before = new Map(list().map(item => [key(item), item.getBoundingClientRect().top]));
        run();
        for (let i = 0; i < 16 && list().length === before.size; i++) await hand.rest(40);
        list().forEach((item, index) => {
            const old = before.get(key(item)), now = item.getBoundingClientRect().top;
            item.animate(old === undefined ? [{ opacity: 0, transform: "translateY(-18px)" }, { opacity: 1, transform: "none" }] : [{ transform: `translateY(${old - now}px)` }, { transform: "none" }], { duration: 520, delay: index * 22, easing: DROP, fill: "backwards" });
        });
    };
    /** 狭い画面では、一覧へ戻ってから次を選ぶ */
    const back = async (slot, hand) => {
        const button = seen(slot, ".cs-reader-back")[0];
        if (!button) return;
        await hand.to(button);
        quiet(() => button.click());
        await hand.rest(250);
    };
    const open = async (slot, hand, text) => { if (!row(slot, text)) await back(slot, hand); await hand.to(row(slot, text)); quiet(() => row(slot, text).click()); await hand.rest(60); deal(slot); };

    const acts = {
        /** 返却された課題を開いて、点数とコメントを読む */
        async tasks(slot, signal) {
            const hand = cursor(slot, signal);
            for (const text of ["第1回レポート", "第2回レポート"]) { await open(slot, hand, text); await hand.rest(1100); }
            await hand.leave();
        },

        /** お知らせを読んで、アーカイブへ片付ける */
        async notice(slot, signal) {
            const hand = cursor(slot, signal), list = () => seen(slot, ".cs-reader-row"), title = item => item.querySelector(".cs-reader-title").textContent.trim();
            for (const text of ["次回の教室変更", "実験の持ち物"]) {
                await open(slot, hand, text);
                await hand.rest(800);
                const button = named(seen(slot, ".cs-reader-detail")[0], "アーカイブ"), bar = seen(slot, ".cs-reader .cs-explorer-bar")[0], box = named(bar, "アーカイブ") ?? bar;
                await hand.to(button);
                const own = slot.getBoundingClientRect(), item = row(slot, text) ?? seen(slot, ".cs-reader-detail h3")[0], from = item.getBoundingClientRect(), to = box.getBoundingClientRect(), copy = item.cloneNode(true);
                const flight = element("div", "sheet cs-reader-list", copy);
                Object.assign(flight.style, { width: `${from.width}px`, transformOrigin: "0 0", overflow: "hidden" });
                slot.append(flight);
                signal.addEventListener("abort", () => flight.remove());
                const at = (x, y) => `translate(${x - own.left}px, ${y - own.top}px)`;
                const gone = flight.animate([{ transform: at(from.left, from.top) }, { transform: `${at((from.left + to.left) / 2, from.top - 30)} rotate(-5deg) scale(.7)`, offset: .45 }, { transform: `${at(to.left, to.top)} scale(.16)`, opacity: .3 }], { duration: 820, easing: ARC, fill: "forwards" }).finished.then(() => { flight.remove(); box.animate([{ transform: "none" }, { transform: "scale(1.16)" }, { transform: "none" }], 340); });
                await slide(list, title, () => quiet(() => button.click()), hand);
                await gone;
                await hand.rest(300);
            }
            await hand.leave();
        },

        /** 新しいメモを書く。打った文字はそのまま左の一覧にも出る */
        async memo(slot, signal) {
            const hand = cursor(slot, signal), list = () => [...slot.querySelectorAll(".cs-reader-row")], area = () => slot.querySelector(".cs-memo-text");
            await hand.to(named(slot, "新しいメモ"));
            await slide(list, item => item.querySelector(".cs-reader-title").textContent, () => quiet(() => named(slot, "新しいメモ").click()), hand);
            const course = slot.querySelector(".cs-memo-course");
            await hand.to(course);
            course.value = [...course.options].find(option => option.text.includes("電気回路論")).value;
            course.dispatchEvent(new Event("change", { bubbles: true }));
            await hand.to(area());
            for (const letter of "課題4でわからない所\n・共振の鋭さQの求め方\n・(3)は火曜に質問する") {
                area().value += letter;
                area().dispatchEvent(new Event("input", { bubbles: true }));
                await hand.rest(letter === "\n" ? 320 : 62);
            }
            await hand.rest(700);
            await hand.leave();
        },

        /** 講義を順に開く */
        async syllabus(slot, signal) {
            const hand = cursor(slot, signal);
            for (const text of ["プログラミング及び演習", "確率・統計", "信号処理"]) { await open(slot, hand, text); await hand.rest(950); }
            await hand.leave();
        },

        /** ログインして同期すると、締切がカレンダーへ飛んでいく */
        async sync(slot, signal) {
            const hand = cursor(slot, signal), appear = async text => { for (let i = 0; i < 60; i++) { const button = named(slot, text); if (button && !button.disabled) return button; await hand.rest(60); } throw STOP; };
            const login = named(slot, "Googleでログイン");
            if (login) { await hand.to(login); login.click(); }
            const button = await appear("今すぐ同期");
            await hand.rest(350);
            await hand.to(button);
            button.click();
            await hand.rest(900);
            await hand.leave();
        },

        /** 棒が伸び、数字が数え上がる */
        async rate(slot, signal) {
            const total = slot.querySelector(".cs-rate-total strong"), goal = parseInt(total.textContent), hand = cursor(slot, signal);
            signal.addEventListener("abort", () => { if (/^\d+%$/.test(total.textContent)) total.textContent = `${goal}%`; });
            const grow = () => slot.querySelectorAll(".cs-rate-bar > span").forEach(bar => bar.animate([{ transform: "scaleX(0)", transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }], { duration: 1000, easing: DROP }));
            grow();
            for (let i = 0; i <= 24; i++) { total.textContent = `${Math.round(goal * (1 - (1 - i / 24) ** 3))}%`; await hand.rest(38); }
            for (const text of ["信号処理", "確率・統計"]) {
                await open(slot, hand, text);
                slot.querySelector(".cs-reader-detail .cs-rate-bar > span")?.animate([{ transform: "scaleX(0)", transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }], { duration: 700, easing: DROP });
                await hand.rest(800);
            }
            await hand.leave();
        },

        /** 講義のタブが、曜日と時限のコマへ飛んで時間割になる */
        async timetable(slot, signal) {
            const layer = element("div", "fly"), base = scrollY;
            document.body.append(layer);
            signal.addEventListener("abort", () => layer.remove());
            const tabs = [...document.querySelectorAll("#topnav li")], bar = document.querySelector(".top").getBoundingClientRect();
            const edge = slot.getBoundingClientRect().right - 40;
            // 狭い画面で右に隠れている曜日は、飛ばさずに置いておく
            const courses = [...slot.querySelectorAll(".cs-tt-course")].filter(course => course.getBoundingClientRect().left < edge);
            courses.forEach(course => { course.style.visibility = "hidden"; });
            slot.classList.remove("is-waiting");
            signal.addEventListener("abort", () => courses.forEach(course => { course.style.visibility = ""; }));
            await Promise.all(courses.map(async (course, index) => {
                const id = course.querySelector("a").href.split("/").pop();
                const tab = tabs.find(item => item.querySelector("a").href.endsWith(id));
                const cell = course.closest("td").getBoundingClientRect(), color = getComputedStyle(course.closest("td"));
                let from = tab.getBoundingClientRect();
                // 狭い画面ではタブが上に流れているので、帯の下から出す
                if (from.bottom < bar.bottom || from.left > innerWidth) from = { left: 16 + index * (innerWidth - 110) / courses.length, top: bar.bottom - 34, width: 90, height: 30 };
                const pill = element("div", "pill", tab.querySelector("a").firstChild.textContent), path = element("div", "fly-path", pill);
                const paint = getComputedStyle(tab), inner = getComputedStyle(course);
                const fill = [inner, color].map(style => style.backgroundColor).find(value => !/, 0\)$|transparent/.test(value)) ?? "transparent";
                Object.assign(path.style, { left: `${cell.left}px`, top: `${cell.top + base}px` });
                layer.append(path);
                const timing = { duration: 1050, delay: index * 95, fill: "both" };
                path.animate([{ transform: `translateX(${from.left - cell.left}px)` }, { transform: "none" }], { ...timing, easing: ARC });
                tab.animate([{ transform: "none" }, { transform: "scale(.86)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: 460, delay: timing.delay, easing: "ease-out" });
                await pill.animate([
                    { transform: `translateY(${from.top - cell.top}px)`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "15px", backgroundColor: paint.backgroundColor, opacity: 1 },
                    { transform: `translateY(${(from.top - cell.top) * .55 + 20}px) rotate(${index % 2 ? 4 : -4}deg)`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "15px", backgroundColor: paint.backgroundColor, offset: .42 },
                    { transform: "translateY(0) rotate(0)", width: `${cell.width}px`, height: `${cell.height}px`, borderRadius: "0px", backgroundColor: fill === "transparent" ? paint.backgroundColor : fill, opacity: 1 }
                ], { ...timing, easing: DROP }).finished;
                if (signal.aborted) return;
                course.style.visibility = "";
                course.animate([{ opacity: 0 }, { opacity: 1 }], 260);
                await pill.animate({ opacity: 0 }, { duration: 260, fill: "forwards" }).finished;
                path.remove();
            }));
            layer.remove();
        },

        /** 矢印が背景や角を選び、壁紙の見本がその場で着替える */
        async image(slot, signal) {
            const hand = cursor(slot, signal), covers = new Set();
            signal.addEventListener("abort", () => covers.forEach(cover => cover.remove()));
            const pick = text => [...slot.querySelectorAll(".cs-tt-editor button")].find(button => (button.title || button.textContent.trim()) === text);
            const change = async text => {
                await hand.to(pick(text));
                const canvas = slot.querySelector("canvas"), holder = canvas.parentElement;
                const cover = document.createElement("canvas");
                cover.className = "before";
                cover.width = canvas.width / 2; cover.height = canvas.height / 2;
                cover.getContext("2d").drawImage(canvas, 0, 0, cover.width, cover.height);
                if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
                const style = getComputedStyle(canvas);
                Object.assign(cover.style, { left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px`, width: `${canvas.offsetWidth}px`, height: `${canvas.offsetHeight}px`, border: style.border, borderRadius: style.borderRadius, boxSizing: "border-box" });
                holder.append(cover);
                covers.add(cover);
                pick(text).click();
                await hand.rest(140);
                await cover.animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(100% 0 0 0)" }], { duration: 620, easing: ARC, fill: "forwards" }).finished;
                cover.remove();
                covers.delete(cover);
                await hand.rest(420);
            };
            for (const text of ["黒", "四角", "深緑", "大", "水色", "丸く"]) await change(text);
            await hand.leave();
        },

        /** 散らばったスライドが授業の回に収まり、選んだ回が束になる */
        async binder(slot, signal) {
            const list = slot.querySelector(".cs-binder-list"), area = slot.getBoundingClientRect(), sheets = new Set();
            signal.addEventListener("abort", () => { sheets.forEach(sheet => sheet.remove()); });
            const sheet = no => {
                const image = element("img", "sheet");
                image.src = `demo/shots/slide${no}.webp`;
                image.alt = "";
                slot.append(image);
                sheets.add(image);
                return image;
            };
            const rowOf = no => [...slot.querySelectorAll(`[data-no="${no}"] li`)].find(row => row.textContent.includes("スライド"));
            const place = target => { const rect = target.getBoundingClientRect(), own = slot.getBoundingClientRect(); return { x: rect.left - own.left, y: rect.top - own.top, width: rect.width }; };
            const top = list.getBoundingClientRect().top - area.top;
            const shown = Array.from({ length: 12 }, (_, i) => i + 1).filter(no => { const row = rowOf(no); if (!row) return false; const { y } = place(row); return y > top && y < area.height - 20; });
            const wide = area.width;
            await Promise.all(shown.map(async (no, index) => {
                const image = sheet(no), row = rowOf(no), to = place(row.querySelector(".cs-binder-title")), turn = (index * 37 % 23) - 11;
                const x = wide * (.3 + .56 * (index * 5 % 7) / 7) - 60, y = 40 + index * 53 % 150;
                await image.decode().catch(() => {});
                row.style.visibility = "hidden";
                signal.addEventListener("abort", () => { row.style.visibility = ""; });
                await image.animate([
                    { transform: `translate(${x}px, ${y - 90}px) rotate(${turn * 2}deg)`, opacity: 0, easing: "cubic-bezier(.2,.7,.3,1)" },
                    { transform: `translate(${x}px, ${y}px) rotate(${turn}deg)`, opacity: 1, offset: .32, easing: "linear" },
                    { transform: `translate(${x}px, ${y + 4}px) rotate(${turn}deg)`, opacity: 1, offset: .5, easing: ARC },
                    { transform: `translate(${to.x - 56}px, ${to.y - 38}px) rotate(0) scale(.14)`, opacity: 1, offset: .96 },
                    { transform: `translate(${to.x - 56}px, ${to.y - 38}px) rotate(0) scale(.12)`, opacity: 0 }
                ], { duration: 1700, delay: index * 90, fill: "both" }).finished;
                image.remove();
                sheets.delete(image);
                row.style.visibility = "";
                row.animate([{ opacity: 0, transform: "translateX(-6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" });
            }));
            if (signal.aborted) throw STOP;

            const hand = cursor(slot, signal), book = [];
            const at = () => ({ x: wide - 132 * 1.5 - Math.min(110, wide * .08), y: slot.clientHeight - 190 });
            for (const no of shown.slice(0, 3)) {
                const box = slot.querySelector(`[data-no="${no}"] input[type=checkbox]`);
                await hand.to(box);
                box.click();
                const image = sheet(no), from = place(rowOf(no).querySelector(".cs-binder-title")), to = at(), k = book.length;
                book.push(image);
                image.style.transformOrigin = "0 0";
                image.animate([
                    { transform: `translate(${from.x}px, ${from.y}px) scale(.12)`, opacity: 0 },
                    { transform: `translate(${(from.x + to.x) / 2}px, ${(from.y + to.y) / 2 - 40}px) rotate(-6deg) scale(1)`, opacity: 1, offset: .5 },
                    { transform: `translate(${to.x + k * 9}px, ${to.y + k * 7}px) rotate(${[-5, 3, 7][k]}deg) scale(1.5)`, opacity: 1 }
                ], { duration: 900, easing: DROP, fill: "forwards" });
                await hand.rest(260);
            }
            const bindButton = [...slot.querySelectorAll("button")].find(button => button.textContent.includes("PDFに綴じる"));
            await hand.to(bindButton, false);
            // 端をそろえて 1 冊にし、ボタンへ吸い込む
            const to = at(), end = place(bindButton);
            await Promise.all(book.map((image, k) => image.animate({ transform: `translate(${to.x + k * 3}px, ${to.y + k * 3}px) rotate(0) scale(1.5)` }, { duration: 420, easing: ARC, fill: "forwards" }).finished));
            await hand.rest(380);
            await Promise.all(book.map((image, k) => image.animate([{ offset: 1, transform: `translate(${end.x + 30}px, ${end.y + 4}px) scale(.12)`, opacity: .2 }], { duration: 620, delay: (2 - k) * 40, easing: ARC, fill: "forwards" }).finished));
            book.forEach(image => image.remove());
            bindButton.animate([{ transform: "none" }, { transform: "scale(1.12)" }, { transform: "none" }], { duration: 380, easing: "ease-out" });
            await hand.leave();
        },

        /** 検索の文字を打つと、全講義の資料がその場で絞られる */
        async explorer(slot, signal) {
            const hand = cursor(slot, signal), box = slot.querySelector(".cs-explorer-main input");
            const rows = () => [...slot.querySelectorAll(".cs-explorer-main .cs-explorer-row")];
            await hand.to(box);
            for (const text of ["回", "回路"]) {
                const before = new Map(rows().map(row => [row.dataset.key, row.getBoundingClientRect().top]));
                box.value = text;
                box.dispatchEvent(new Event("input", { bubbles: true }));
                for (let i = 0; i < 12 && rows().length === before.size; i++) await hand.rest(50);
                rows().slice(0, 14).forEach((row, index) => {
                    const old = before.get(row.dataset.key), now = row.getBoundingClientRect().top;
                    row.animate(old === undefined ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${old - now}px)` }, { transform: "none" }], { duration: 620, delay: index * 28, easing: DROP, fill: "backwards" });
                });
                await hand.rest(560);
            }
            // スペースキーで中身を見て、まとめて選ぶ
            const list = slot.querySelector(".cs-explorer-list"), key = (name, more) => quiet(() => list.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...more })));
            const file = rows().find(item => item.textContent.includes(".pdf")).querySelector(".cs-explorer-label");
            await hand.to(file);
            quiet(() => file.click());
            await hand.rest(260);
            key(" ");
            await hand.rest(200);
            slot.querySelector(".cs-explorer-preview")?.animate([{ opacity: 0, transform: "scale(.86)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: DROP });
            await hand.rest(1100);
            key("ArrowDown");
            await hand.rest(1300);
            key(" ");
            await hand.rest(350);
            box.value = "";
            box.dispatchEvent(new Event("input", { bubbles: true }));
            await hand.rest(600);
            // まだ保存していない資料が、保存のボタンに集まる
            const place = named(slot, "この講義");
            await hand.to(place);
            quiet(() => place.click());
            await hand.rest(300);
            for (const caret of rows().filter(item => !/\.pdf/.test(item.textContent) && item.getAttribute("aria-expanded") === "false").reverse()) { caret.querySelector(".cs-explorer-caret")?.click(); await hand.rest(60); }
            rows().forEach((item, index) => item.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: index * 24, easing: DROP, fill: "backwards" }));
            await hand.rest(900);
            const unsaved = slot.querySelector(".cs-explorer-unsaved"), own = slot.getBoundingClientRect(), flying = new Set();
            signal.addEventListener("abort", () => flying.forEach(sheet => sheet.remove()));
            await hand.to(unsaved, false);
            const end = unsaved.getBoundingClientRect();
            await Promise.all([9, 10, 11, 12].map(async (no, index) => {
                const from = (rows().find(item => item.textContent.includes(`第${no}回`)) ?? list).getBoundingClientRect(), sheet = element("img", "sheet");
                sheet.src = `demo/shots/slide${no}.webp`;
                sheet.alt = "";
                flying.add(sheet);
                await sheet.decode().catch(() => {});
                if (signal.aborted) return;
                slot.append(sheet);
                const x = from.left - own.left, y = Math.min(from.top - own.top, slot.clientHeight - 60), toX = end.left - own.left + 40, toY = end.top - own.top;
                await sheet.animate([
                    { transform: `translate(${x}px, ${y}px) scale(.12)`, opacity: 0 },
                    { transform: `translate(${(x + toX) / 2 + index * 46 - 70}px, ${slot.clientHeight * .42}px) rotate(${index * 7 - 10}deg) scale(1.15)`, opacity: 1, offset: .42, easing: ARC },
                    { transform: `translate(${toX}px, ${toY}px) scale(.1)`, opacity: .4 }
                ], { duration: 1500, delay: index * 150, easing: DROP, fill: "both" }).finished;
                sheet.remove();
            }));
            unsaved.animate([{ transform: "none" }, { transform: "scale(1.12)" }, { transform: "none" }], { duration: 380, easing: "ease-out" });
            await hand.rest(400);
            await hand.leave();
        }
    };

    /** 時間割が形を変えながら 5 つの画面へ順に流れ込む */
    window.CNU_POUR = true;
    const devices = document.querySelector("#sizes");
    devices.addEventListener("cnu-live", () => {
        const screens = [...devices.querySelectorAll(".frame > canvas")];
        const finish = () => { devices.classList.remove("is-pouring"); screens.forEach(screen => screen.classList.add("is-drawn")); };
        const place = item => { const own = devices.getBoundingClientRect(), { left, top, width, height } = item.getBoundingClientRect(); return { left: `${left - own.left + devices.scrollLeft}px`, top: `${top - own.top}px`, width: `${width}px`, height: `${height}px`, borderRadius: getComputedStyle(item).borderRadius }; };
        const copy = screen => { const made = document.createElement("canvas"); made.width = screen.width; made.height = screen.height; if (screen.width) made.getContext("2d").drawImage(screen, 0, 0); return made; };
        const pour = async () => {
            let from = { ...place(screens[0]), top: "-160px", width: "150px", height: "96px" };
            for (const [index, screen] of screens.entries()) {
                const to = place(screen), box = element("div", "pour"), old = copy(screens[Math.max(0, index - 1)]), next = copy(screen);
                Object.assign(box.style, to);
                box.append(old, next);
                devices.append(box);
                next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: 160, fill: "both" });
                await box.animate([{ ...from, opacity: index ? 1 : 0 }, { ...to, opacity: 1 }], { duration: 640, easing: ARC, fill: "both" }).finished;
                screen.classList.add("is-drawn");
                box.remove();
                screen.closest(".frame").animate([{ transform: "none" }, { transform: "translateY(5px)" }, { transform: "none" }], { duration: 300, easing: "ease-out" });
                from = to;
            }
        };
        const look = () => {
            const { top, bottom } = devices.getBoundingClientRect();
            if (bottom < 0) { removeEventListener("scroll", look); return finish(); }
            if (top > innerHeight * .6) return;
            removeEventListener("scroll", look);
            pour().catch(error => console.warn(error)).finally(finish);
        };
        addEventListener("scroll", look, { passive: true });
        look();
    }, { once: true });
    window.CNU_CURSOR = cursor;

    for (const slot of document.querySelectorAll(".window[data-open]")) slot.addEventListener("cnu-live", () => {
        const act = acts[slot.dataset.open], control = new AbortController();
        const ready = () => { const { top, bottom } = slot.getBoundingClientRect(); return top < innerHeight * .5 && bottom > innerHeight * .35; };
        const passed = () => slot.getBoundingClientRect().bottom < 0;
        if (slot.dataset.open === "timetable" && slot.getBoundingClientRect().top > innerHeight * .5) slot.classList.add("is-waiting");
        const stop = () => { slot.classList.remove("is-waiting"); control.abort(); };
        const touched = event => { if (event.isTrusted) stop(); };
        for (const name of ["pointerdown", "keydown"]) slot.addEventListener(name, touched, { capture: true });
        const look = () => {
            if (control.signal.aborted || passed()) { removeEventListener("scroll", look); slot.classList.remove("is-waiting"); return; }
            if (!ready()) return;
            removeEventListener("scroll", look);
            act(slot, control.signal).catch(error => { if (error !== STOP) console.warn(error); }).finally(stop);
        };
        addEventListener("scroll", look, { passive: true });
        look();
    });
})();
