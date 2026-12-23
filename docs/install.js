/* 入れ方。選んだブラウザの手順を、小さなブラウザの絵で 1 回見せる。 */
(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || !window.CNU_CURSOR;
    const STORE = "https://chromewebstore.google.com/detail/comfortable-nu/adajbdapblogpigfidemhaddanpodbij";
    const LOGO = "Image/128.png";
    const shop = (label, small) => `<div class="shop"><img src="${LOGO}" alt=""><span><b>Comfortable NU</b><small>${small}</small></span><span class="act">${label}</span></div><div class="lines"><i></i><i></i><i></i></div>`;
    const ask = (text, label) => `<div class="ask"><p>${text}</p><div><span class="act">${label}</span></div></div>`;
    const tact = { url: "tact.ac.thers.ac.jp", html: `<div class="tact-bar"><b>TACT</b>${["favoriteBtn.svg", "scheduleBtn.svg", "trackerBtn.svg", "miniSakaiBtn.png"].map(name => `<img src="demo/ext/img/${name}" alt="">`).join("")}</div><div class="tact-tabs">${"<i></i>".repeat(8)}</div><div class="tact-list">${["#e85555", "#d7aa57", "#62b665", "#62b665"].map(color => `<i style="--c:${color}"></i>`).join("")}</div>`, last: true };
    const chrome = "chromewebstore.google.com";
    const again = ["TACTを開き直す", tact, ["https://tact.ac.thers.ac.jp/portal", "TACT を開く"]];
    const BROWSERS = {
        chrome: { name: "Chrome", link: [STORE, "Chrome に追加"], steps: [
            ["ストアで「Chromeに追加」を押す", { url: chrome, html: shop("Chromeに追加", "Chrome ウェブストア") }],
            ["「拡張機能を追加」を押す", { url: chrome, html: shop("Chromeに追加", "Chrome ウェブストア") + ask("「Comfortable NU」を追加しますか？", "拡張機能を追加") }],
            again] },
        edge: { name: "Edge", link: [STORE, "Edge に追加"], steps: [
            ["Chrome ウェブストアで、他のストアからの拡張機能を許可する", { url: chrome, html: `<div class="strip">他のストアからの拡張機能を許可<span class="act">許可</span></div>` + shop("入手", "Chrome ウェブストア").replace("act", "act is-rest") }],
            ["「入手」を押して追加する", { url: chrome, html: shop("入手", "Chrome ウェブストア") }],
            again] },
        firefox: { name: "Firefox", steps: [
            ["ストアで「Firefoxへ追加」を押す", { url: "addons.mozilla.org", html: shop("Firefoxへ追加", "Firefox Browser ADD-ONS") }],
            ["「追加」を押す", { url: "addons.mozilla.org", html: shop("Firefoxへ追加", "Firefox Browser ADD-ONS") + ask("Comfortable NU を追加しますか？", "追加") }],
            again] },
        safari: { name: "Safari", link: ["comfortable-nu.user.js", "Safari に追加"], kinds: { iphone: "iPhone・iPad", mac: "Mac" }, steps: [
            ["無料の「Userscripts」を入れる", { url: "App Store", html: shop("入手", "App Store").replace("Comfortable NU", "Userscripts").replace(LOGO, "images/browsers/safari.svg") }, ["https://apps.apple.com/jp/app/userscripts/id1463298887", "App Store を開く"]],
            ["Safariの設定の<wbr>「機能拡張」で<wbr>オンにする", { url: "設定", html: `<div class="set"><div>Userscripts<span class="tick"></span></div></div>` }, { iphone: ["https://support.apple.com/ja-jp/guide/iphone/iphab0432bf6/ios", "設定の開き方（Apple）"], mac: ["https://support.apple.com/ja-jp/guide/safari/sfri32508/mac", "設定の開き方（Apple）"] }],
            ["Userscriptsを開いて<wbr>保存先のフォルダを選ぶ", { url: "Userscripts", html: `<div class="set"><div>Userscripts</div></div><div class="center"><span class="act">Set Userscripts Directory</span></div>` }, ["userscriptsurlscheme://", "Userscripts を開く"], "iphone"],
            ["「Safari に追加」を開き、<wbr>Userscriptsのボタンから<wbr>入れる", { url: "comfortable-nu.user.js", html: shop("Install", "Userscripts") }, ["comfortable-nu.user.js", "Safari に追加"]],
            again] }
    };
    const agent = navigator.userAgent;
    const mine = /Edg\//.test(agent) ? "edge" : /Firefox\//.test(agent) ? "firefox" : /Safari\//.test(agent) && !/Chrome|CriOS|Android/.test(agent) ? "safari" : "chrome";
    const $ = selector => document.querySelector(selector), wait = ms => new Promise(done => setTimeout(done, ms));
    const pick = $(".pick"), steps = $(".steps"), stage = $(".stage"), get = $(".guide .get"), kinds = $(".kinds");
    pick.innerHTML = Object.entries(BROWSERS).map(([id, { name }]) => `<button type="button" role="tab" data-id="${id}"><img src="images/browsers/${id}.svg" alt="">${name}</button>`).join("");

    // 冒頭のボタンも、見ている人のブラウザに合わせる
    const own = BROWSERS[mine].link, first = $("#getIt");
    if (own && mine !== "safari") first.textContent = own[1];
    else { first.textContent = `${BROWSERS[mine].name} での入れ方`; first.href = "#install"; }

    let control = new AbortController(), current = mine, kind = /Mac/.test(agent) && navigator.maxTouchPoints < 2 && mine === "safari" ? "mac" : "iphone";
    const listOf = id => BROWSERS[id].steps.filter(([, , , only]) => !only || only === kind);
    function draw({ url, html, last }) {
        stage.innerHTML = `<div class="bar"><img src="images/browsers/${current}.svg" alt=""><span>${url}</span>${last ? `<img src="${LOGO}" alt="">` : ""}</div><div class="scene">${html}</div>`;
        if (still) { stage.querySelector(".tick")?.classList.add("is-on"); return; }
        const pop = (item, delay, from) => item.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 480, delay, easing: "cubic-bezier(.2,.9,.3,1.25)", fill: "backwards" });
        stage.querySelectorAll(".ask").forEach(item => pop(item, 80, "translateY(-34px) scale(.92)"));
        if (!last) return;
        pop(stage.querySelector(".bar > img:last-child"), 100, "translateY(40px) scale(2)");
        stage.querySelectorAll(".tact-bar img").forEach((item, k) => pop(item, 420 + k * 110, "translateY(-30px)"));
        stage.querySelectorAll(".tact-tabs i").forEach((item, k) => item.animate([{}, { backgroundColor: ["#e85555", "#d7aa57", "#62b665", "#e5e5e5", "#62b665", "#e5e5e5"][k % 6] }], { duration: 420, delay: 760 + k * 70, fill: "forwards" }));
        stage.querySelector(".tact-list").animate([{ transform: "translateX(100%)" }, { transform: "none" }], { duration: 620, delay: 900, easing: "cubic-bezier(.25,.8,.25,1)", fill: "backwards" });
        stage.querySelectorAll(".tact-list i").forEach((item, k) => pop(item, 1250 + k * 110, "translateX(60px)"));
    }
    async function play(from = 0) {
        control.abort();
        const { signal } = control = new AbortController(), list = listOf(current);
        for (let at = from; at < list.length; at++) {
            [...steps.querySelectorAll("button")].forEach((button, k) => k === at ? button.setAttribute("aria-current", "step") : button.removeAttribute("aria-current"));
            draw(list[at][1]);
            const target = stage.querySelector(".ask .act") ?? stage.querySelector(".tick") ?? stage.querySelector(".act:not(.is-rest)");
            if (still || !target) return;
            await wait(at === from ? 500 : 800);
            if (signal.aborted) return;
            const hand = window.CNU_CURSOR(stage, signal);
            try {
                await hand.to(target);
                target.classList.add("is-on");
                target.animate([{ transform: "none" }, { transform: "scale(.93)" }, { transform: "none" }], 240);
                await hand.rest(650);
            } catch { return; } // 別の手順が選ばれた
        }
    }
    function choose(id, run = true) {
        current = id;
        pick.querySelectorAll("button").forEach(button => button.setAttribute("aria-selected", String(button.dataset.id === id)));
        const { link, kinds: choices = {} } = BROWSERS[id], list = listOf(id);
        kinds.innerHTML = Object.entries(choices).map(([name, label]) => `<button type="button" data-kind="${name}" aria-pressed="${name === kind}">${label}</button>`).join("");
        steps.innerHTML = list.map(([text, , more], k) => {
            const [url, label] = (Array.isArray(more) ? more : more?.[kind]) ?? [];
            return `<li><button type="button" data-no="${k + 1}"><span>${text}</span></button>${url ? `<a href="${url}">${label}</a>` : ""}</li>`;
        }).join("");
        get.innerHTML = link && id !== "safari" ? `<a class="store" href="${link[0]}">${link[1]}</a>` : id === "safari" ? "" : "<span>準備中</span>";
        if (run) play(); else draw(list[0][1]);
    }
    pick.addEventListener("click", event => { const button = event.target.closest("button"); if (button) choose(button.dataset.id); });
    kinds.addEventListener("click", event => { const button = event.target.closest("button"); if (button) { kind = button.dataset.kind; choose(current); } });
    steps.addEventListener("click", event => { const button = event.target.closest("button"); if (button) play(button.dataset.no - 1); });
    choose(mine, false);
    new IntersectionObserver((entries, seen) => { if (entries[0].isIntersecting) { seen.disconnect(); play(); } }, { threshold: .6 }).observe(stage);
})();
