const commonConfig = require("../webpack.config.js");
const MergeManifestPlugin = require("./manifest-webpack-plugin");
const path = require("path");

module.exports = {
    ...commonConfig,
    devtool: false,
    output: { path: path.resolve(__dirname, "../dist/source/firefox") },
    plugins: [...commonConfig.plugins, new MergeManifestPlugin({ browser: "firefox" })]
};
