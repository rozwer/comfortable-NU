// Userscripts の content スコープでだけ使う。ページの window.chrome は変更しない。
module.exports = function userscript(GM, manifest, messages, css, assets, site) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

    const listeners = new Set();
    const channel = new BroadcastChannel("cnu-storage");
    const keysOf = keys => typeof keys === "string" ? [keys] : keys;
    async function read(keys) {
        const names = keys == null ? await GM.listValues() : keysOf(keys);
        const entries = await Promise.all(names.map(async key => [key, await GM.getValue(key)]));
        return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
    }
    // ページからも読める通知には、メモの内容や利用者 ID を載せない。
    const watched = ["cnuOwner", "cnuMoving", "cnu-memos", location.hostname, "lastSyncTime", "cnu-archive"];
    function notify(keys, values) {
        const changes = Object.fromEntries(keys.map(key => [key, { newValue: values[key] }]));
        listeners.forEach(listener => listener(changes, "local"));
    }
    channel.onmessage = async ({ data }) => {
        if (!Array.isArray(data)) return;
        const keys = watched.filter(key => data.includes(key));
        notify(keys, await read(keys));
    };
    async function write(keys, values) {
        await Promise.all(keys.map(key => key in values ? GM.setValue(key, values[key]) : GM.deleteValue(key)));
        const changed = watched.filter(key => keys.includes(key));
        if (changed.length) {
            notify(changed, values);
            channel.postMessage(changed);
        }
    }
    function result(promise, done) {
        if (!done) return promise;
        promise.then(done, error => {
            runtime.lastError = { message: String(error) };
            try { done({}); } finally { delete runtime.lastError; }
        });
    }
    const local = {
        get: (keys, done) => result(read(keys), done),
        set: (values, done) => result(write(Object.keys(values), values), done),
        remove: keys => write(keysOf(keys), {}),
    };
    const runtime = {
        getManifest: () => manifest,
        getURL: path => assets[path],
        async readFile(path) {
            const { status, response } = await GM.xmlHttpRequest({ url: `${site}demo/ext/${path}`, responseType: "arraybuffer", timeout: 30000 });
            if (status !== 200) throw new Error(`${path} を取得できませんでした`);
            return response;
        },
        onMessage: { addListener() {} },
        async sendMessage({ action, path }) {
            switch (action) {
                case "syllabusAllowed":
                case "syllabusAllow":
                    return { success: true, allowed: true };
                case "syllabusPage": {
                    if (!/^\d{4}\/\w+\.html$/.test(path)) throw new Error("シラバス以外のページです");
                    const response = await GM.xmlHttpRequest({ url: "https://syllabus.adm.nagoya-u.ac.jp/data/" + path, responseType: "text", timeout: 15000 });
                    if (response.status !== 200) throw new Error("シラバスを取得できませんでした");
                    return { success: true, html: response.responseText };
                }
                case "calendarAccount": return { success: true, unavailable: "file" };
                case "checkAutoSync": return { success: true, shouldSync: false };
                case "updateSyncInterval":
                case "updateNewFileCheckInterval": return { success: true };
                default: return { success: false };
            }
        },
    };
    function getMessage(name, substitutions = []) {
        const item = messages[name];
        if (!item) return "";
        const values = Array.isArray(substitutions) ? substitutions : [substitutions];
        return item.message.replace(/\$(\w+)\$/g, (_, key) => item.placeholders[key].content)
            .replace(/\$(\d+)/g, (_, index) => values[index - 1] ?? "");
    }
    const onChanged = { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) };
    return { runtime, storage: { local, onChanged }, i18n: { getMessage } };
};
