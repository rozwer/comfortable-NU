const fs = require("fs").promises;
const path = require("path");
const { clientId } = require("../src/features/calendar/oauth.json");

function manifestFor(browser, google = !!clientId) {
    const manifest = { ...require("../manifest.json"), version: require("../package.json").version };
    if (browser === "firefox") {
        manifest.background = { scripts: [manifest.background.service_worker] };
        manifest.host_permissions = [...manifest.host_permissions, ...manifest.optional_host_permissions];
        delete manifest.optional_host_permissions;
        delete manifest.oauth2;
        if (!google) {
            manifest.permissions = manifest.permissions.filter(permission => permission !== "identity");
            manifest.host_permissions = manifest.host_permissions.filter(host => host !== "https://www.googleapis.com/*");
        }
        const { gecko } = require("../manifest-firefox.json").browser_specific_settings;
        // TACT の通知設定は利用者 ID、シラバスや資料の取得は講義情報を送る。Google 連携時は OAuth も使う。
        const required = [...gecko.data_collection_permissions.required];
        if (google) required.push("authenticationInfo");
        manifest.browser_specific_settings = { gecko: { ...gecko, data_collection_permissions: { required } } };
    }
    return manifest;
}

module.exports = class MergeManifestWebpackPlugin {
    constructor({ browser }) {
        this.browser = browser;
    }

    apply(compiler) {
        compiler.hooks.done.tapPromise("ManifestPlugin", async stats => {
            if (stats.hasErrors()) return;
            const file = path.join(compiler.outputPath, "manifest.json");
            await fs.writeFile(file, JSON.stringify(manifestFor(this.browser), null, 1));
        });
    }
};
module.exports.manifestFor = manifestFor;
