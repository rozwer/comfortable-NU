// TACT もダークにする設定の時、本体の読み込みを待つ間に白く光らないよう先に効かせる。印は src/minisakai.tsx が付け外しする。
try {
    if (localStorage.getItem("cnu-tact-dark") && !document.documentElement.classList.contains("sakaiUserTheme-dark")) {
        document.documentElement.classList.add("sakaiUserTheme-dark");
        document.documentElement.dataset.cnuTactDark = "";
    }
} catch (e) { /* 保存領域が使えない時は、本体の読み込み後に効く */ }
