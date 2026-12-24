/* LP（docs/index.html）の上で動かす拡張を docs/demo/ext に写す。先に build:chrome を実行しておく。 */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), from = path.join(root, "dist/source/chrome"), to = path.join(root, "docs/demo");
const { version } = JSON.parse(fs.readFileSync(path.join(from, "manifest.json"), "utf8"));

for (const dir of ["css", "img", "fonts"]) fs.cpSync(path.join(from, dir), path.join(to, "ext", dir), { recursive: true });
// 元の絵は 1.4MB ある。LP では小さく出すだけなので、同じ絵の小さいものに替える
fs.copyFileSync(path.join(from, "img/icon128.png"), path.join(to, "ext/img/logo.png"));
// ソースマップは本体の 5 倍の大きさがあるので外す
const script = fs.readFileSync(path.join(from, "content_script.js"), "utf8").replace(/\n?\/\/# sourceMappingURL=data:[^\n]*/g, "")
    .replace(/\bwindow\.location\b/g, "location");
// LP の URL は変えずに、拡張には TACT の講義ページを開いていると見せる（location は demo/shim.js が用意する）
fs.writeFileSync(path.join(to, "ext/content_script.js"), `(function(location){${script}\n})(window.CNU_LOCATION);\n`);
const messages = JSON.parse(fs.readFileSync(path.join(from, "_locales/ja/messages.json"), "utf8"));
fs.writeFileSync(path.join(to, "ext/messages.js"), `window.CNU_VERSION=${JSON.stringify(version)};window.CNU_MESSAGES=${JSON.stringify(messages)};\n`);
// Safari 版は LP から配る。先に tasks/userscript.js を実行しておく
fs.copyFileSync(path.join(root, "dist/release/comfortable-nu.user.js"), path.join(root, "docs/comfortable-nu.user.js"));
console.log(`docs/demo を ${version} にしました（${Math.round(script.length / 1024)} KB）`);
