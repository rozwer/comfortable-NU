process.env.NODE_ENV = "production";
const fs = require("fs");
const path = require("path");
const webpack = require("webpack");
const TerserPlugin = require("terser-webpack-plugin");
const common = require("../webpack.config");
const manifest = require("../manifest.json");
const { version } = require("../package.json");
const runtime = require("./userscript-runtime");

const read = file => fs.readFileSync(path.resolve(__dirname, "../public", file));
const css = manifest.content_scripts[1].css.map(file => read(file).toString()).join("\n");
const assets = {};
for (const file of manifest.web_accessible_resources[0].resources) {
    const mime = { png: "image/png", svg: "image/svg+xml" }[file.split(".").pop()];
    if (mime) assets[file] = `data:${mime};base64,${read(file).toString("base64")}`;
}

// 元の絵は 1.4MB あり、表示は小さい。ページを開くたびに読むので、同じ絵の小さいものに替える
assets["img/logo.png"] = `data:image/png;base64,${read("img/icon128.png").toString("base64")}`;

// 配布ページ。更新の確認と、時間割の書体の取得に使う
const SITE = "https://rozwer.github.io/comfortable-NU/";
const metadata = `// ==UserScript==
// @name Comfortable NU
// @version ${version}
// @match https://tact.ac.thers.ac.jp/*
// @inject-into content
// @run-at document-end
// @noframes
// @grant GM.getValue
// @grant GM.setValue
// @grant GM.deleteValue
// @grant GM.listValues
// @grant GM.xmlHttpRequest
// @updateURL ${SITE}comfortable-nu.user.js
// ==/UserScript==`;

const args = [{ name: manifest.name, version }, require("../_locales/ja/messages.json"), css, assets, SITE].map(x => JSON.stringify(x));
const banner = `${metadata}
(() => {
${read("js/theme.js")}
const chrome = (${runtime})(GM, ${args.join(",")});
`;
const filename = "comfortable-nu.user.js";
webpack({
    ...common,
    entry: common.entry.content_script,
    output: { path: path.resolve(__dirname, "../dist/release"), filename },
    devtool: false,
    optimization: { minimizer: [new TerserPlugin({ extractComments: false })] },
    plugins: [compiler => compiler.hooks.compilation.tap("Userscript", compilation => {
        compilation.hooks.processAssets.tap({ name: "Userscript", stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT }, () => {
            compilation.updateAsset(filename, source => new webpack.sources.ConcatSource(banner, source, "\n})();"));
        });
    })],
}, (error, stats) => {
    if (error) throw error;
    if (stats.hasErrors()) throw new Error(stats.toString({ all: false, errors: true }));
    console.log("dist/release/comfortable-nu.user.js");
});
