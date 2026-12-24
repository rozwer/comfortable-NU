const archiver = require("archiver");
const fs = require("fs");
const packageJSON = require("../package.json");

if (process.argv.length !== 3) {
    console.error("error: ex) node release chrome");
    process.exit(1);
}
const browser = process.argv[2];
const version = packageJSON.version;

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : リリースファイル名をcomfortable-sakaiからcomfortable-NUに変更
 * Category   : リリース設定
 * -----------------------------------------------------------------
 */
fs.mkdirSync("./dist/release", { recursive: true });
const output = fs.createWriteStream(`./dist/release/comfortable-NU-${browser}-v${version}.zip`);
const archive = archiver("zip", {
    zlib: { level: 9 }
});

archive.pipe(output);

archive.directory(`./dist/source/${browser}`, "");
archive.finalize();
