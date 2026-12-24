// TACTのアイコンフォントやOS固有の絵文字に依存しない、16pxの操作アイコン。
const paths = {
    folder: 'M2 6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M2 10h20',
    file: 'M5 3h9l5 5v13H5Z M14 3v6h5 M8 13h8 M8 17h6',
    caret: 'M8 5l9 7-9 7Z',
    up: 'M12 20V5 M5 12l7-7 7 7',
    chevron: 'm9 5 7 7-7 7',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
    edit: 'M4 16 17 3l4 4L8 20l-5 1Z M14 6l4 4',
    trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
    close: 'M5 5l14 14 M19 5 5 19',
    check: 'm4 12 5 5L20 6',
    plus: 'M12 5v14 M5 12h14',
    minus: 'M5 12h14',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
    books: 'M4 4h5v16H4Z M9 4h5v16H9Z M15 5l4-1 3 15-4 1Z',
    archive: 'M3 4h18v5H3Z M5 9v11h14V9 M10 13h4',
    back: 'M20 12H5 M12 5l-7 7 7 7',
    download: 'M12 4v12 M6 11l6 6 6-6 M4 21h16',
    alert: 'M12 3 2 20h20Z M12 10v5 M12 17.5v.1',
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 11v6 M12 7.5v.1',
    undo: 'M4 9h10a6 6 0 0 1 0 12H9 M8 4 3 9l5 5',
    refresh: 'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
};
export function icon(name: keyof typeof paths): string {
    return `<svg class="cs-icon cs-icon-${name}" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
