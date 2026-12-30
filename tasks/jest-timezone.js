// 端末の時間帯で結果が変わらないよう、テストは UTC で動かす。日本時間との違いを扱うコードも、日本の端末で検査できる。
module.exports = async () => {
    process.env.TZ = "UTC";
};
