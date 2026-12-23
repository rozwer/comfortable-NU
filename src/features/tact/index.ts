/**
 * TACT Portal extension features
 * メモ機能とフォルダ機能をTACTポータルに統合
 */

import { OPEN_SYLLABUS, SyllabusUI } from '../syllabus/syllabus-ui';
import { BinderUI } from './binder-ui';
import { icon } from '../shared/icons';
import { MemoRequest, MemoUI, OPEN_MEMO, OPEN_NOTICE } from './memo-ui';
import { FolderUI } from './folder-ui';
import { TACT_HOSTNAME } from '../../constant';

/**
 * TACTポータルかどうかを判定する
 * @returns TACTポータルであればtrue、そうでなければfalse
 */
export const isTactPortal = (): boolean => {
    if ((window as any).__COMFORTABLE_NU_DEMO__) return true;
    return window.location.href.includes(TACT_HOSTNAME);
};

/**
 * TACTポータルのツールメニューに新しいタブを追加する
 * @param tabName タブの名前
 * @param iconClass アイコンのクラス名
 * @param title タイトル（ツールチップ）
 * @param clickHandler クリック時のイベントハンドラ
 */
export const addCustomToolTab = (
    tabName: string,
    iconClass: string,
    title: string,
    clickHandler: () => void
): void => {
    // ツールメニューを取得
    const toolMenu = document.querySelector('#toolMenu ul');
    if (!toolMenu) {
        console.error('ツールメニューが見つかりません');
        return;
    }

    // 新しいタブのHTML要素を作成
    const newTab = document.createElement('li');
    newTab.className = 'cs-custom-tab'; // カスタムスタイル用のクラス
    if (tabName === 'エクスプローラー') newTab.dataset.tool = 'folder';
    
    const tabLink = document.createElement('a');
    tabLink.className = 'Mrphs-toolsNav__menuitem--link';
    tabLink.href = '#';
    tabLink.title = title;
    
    // アイコン要素
    const iconDiv = document.createElement('div');
    iconDiv.className = `Mrphs-toolsNav__menuitem--icon ${iconClass}`;
    
    // タイトル要素
    const titleDiv = document.createElement('div');
    titleDiv.className = 'Mrphs-toolsNav__menuitem--title';
    titleDiv.textContent = tabName;
    
    // ステータスブロック（空）
    const statusDiv = document.createElement('div');
    statusDiv.className = 'Mrphs-toolsNav__menuitem--status-block';
    
    // 要素を組み合わせる
    tabLink.appendChild(iconDiv);
    tabLink.appendChild(titleDiv);
    tabLink.appendChild(statusDiv);
    newTab.appendChild(tabLink);
    
    // クリックイベントを追加
    tabLink.addEventListener('click', event => { event.preventDefault(); clickHandler(); });
    
    // 展開/折りたたみボタンの前に挿入
    const toggleLi = document.querySelector('#toolsNav-toggle-li');
    if (toggleLi) {
        toolMenu.insertBefore(newTab, toggleLi);
    } else {
        // 展開/折りたたみボタンが見つからない場合は最後に追加
        toolMenu.appendChild(newTab);
    }
};

/**
 * タブのコンテンツを表示するためのモーダルを作成
 * @param title モーダルのタイトル
 * @param content モーダルのコンテンツ（HTML文字列またはDOM要素）
 */
export const showTabContent = (title: string, content: string | HTMLElement): void => {
    // 既存のオーバーレイがあれば削除
    const existingOverlay = document.querySelector('.cs-tact-overlay');
    if (existingOverlay) {
        existingOverlay.remove();
    }

    // オーバーレイを作成（ビューポート全体をカバーし、モーダルを中央配置）
    const overlay = document.createElement('div');
    overlay.className = 'cs-tact-overlay';
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
    });

    // モーダルコンテナを作成
    const modalContainer = document.createElement('div');
    modalContainer.className = 'cs-tact-modal';
    modalContainer.setAttribute('role', 'dialog');
    modalContainer.setAttribute('aria-label', title);

    // モーダルのヘッダー
    const modalHeader = document.createElement('div');
    modalHeader.className = 'cs-tact-modal-header';

    const modalTitle = document.createElement('h2');
    modalTitle.textContent = title;
    modalHeader.appendChild(modalTitle);

    const closeButton = document.createElement('button');
    closeButton.innerHTML = icon('close');
    closeButton.setAttribute('aria-label', '閉じる');
    closeButton.className = 'cs-tact-modal-close';
    closeButton.addEventListener('click', () => overlay.remove());
    modalHeader.appendChild(closeButton);

    // モーダルのコンテンツ
    const modalContent = document.createElement('div');
    modalContent.className = 'cs-tact-modal-content';
    if (typeof content === 'string') {
        modalContent.textContent = content;
    } else {
        modalContent.appendChild(content);
    }

    // モーダルを組み立てる
    modalContainer.appendChild(modalHeader);
    modalContainer.appendChild(modalContent);
    overlay.appendChild(modalContainer);

    // ページにオーバーレイを追加
    document.body.appendChild(overlay);
};

/** エクスプローラーを開く。noticeKey を渡すと、そのお知らせを見せる。 */
const openFolder = (noticeKey?: string): void => {
    const container = document.createElement('div');
    container.className = 'folder-ui-container';
    new FolderUI(container, noticeKey);
    showTabContent('フォルダ・ファイル管理', container);
};

const showMemo = (request?: MemoRequest): void => showTabContent('講義メモ', new MemoUI(request).element);

export const addFolderTab = (): void => {
    addCustomToolTab('エクスプローラー', 'icon-sakai--sakai-resources', 'エクスプローラー', () => openFolder());
    document.addEventListener(OPEN_NOTICE, event => openFolder((event as CustomEvent<string>).detail));
};

export const addMemoTab = (): void => {
    addCustomToolTab('メモ', 'icon-sakai--sakai-assignment-grades', '講義メモ', () => showMemo());
    document.addEventListener(OPEN_MEMO, event => showMemo((event as CustomEvent<MemoRequest>).detail));
};

export const addSyllabusTab = (): void => {
    const show = (siteId?: string) => showTabContent('シラバス', new SyllabusUI(siteId).element);
    addCustomToolTab('シラバス', 'icon-sakai--sakai-syllabus', 'シラバス', () => show());
    document.addEventListener(OPEN_SYLLABUS, event => show((event as CustomEvent<string>).detail));
};

export const addBinderTab = (): void => {
    addCustomToolTab('バインダー', 'icon-sakai--sakai-lessonbuildertool', '授業の回ごとの資料・課題・お知らせ・メモ', () => showTabContent('バインダー', new BinderUI().element));
};

/**
 * すべてのTACTカスタム機能を初期化
 */
export const initializeTactFeatures = (): void => {
    if (!isTactPortal()) {
        return;
    }

    // メモ機能を追加
    addMemoTab();
    
    // フォルダ機能を追加（メモの後、掲示板の前に配置）
    addFolderTab();
    addBinderTab();
    addSyllabusTab();
    
    console.log('TACT Portal カスタム機能が初期化されました');
};
