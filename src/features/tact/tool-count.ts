/** 左のメニューの「エクスプローラー」に、お知らせの新着の件数を出す。 */
export function showToolCount(count: number): void {
    const block = document.querySelector('.cs-custom-tab[data-tool="folder"] .Mrphs-toolsNav__menuitem--status-block');
    if (!block) return;
    const label = document.createElement("span");
    label.className = "cs-count";
    label.textContent = String(count);
    label.title = `新着のお知らせ ${count}件`;
    block.replaceChildren(...(count ? [label] : []));
}
