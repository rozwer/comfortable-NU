/* 拡張が使う Chrome の機能と TACT の API を、ページの中だけで再現する。通信も保存もせず、開き直すと最初に戻る。 */
(() => {
    const demo = window.CNU_DEMO, base = new URL(".", document.currentScript.src).href;
    const site = demo.courses[4].id;
    const tact = "https://tact.ac.thers.ac.jp", path = `/portal/site/${site}`;
    window.CNU_LOCATION = { href: tact + path, origin: tact, hostname: "tact.ac.thers.ac.jp", host: "tact.ac.thers.ac.jp", protocol: "https:", pathname: path, search: "", hash: "", reload() {}, assign() {} };

    const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const stored = {
        [CNU_LOCATION.hostname]: { savedFiles: Object.fromEntries(demo.contents[site].filter(({ title }) => /^第[1-8]回/.test(title)).map(({ url }) => [url, 9e15])) }, // 第 8 回までは保存済み
        "cnu-memos": { memos: { moved: true, notes: Object.fromEntries(demo.memos.map(memo => [memo.id, memo])) } },
        [`cache:syllabus-index:${demo.year}-08`]: { at: Date.now(), data: Object.fromEntries(demo.courses.map(({ id }) => [id.slice(-7), `08_${demo.year}.html`])) },
        ...Object.fromEntries(demo.syllabi.map(([id, data]) => [`cache:syllabus-page:${id}`, { at: Date.now(), data }]))
    };
    const listeners = new Set();
    const emit = changes => Object.keys(changes).length && listeners.forEach(listener => listener(changes, "local"));
    const answer = (value, callback) => callback ? void Promise.resolve().then(() => callback(value)) : Promise.resolve(value);
    const local = {
        get(keys, callback) {
            if (typeof keys === "function") { callback = keys; keys = null; }
            const names = keys == null ? Object.keys(stored) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
            const found = keys && typeof keys === "object" && !Array.isArray(keys) ? copy(keys) : {};
            names.forEach(name => { if (name in stored) found[name] = copy(stored[name]); });
            return answer(found, callback);
        },
        set(items, callback) {
            const changes = {};
            for (const name in items) {
                changes[name] = { oldValue: stored[name], newValue: copy(items[name]) };
                stored[name] = copy(items[name]);
            }
            emit(changes);
            return answer(undefined, callback);
        },
        remove(keys, callback) {
            const changes = {};
            [].concat(keys).forEach(name => { if (name in stored) { changes[name] = { oldValue: stored[name] }; delete stored[name]; } });
            emit(changes);
            return answer(undefined, callback);
        }
    };
    const event = { addListener() {}, removeListener() {} };
    const messages = window.CNU_MESSAGES;
    // Google の代わり。予定は LP のカレンダー（site.js）に入れる
    const account = { id: "demo", name: "名大 太郎", email: "taro@example.com", picture: "" };
    let loggedIn = false;
    const synced = new Set();
    const google = {
        calendarAccount: () => ({ account: loggedIn ? account : undefined }),
        calendarLogin: () => { loggedIn = true; return { account }; },
        calendarLogout: () => { loggedIn = false; return {}; },
        updateSyncInterval: () => ({}),
        calendarSync: ({ collected, restore }) => {
            const items = collected.items.filter(item => !item.done && (restore || !synced.has(item.id)));
            items.forEach(item => synced.add(item.id));
            stored.lastSyncTime = Date.now();
            emit({ lastSyncTime: { newValue: stored.lastSyncTime } });
            window.dispatchEvent(new CustomEvent("cnu-synced", { detail: items }));
            return { result: { added: items.length, changed: 0, removed: 0, failed: 0, missed: 0 } };
        }
    };
    window.chrome = {
        storage: { local, onChanged: { addListener: f => listeners.add(f), removeListener: f => listeners.delete(f) } },
        i18n: {
            getMessage(key, values) {
                const { message = "", placeholders = {} } = messages[key] ?? {};
                const list = values === undefined ? [] : [].concat(values);
                const fill = text => text.replace(/\$(\d)/g, (_, n) => list[n - 1] ?? "");
                return fill(message.replace(/\$([a-zA-Z_]\w*)\$/g, (_, name) => placeholders[name.toLowerCase()]?.content ?? ""));
            },
            getUILanguage: () => "ja"
        },
        runtime: {
            id: "demo", lastError: undefined, onMessage: event, onConnect: event,
            getURL: path => base + "ext/" + path,
            getManifest: () => ({ version: window.CNU_VERSION, name: "Comfortable NU" }),
            sendMessage: (message, callback) => answer(google[message.action] ? { success: true, ...google[message.action](message) } : /^syllabusAllow/.test(message.action) ? { success: true, allowed: true } : { success: false, error: "デモでは使えません" }, callback),
            connect: () => ({ postMessage() {}, disconnect() {}, onMessage: event, onDisconnect: event })
        }
    };

    const json = body => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const pdf = path => {
        const name = path.includes("演習問題") ? "exercise" + path.match(/演習問題(\d)/)[1] : path.includes("参考書") ? "books" : path.includes(site) ? "slide" + path.match(/第(\d+)回/)?.[1] : "sample";
        return fetchPage(base + "files/" + name + ".pdf");
    };
    const fetchPage = window.fetch.bind(window);
    const prefs = {};
    function reply(path, query) {
        const id = decodeURIComponent(path).split("/").pop().replace(".json", "");
        if (path.startsWith("/access/content")) return pdf(decodeURIComponent(path));
        if (path.includes("/content/site/")) return json({ content_collection: demo.contents[id] ?? [] });
        if (path.includes("/assignment/site/")) return json({ assignment_collection: (demo.assignments[id] ?? []).map(item => ({ ...item, context: id })) });
        if (path.includes("/announcement/user")) return json({ announcement_collection: demo.announcements });
        if (path.includes("/announcement/site/")) return json({ announcement_collection: demo.announcements.filter(item => item.siteId === id) });
        if (path.includes("/sam_pub/")) return json({ sam_pub_collection: [] });
        if (path.includes("/user/current")) return json({ id: "demo" });
        if (path.includes("/userPrefs/key")) return json({ data: prefs });
        if (path.includes("bullhornAlerts")) return json({ alerts: [] });
        if (path.startsWith("/direct/site/")) {
            const course = demo.courses.find(item => item.id === id);
            return json({ description: course ? `<p>講義(${demo.year}年度${demo.term}/${course.slot}限)/Lecture(${demo.year},Autumn/Mon1)(${course.teacher}/X)(0820)</p>` : "" });
        }
        return json({});
    }
    window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.origin !== tact && !/^\/(portal|direct|access)\//.test(url.pathname)) return fetchPage(input, init);
        return Promise.resolve(reply(url.pathname, url.searchParams));
    };

    // お気に入りの一覧だけは XMLHttpRequest で取りに来る。
    window.XMLHttpRequest = class extends EventTarget {
        open() {}
        send() { this.response = { favoriteSiteIds: [] }; setTimeout(() => this.dispatchEvent(new Event("load"))); }
    };
    // 拡張の画面から TACT へのリンクは、押しても移動しない。
    document.addEventListener("click", event => {
        const link = event.target.closest?.("a[href]");
        if (link && !link.download && (link.href.startsWith(tact) || /^\/(portal|direct|access)\//.test(new URL(link.href, location.href).pathname))) event.preventDefault();
    });
    // 拡張は窓を 1 つだけ開き、前の窓を閉じる。LP の本文に置いた窓は、開いている窓として数えさせない。
    document.querySelector = selector => Document.prototype.querySelector.call(document, selector.replace(/(^|,\s*)\.cs-tact-overlay/g, "$1body > .cs-tact-overlay"));
    window.open = () => null;
})();
