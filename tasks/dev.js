/**
 * 開発版の拡張を実際の TACT に重ねて表示する（npm run dev）。
 *
 * 普段使いとは別のプロファイルで Chrome を開き、src / public / _locales / manifest.json を
 * 保存するたびにビルドし直して、拡張と開いている TACT のタブを読み込み直す。
 * プロファイルは残るので、TACT へのログインは初回だけでよい。
 */
process.env.NODE_ENV = "production"; // バージョン表示などを配布版とそろえる
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const webpack = require("webpack");
const CopyPlugin = require("copy-webpack-plugin");
const config = require("../webpack.config.js");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "dist/dev");
const PROFILE = process.env.CNU_DEV_PROFILE || path.join(os.homedir(), ".comfortable-nu-dev");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const START_URL = "https://tact.ac.thers.ac.jp/portal";
// ストア版の公開鍵。拡張 ID が同じになり、ID に紐づく Google 認証も開発版で使える
const KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7WavPEFPu+sysr8lZd9I5zUyyV0ynRA/ZuYgQEchh3jvIyDEAZVpKv3cnyh0uXV7jaI9qqAiBjjq3kzoXlf5JibQrid0HPwgD6DL6VRrPLiJA2dUIFJqc3w/31j61sCnHsQoQzACQ6VlO98OOgnv3czoV/4qC6wIt+A7JcblJ9hz9h8/88hZYGPeQJsvVBQ5sAQhqPFqVFbo0nj6jf81YjFHdPvnYzVqUpYaqnVtGBEsBmWNSrgOzmTbx48vbtnaNNFPPpp89hqca6QlW1pFhdc0YI9lSQs3JB4iQTMPaKtAfTdn59zCzv54oekqPH//8TWl1fwUYbA9aTx2musgnQIDAQAB";

const log = (message) => console.log(`${new Date().toLocaleTimeString("ja-JP")} ${message}`);

// ---- Chrome との通信（DevTools Protocol を fd 3 / 4 のパイプで送受信） ----
let chrome;
let nextId = 0;
const pending = new Map();

function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
            pending.delete(id);
            reject(new Error(`${method}: 応答がありません`));
        }, 20000);
        pending.set(id, { resolve, reject, timer, method });
        chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
}

function launchChrome() {
    chrome = spawn(
        CHROME,
        [
            `--user-data-dir=${PROFILE}`,
            "--remote-debugging-pipe",
            "--enable-unsafe-extension-debugging",
            "--no-first-run",
            "--no-default-browser-check",
            ...(process.env.CNU_DEV_ARGS || "").split(" ").filter(Boolean),
            "about:blank"
        ],
        { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
    );
    let buffer = "";
    chrome.stdio[4].setEncoding("utf8");
    chrome.stdio[4].on("data", (chunk) => {
        const messages = (buffer + chunk).split("\0");
        buffer = messages.pop();
        for (const text of messages) {
            const message = JSON.parse(text);
            const request = pending.get(message.id);
            if (!request) continue;
            pending.delete(message.id);
            clearTimeout(request.timer);
            if (message.error) request.reject(new Error(`${request.method}: ${message.error.message}`));
            else request.resolve(message.result);
        }
    });
    chrome.stdio[3].on("error", () => {});
    chrome.on("exit", () => {
        log("Chrome が閉じられたので終了します");
        process.exit(0);
    });
}

// ---- 読み込み直し。開いていたパネルは読み込み後に開き直す ----
const FIND_OPEN_PANEL = `(() => {
    if (document.querySelector("#miniSakai.cs-show")) return [".cs-minisakai-btn-div", 0];
    if (document.querySelector(".folder-ui-container")) return [".cs-custom-tab a", 1];
    if (document.querySelector(".cs-timetable-modal")) return [".cs-schedule-btn", 0];
    if (document.querySelector(".cs-sync-modal-content")) return [".cs-favorite-btn", 0];
    if (document.querySelector(".cs-memo-container")) return [".cs-custom-tab a", 0];
    if (document.querySelector(".cs-tact-modal")) return [".cs-submission-tracker-btn", 0];
    return null;
})()`;

const reopenPanel = ([selector, index]) => `new Promise((resolve) => {
    let tries = 0;
    const timer = setInterval(() => {
        const button = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
        if (button) button.click();
        if (button || ++tries > 60) { clearInterval(timer); resolve(Boolean(button)); }
    }, 250);
})`;

async function reloadTab(targetId) {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const evaluate = async (expression) =>
        (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
    try {
        const panel = await evaluate(FIND_OPEN_PANEL);
        await evaluate("window.__cnuBeforeReload = true");
        await send("Page.reload", {}, sessionId);
        if (!panel) return;
        for (let i = 0; i < 60; i++) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            const ready = await evaluate("!window.__cnuBeforeReload && document.readyState !== 'loading'").catch(() => false);
            if (ready) break;
        }
        await evaluate(reopenPanel(panel));
    } finally {
        await send("Target.detachFromTarget", { sessionId }).catch(() => {});
    }
}

const tactTabs = async () =>
    (await send("Target.getTargets")).targetInfos.filter(
        (t) => t.type === "page" && /^https:\/\/(tact\.ac\.thers\.ac\.jp|nuss\.nagoya-u\.ac\.jp)\//.test(t.url)
    );

let started = false;
async function apply() {
    await send("Extensions.loadUnpacked", { path: OUT });
    if (!started) {
        started = true;
        const { targetInfos } = await send("Target.getTargets");
        const blank = targetInfos.find((t) => t.type === "page" && t.url === "about:blank");
        await send("Target.createTarget", { url: START_URL });
        if (blank) await send("Target.closeTarget", { targetId: blank.targetId });
        log("TACT を開きました");
        return;
    }
    const tabs = await tactTabs();
    await Promise.all(tabs.map((t) => reloadTab(t.targetId)));
    log(`反映しました（TACT のタブ ${tabs.length} 件）`);
}

// ---- 監視ビルド ----
const compiler = webpack({
    ...config,
    // テストの型エラーで画面への反映が止まらないよう、拡張に入るファイルだけを調べる。
    module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: { loader: "ts-loader", options: { onlyCompileBundledFiles: true } } }] },
    output: { ...config.output, path: OUT },
    devtool: "inline-source-map", // 開発版は元のソースで調べられるようにする
    optimization: { minimize: false },
    plugins: [
        ...config.plugins,
        new CopyPlugin({
            patterns: [
                {
                    from: "./manifest.json",
                    transform: (content) =>
                        JSON.stringify({ ...JSON.parse(content), name: "Comfortable NU（開発版）", key: KEY }, null, 2)
                }
            ]
        })
    ]
});

let queue = Promise.resolve();
launchChrome();
compiler.watch({ aggregateTimeout: 250 }, (error, stats) => {
    if (error || stats.hasErrors()) {
        // 壊れた版は読み込まず、直前の表示を残す
        log("ビルドに失敗しました。画面は直前の版のままです");
        console.error(error || stats.toString({ all: false, errors: true }));
        return;
    }
    queue = queue.then(apply).catch((e) => log(`反映に失敗しました: ${e.message}`));
});

for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
        if (chrome) chrome.kill();
        process.exit(0);
    });
}
