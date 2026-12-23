/* LP の動き。ここで動く課題一覧や窓は、公開しているものと同じ拡張（demo/ext/content_script.js）が作る。 */
(() => {
    const root = document.documentElement, $ = selector => document.querySelector(selector);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const wait = ms => new Promise(done => setTimeout(done, ms));
    const until = async (test, limit = 8000) => {
        for (const end = Date.now() + limit; Date.now() < end; await wait(40)) { const found = test(); if (found) return found; }
        throw new Error("拡張の画面が開きませんでした");
    };
    const make = (tag, attributes, ...children) => {
        const element = document.createElement(tag);
        for (const name in attributes) element.setAttribute(name, attributes[name]);
        element.append(...children);
        return element;
    };

    // ---- TACT の側：講義のタブ。拡張はここから講義を読み取る ----
    for (const { id, title, name, slot } of CNU_DEMO.courses) {
        const href = `https://tact.ac.thers.ac.jp/portal/site/${id}`;
        $("#topnav").append(make("li", { class: "Mrphs-sitesNav__menuitem" }, make("a", { class: "link-container", href, title }, name, make("small", {}, slot))));
        const box = make("div", { class: "fav-title" });
        box.append("\n", make("a", { href, title }, title)); // 拡張は 2 番目の子を見る
        $("#demoSites").append(make("li", { class: "fav-sites-entry" }, make("button", { class: "site-favorite-btn", "data-site-id": id }), box));
    }
    document.body.append(make("script", { src: "demo/ext/content_script.js" }));

    // ---- 課題の一覧。講義のタブからカードが飛んできて、締切の順に収まる ----
    const panel = $("#panel"), fly = $("#subSakai"), power = $("#power");
    const cards = () => [...panel.querySelectorAll(".cs-entry-course")];
    const tabOf = card => [...document.querySelectorAll("#topnav a")].find(link => card.querySelector(".cs-course-name")?.getAttribute("href")?.split("/").pop() === link.href.split("/").pop())?.parentElement;
    let turn = 0;

    async function gather(back) {
        const run = ++turn, area = panel.getBoundingClientRect();
        fly.replaceChildren();
        fly.dataset.csTheme = root.classList.contains("sakaiUserTheme-dark") ? "dark" : "light";
        cards().forEach(card => { card.style.visibility = ""; });
        const seen = cards().filter(card => card.getBoundingClientRect().top < area.bottom - 30);
        if (still.matches || area.bottom < 0 || area.top > innerHeight) return;
        await Promise.all(seen.map(async (card, index) => {
            const tab = tabOf(card), to = card.getBoundingClientRect(), from = (tab ?? panel).getBoundingClientRect();
            const size = Math.min(1, from.width / to.width), x = from.left - to.left, y = from.top - to.top;
            // 横と縦を別の要素で動かすと、弧を描いて飛ぶ
            const copy = card.cloneNode(true), path = make("div", { class: "fly-path" }, copy);
            Object.assign(path.style, { left: `${to.left}px`, top: `${to.top + scrollY}px`, width: `${to.width}px`, height: `${to.height}px`, clipPath: to.bottom > area.bottom ? `inset(-900px -2000px ${to.bottom - area.bottom}px -2000px)` : "" });
            fly.append(path);
            card.style.visibility = "hidden";
            const timing = { duration: back ? 700 : 1150, delay: index * (back ? 50 : 130), fill: "both", direction: back ? "reverse" : "normal" };
            path.animate([{ transform: `translateX(${x}px)` }, { transform: "none" }], { ...timing, easing: "cubic-bezier(.6,0,.2,1)" });
            const lean = Math.sign(x || 1) * 9;
            const flight = copy.animate([
                { transform: `perspective(900px) translateY(${y}px) scale(${size})`, opacity: 0, easing: "cubic-bezier(.3,0,.5,1)" },
                { transform: `perspective(900px) translateY(${y + 58}px) rotateX(-18deg) rotateZ(${lean * .4}deg) scale(${size * 1.04})`, opacity: 1, offset: .24, easing: "cubic-bezier(.5,0,.3,1)" },
                { transform: `perspective(900px) translateY(-10px) rotateX(10deg) rotateZ(${-lean * .3}deg) scale(1.04)`, opacity: 1, offset: .78, easing: "cubic-bezier(.3,0,.2,1)" },
                { transform: "perspective(900px)", opacity: 1 }
            ], timing);
            tab?.animate([{ transform: "none" }, { transform: "scale(.88)" }, { transform: "scale(1.07)" }, { transform: "none" }], { duration: 460, delay: back ? timing.delay + 520 : timing.delay, easing: "ease-out" });
            await flight.finished;
            if (run === turn && !back) { card.style.visibility = ""; path.remove(); }
        }));
        if (run !== turn) return;
        fly.replaceChildren();
        cards().forEach(card => { card.style.visibility = ""; });
    }
    async function setPower(on) {
        power.setAttribute("aria-checked", String(on));
        if (on) {
            root.classList.remove("cnu-off");
            await gather(false);
        } else {
            const flying = gather(true);
            root.classList.add("cnu-off");
            await flying;
        }
    }
    power.addEventListener("click", () => void setPower(power.getAttribute("aria-checked") !== "true"));

    // ---- 拡張の窓を、本文の中に開く ----
    const press = async selector => (await until(() => $(selector))).click();
    const tool = async name => (await until(() => [...document.querySelectorAll(".cs-custom-tab a")].find(link => link.textContent.includes(name)))).click();
    const button = (box, text) => until(() => [...box.querySelectorAll("button")].find(item => item.textContent.trim() === text));
    const open = {
        timetable: () => press(".cs-schedule-btn"),
        image: () => press(".cs-schedule-btn"),
        binder: () => tool("バインダー"),
        explorer: () => tool("エクスプローラー"),
        tasks: () => tool("エクスプローラー"), notice: () => tool("エクスプローラー"),
        memo: () => tool("メモ"), syllabus: () => tool("シラバス"),
        sync: () => press(".cs-favorite-btn"), rate: () => press(".cs-submission-tracker-btn")
    };
    const rows = box => until(() => box.querySelector(".cs-reader-row"));
    const fill = {
        timetable: box => until(() => box.querySelector("td, .cs-tt-cell, .cs-tt-grid > *")),
        image: async box => { (await button(box, "画像で保存・編集")).click(); await until(() => box.querySelector("canvas")); },
        binder: async box => {
            const course = await until(() => box.querySelector("select")), own = CNU_DEMO.courses[4].id;
            if (course.value !== own) { course.value = own; course.dispatchEvent(new Event("change", { bubbles: true })); }
            await until(() => box.querySelector(".cs-binder-session"));
            box.querySelector(".cs-binder-list").scrollTop = 0; // 第1回から見せる
        },
        explorer: async box => { (await button(box, "最近の更新")).click(); await wait(600); },
        tasks: async box => { (await until(() => box.querySelector("[data-tab=assignments]"))).click(); await rows(box); },
        notice: async box => { (await until(() => box.querySelector("[data-tab=announcements]"))).click(); await rows(box); },
        memo: rows, syllabus: rows, rate: rows,
        sync: box => button(box, "Googleでログイン")
    };
    let landing; // 次に開く窓を置く場所
    new MutationObserver(changes => {
        if (!landing) return;
        for (const { addedNodes } of changes) for (const node of addedNodes) if (node.matches?.(".cs-tact-overlay, .cs-sync-modal")) {
            landing.append(node);
            landing = undefined;
            return;
        }
    }).observe(document.body, { childList: true });

    let queue = Promise.resolve();
    const mount = slot => queue = queue.then(async () => {
        const kind = slot.dataset.open, { focus } = HTMLElement.prototype;
        HTMLElement.prototype.focus = function () {}; // 開いた窓へページが動いていくのを防ぐ
        try {
            landing = slot;
            await open[kind]();
            const box = await until(() => slot.querySelector(".cs-tact-overlay, .cs-sync-modal"));
            await fill[kind](box);
            slot.querySelector(":scope > img")?.remove();
            slot.classList.add("is-live");
            slot.dispatchEvent(new Event("cnu-live"));
        } catch (error) {
            console.warn(error); // 画像のまま残す
            slot.querySelector(".cs-tact-overlay, .cs-sync-modal")?.remove();
        } finally {
            landing = undefined;
            HTMLElement.prototype.focus = focus;
        }
    });
    const near = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
        if (!isIntersecting) return;
        near.unobserve(target);
        mount(target);
    }), { rootMargin: "900px 0px" });

    // 右上のボタンは、その機能の節へ動かす
    const goes = { ".cs-favorite-btn": "#calendar", ".cs-schedule-btn": "#timetable", ".cs-submission-tracker-btn": "#rate", ".cs-minisakai-btn": "#panel" };
    document.addEventListener("click", event => {
        if (!event.isTrusted) return;
        const name = Object.keys(goes).find(selector => event.target.closest(`#mastLogin ${selector}`));
        if (!name) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (name !== ".cs-minisakai-btn") return $(goes[name]).scrollIntoView();
        if (root.scrollWidth > 860) scrollTo({ top: 0 }); else panel.scrollIntoView({ block: "center" });
        if (scrollY < 200) gather(false);
    }, true);

    // ---- 時間割の画像。見えない所にもう 1 つ開いた編集画面で 5 つの大きさを描き、選んだ見た目をそのまま映す ----
    const source = $("#sizeSource"), devices = $("#sizes"), screens = [...devices.querySelectorAll("canvas")];
    const controls = box => [...box.querySelectorAll(".cs-tt-settings :is(button, input, select)")];
    async function drawSizes() {
        const size = source.querySelector(".cs-tt-output select");
        for (const screen of screens) {
            const before = source.querySelector("canvas");
            size.value = screen.dataset.size;
            size.dispatchEvent(new Event("change", { bubbles: true }));
            const picture = await until(() => { const now = source.querySelector("canvas"); return now !== before && now; });
            const cover = screen.cloneNode(), first = !screen.classList.contains("is-drawn");
            if (!first && !still.matches) {
                cover.getContext("2d").drawImage(screen, 0, 0);
                screen.after(cover);
                cover.animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(100% 0 0 0)" }], { duration: 560, easing: "cubic-bezier(.6,0,.2,1)", fill: "forwards" }).finished.then(() => cover.remove());
            }
            screen.width = Math.min(picture.width, screen.dataset.size === "wide" ? 960 : 480);
            screen.height = screen.width * picture.height / picture.width;
            const pen = screen.getContext("2d", { willReadFrequently: screen.dataset.size === "lock" });
            pen.imageSmoothingQuality = "high";
            pen.drawImage(picture, 0, 0, screen.width, screen.height);
            if (screen.dataset.size === "lock") {
                const [r, g, b] = pen.getImageData(4, 4, 1, 1).data;
                devices.style.setProperty("--clock", r + g + b > 380 ? "#252626" : "#fff");
            }
            if (!devices.classList.contains("is-pouring")) screen.classList.add("is-drawn");
        }
    }
    $(".clock").textContent = new Date().toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" });
    let redraw;
    for (const name of ["click", "input", "change"]) $(".window[data-open=image]").addEventListener(name, ({ target, currentTarget }) => {
        const control = target.closest(".cs-tt-settings :is(button, input, select)");
        if (!control || !source.classList.contains("is-live") || (name === "click") !== (control.localName === "button")) return;
        const twin = controls(source)[controls(currentTarget).indexOf(control)];
        if (name === "click") twin.click();
        else {
            if (control.type === "checkbox") twin.checked = control.checked; else twin.value = control.value;
            twin.dispatchEvent(new Event(name, { bubbles: true }));
        }
        clearTimeout(redraw);
        redraw = setTimeout(() => queue = queue.then(drawSizes).catch(error => console.warn(error)), 180);
    }, true); // 押した物は、その場で作り直されて消えることがある
    const early = new IntersectionObserver(([{ isIntersecting }]) => {
        if (!isIntersecting) return;
        early.disconnect();
        if (window.CNU_POUR) devices.classList.add("is-pouring");
        mount(source).then(drawSizes).then(() => devices.dispatchEvent(new Event("cnu-live"))).catch(error => console.warn(error));
    }, { rootMargin: "900px 0px" });

    // ---- 同期した締切が入るカレンダー ----
    const month = $("#month"), today = new Date();
    {
        const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay());
        const grid = make("div", { class: "days" }, ..."日月火水木金土".split("").map(day => make("b", {}, day)));
        for (let i = 0; i < 28; i++) {
            const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const label = make("time", {}, String(day.getDate()));
            label.className = day.toDateString() === today.toDateString() ? "is-today" : day < today ? "is-past" : "";
            grid.append(make("div", { "data-day": day.toDateString() }, label));
        }
        month.append(make("h3", {}, `${today.getFullYear()}年${today.getMonth() + 1}月`), grid);
    }
    addEventListener("cnu-synced", ({ detail }) => {
        const from = $(".window[data-open=sync]").getBoundingClientRect();
        detail.sort((a, b) => a.due - b.due).forEach(({ id, title, due }, index) => {
            const day = [...month.querySelectorAll("[data-day]")].find(cell => cell.dataset.day === new Date(due).toDateString());
            if (!day) return;
            day.querySelector(`[data-id="${id}"]`)?.remove();
            const plan = make("span", { class: "plan", "data-id": id }, `${new Date(due).toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" })}`, make("br"), title);
            day.append(plan);
            if (still.matches) return;
            const to = plan.getBoundingClientRect(), copy = plan.cloneNode(true), path = make("div", { class: "fly-path" }, copy), x = from.left + from.width / 2 - to.left, y = from.bottom - 40 - to.top;
            Object.assign(path.style, { left: `${to.left}px`, top: `${to.top + scrollY}px`, width: `${to.width}px`, height: `${to.height}px` });
            fly.append(path);
            plan.style.visibility = "hidden";
            const timing = { duration: 950, delay: index * 120, fill: "both" };
            path.animate([{ transform: `translateX(${x}px)` }, { transform: "none" }], { ...timing, easing: "cubic-bezier(.5,0,.3,1)" });
            copy.animate([{ transform: `translateY(${y}px) scale(.3)`, opacity: 0 }, { opacity: 1, offset: .2 }, { transform: `translateY(-26px) rotate(${index % 2 ? 5 : -5}deg) scale(1.25)`, offset: .72 }, { transform: "none", opacity: 1 }], { ...timing, easing: "cubic-bezier(.3,0,.3,1)" }).finished.then(() => { plan.style.visibility = ""; path.remove(); });
        });
    });

    // 拡張を切った時に見える、素の TACT のカレンダー
    $("#bareDays").append(...Array.from({ length: new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() }, (_, day) => make("li", {}, String(day + 1))));

    // ---- 夜 ----
    const dark = $("#dark");
    function setDark(on) {
        root.classList.toggle("sakaiUserTheme-dark", on);
        root.dataset.cnuTheme = on ? "dark" : "light";
        $("#miniSakai").dataset.csTheme = root.dataset.cnuTheme;
    }
    dark.addEventListener("click", async () => {
        const on = !root.classList.contains("sakaiUserTheme-dark");
        if (!document.startViewTransition || still.matches) return setDark(on);
        const { left, top, width, height } = dark.querySelector("i").getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
        const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
        const change = document.startViewTransition(() => setDark(on));
        await change.ready;
        root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 900, easing: "cubic-bezier(.45,.05,.25,1)", pseudoElement: "::view-transition-new(root)" });
    });
    // 課題一覧の「詳細設定」から変えた時も合わせる
    new MutationObserver(() => dark.setAttribute("aria-checked", String(root.classList.contains("sakaiUserTheme-dark")))).observe(root, { attributeFilter: ["class"] });

    // 拡張が窓の中の行を見える所へ寄せる時に、ページまで動かさない
    const { scrollIntoView } = Element.prototype, { focus } = HTMLElement.prototype;
    Element.prototype.scrollIntoView = function (...options) {
        const box = this.closest(".window, #panel");
        if (!box) return scrollIntoView.apply(this, options);
        for (let outer = this.parentElement; outer !== box; outer = outer.parentElement) if (outer.scrollHeight > outer.clientHeight && getComputedStyle(outer).overflowY !== "visible") {
            const own = this.getBoundingClientRect(), area = outer.getBoundingClientRect();
            outer.scrollTop += Math.min(0, own.top - area.top) || Math.max(0, own.bottom - area.bottom);
            return;
        }
    };
    HTMLElement.prototype.focus = function (options) { focus.call(this, this.closest(".window, #panel") ? { ...options, preventScroll: true } : options); };

    // 押した窓だけ、離れるまで中をスクロールできる
    for (const box of [panel, ...document.querySelectorAll(".window")]) {
        for (const name of ["pointerdown", "focusin"]) box.addEventListener(name, event => { if (event.isTrusted) box.classList.add("is-held"); });
        box.addEventListener("pointerleave", () => box.classList.remove("is-held"));
    }

    // 大きな名前が見えている間は、上の帯の名前を出さない
    new IntersectionObserver(([{ isIntersecting }]) => root.classList.toggle("at-title", isIntersecting), { rootMargin: "-60px 0px 0px" }).observe($("h1"));

    // ---- 左のメニューの現在地 ----
    const links = [...document.querySelectorAll("#toolMenu a[href^='#']")], parts = links.map(link => $(link.hash));
    const mark = make("i", { class: "here", "aria-hidden": "true" });
    $("#toolMenu ul").prepend(mark);
    const locate = () => {
        const at = scrollY + innerHeight >= document.body.scrollHeight - 4 ? parts.length - 1 : parts.findLastIndex(part => part.getBoundingClientRect().top < innerHeight * .4);
        links.forEach((link, index) => index === Math.max(0, at) ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current"));
        const link = links[Math.max(0, at)];
        Object.assign(mark.style, { transform: `translate(${link.offsetLeft}px, ${link.offsetTop}px)`, width: `${link.offsetWidth}px` });
    };
    addEventListener("scroll", locate, { passive: true });
    addEventListener("resize", locate);
    document.fonts.ready.then(locate);
    locate();

    // 講義のタブに乗せると、一覧の同じ講義の課題が浮く
    for (const tab of document.querySelectorAll("#topnav li")) for (const [name, on] of [["pointerenter", true], ["pointerleave", false]])
        tab.addEventListener(name, () => cards().forEach(card => card.classList.toggle("is-picked", on && tabOf(card) === tab)));

    until(() => $("#miniSakai .cs-entry-course") && $(".cs-custom-tab") && $(".cs-favorite-btn"), 15000).then(async () => {
        panel.append($("#miniSakai"));
        await document.fonts.ready;
        root.classList.add("ready");
        // スマホでは一覧が下にあるので、見える所まで来てから集める
        const low = () => panel.getBoundingClientRect().top > innerHeight * .6;
        if (low()) {
            root.classList.remove("cnu-off");
            const watch = () => { if (!low()) { removeEventListener("scroll", watch); if (power.getAttribute("aria-checked") === "true") gather(false); } };
            addEventListener("scroll", watch, { passive: true });
        } else await setPower(true);
        document.querySelectorAll(".window").forEach(slot => near.observe(slot));
        early.observe(devices);
    }).catch(error => console.warn(error));
})();
