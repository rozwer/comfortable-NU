/**
 * TACTフォルダ機能のUI管理
 * フォルダ表示・編集・操作のユーザーインターフェース
 */
import { TactApiClient, TactContentItem } from './tact-api';
import { courseContent } from './content';
import { getStoredSettings } from '../setting/getSetting';
import { markFilesSeen } from '../newFileDetection';
import { showNewFileBadges } from '../../components/favoritesBar';
import { createLogger } from '../../utils/logger';
import { fetchCourse } from '../api/fetch';
import { courseAssignments } from './coursework';
import { courseFiles } from './library';
import { Explorer } from './explorer';
import { Announcements, countNew } from './announcements';
import { showToolCount } from './tool-count';
import { createAssignments, sortAssignments } from './assignments';
const logger = createLogger('folder-ui');
const MINUTE = 60 * 1000;

function notUpdated(): HTMLElement {
    const message = document.createElement('p');
    message.className = 'error-message';
    message.textContent = '更新できなかったため、前回取得した内容を表示しています。';
    return message;
}

export class FolderUI {
    private container: HTMLElement;
    private tactApiClient: TactApiClient;
    private explorer = new Explorer({
        onRename: (nodeId, name) => {
            const renamed = this.tactApiClient.renameItem(nodeId, name);
            if (renamed) this.refreshTreeDisplay();
            return renamed;
        },
        onReload: () => this.loadFolderStructure(true),
        onRefresh: () => this.loadFolderStructure(),
    });
    private activeTab: 'class-materials' | 'assignments' | 'announcements' = 'class-materials';
    /** 資料の新着を消す。お知らせだけを見た時は、資料のタブを開くまで残す */
    private seen?: () => Promise<void>;
    private assignments = createAssignments(() => this.saveDir('課題'), () => this.loadAssignments(true));
    private announcements!: Announcements;

    /** noticeKey: 開いた時に見せるお知らせ */
    constructor(container: HTMLElement, private noticeKey?: string) {
        this.container = container;
        this.tactApiClient = new TactApiClient();
        this.announcements = new Announcements(this.currentCourse(), id => `${this.courseName(id).replace(/[\\/]/g, '_')}/`, this.showNewCount);
        this.init();
    }

    private init() {
        this.container.innerHTML = `
            <div class="folder-ui">
                <div class="folder-tabs">
                    <button type="button" class="tab-button active" aria-pressed="true" data-tab="class-materials">授業資料</button>
                    <button type="button" class="tab-button" aria-pressed="false" data-tab="assignments">課題</button>
                    <button type="button" class="tab-button" aria-pressed="false" data-tab="announcements">お知らせ<span class="cs-count" aria-label="新着"></span></button>
                </div>
                <div class="folder-content">
                    <div data-panel="class-materials" id="tact-structure-container"></div>
                    <div data-panel="assignments" hidden></div>
                    <div data-panel="announcements" hidden></div>
                </div>
            </div>`;
        this.container.querySelector('[data-panel=assignments]')!.append(this.assignments.element);
        this.container.querySelector('[data-panel=announcements]')!.append(this.announcements.reader.element);
        this.container.querySelectorAll<HTMLButtonElement>('.tab-button').forEach(button => {
            button.addEventListener('click', () => {
                const tab = button.dataset.tab as typeof this.activeTab;
                if (this.activeTab === tab) return;
                this.activeTab = tab;
                for (const item of Array.from(this.container.querySelectorAll('.tab-button'))) {
                    item.classList.toggle('active', item === button);
                    item.setAttribute('aria-pressed', String(item === button));
                }
                for (const panel of Array.from(this.container.querySelectorAll<HTMLElement>('[data-panel]'))) {
                    panel.hidden = panel.dataset.panel !== tab;
                }
                // タブ移動時には資料の選択と展開状態を残す。
                if (tab === 'class-materials') this.seen?.().catch(error => logger.warn('資料の新着の印を消せませんでした', error));
                if (tab === 'assignments') void this.loadAssignments();
                if (tab === 'announcements') {
                    void (this.noticeKey ? this.announcements.open(this.noticeKey) : this.announcements.load());
                    this.noticeKey = undefined;
                }
            });
        });
        if (this.noticeKey) this.container.querySelector<HTMLElement>('[data-tab=announcements]')!.click();
        this.loadFolderStructure();
        countNew().then(this.showNewCount).catch(error => logger.warn('お知らせの件数を調べられませんでした', error));
    }

    private async loadFolderStructure(forceRefresh = false): Promise<void> {
        const container = this.container.querySelector('#tact-structure-container');
        if (!container) return;
        if (!container.childElementCount) container.innerHTML = '<p class="loading-message">授業資料を読み込んでいます…</p>';
        const siteId = this.tactApiClient.getCurrentSiteId();
        if (!siteId) {
            this.explorer.showAllCourses();
            container.replaceChildren(this.explorer.element);
            return;
        }
        const show = (items: TactContentItem[]) => {
            this.tactApiClient.setContent(siteId, items);
            this.refreshTreeDisplay();
        };
        try {
            const { data, failed } = await courseContent(siteId, forceRefresh ? 0 : 10 * MINUTE, show);
            show(data);
            if (failed) return container.prepend(notUpdated());
            if (!container.isConnected) return;
            this.seen = async () => {
                this.seen = undefined;
                await markFilesSeen(location.hostname, siteId, data);
                await showNewFileBadges(location.hostname);
            };
            if (this.activeTab === 'class-materials') await this.seen();
        } catch (error) {
            logger.error('フォルダ構造の読み込みに失敗:', error);
            const message = document.createElement('p');
            message.className = 'error-message';
            message.textContent = '授業資料を取得できませんでした。講義ページで再読み込みしてください。';
            container.replaceChildren(message);
        }
    }

    private saveDir = (kind: string) => {
        const course = this.currentCourse();
        return course ? `${this.courseName(course).replace(/[\\/]/g, '_')}/${kind}/` : '';
    };

    /** 前回の内容をすぐ出し、裏で取り直して、変わっていれば差し替える。 */
    private async loadAssignments(force = false): Promise<void> {
        const courseId = this.tactApiClient.getCurrentSiteId();
        const reader = this.assignments;
        if (!courseId) return reader.message('講義のページで開くと、その講義の課題が見られます。');
        if (!reader.element.querySelector('[data-id]')) reader.message('課題を読み込んでいます…');
        try {
            const { cacheInterval } = await getStoredSettings(location.hostname);
            const show = (list: any[], notice?: string) => reader.show(sortAssignments(list), notice);
            const { data, failed } = await courseAssignments(courseId, force ? 0 : cacheInterval.assignment * 1000, list => show(list, '更新しています…'));
            show(data, failed ? '更新できなかったため、前回の内容を表示しています' : '');
        } catch (error) {
            // 課題を使っていない講義では 404 が返る。
            if (error instanceof Error && /\b404$/.test(error.message)) return reader.show([]);
            logger.error('課題の読み込みに失敗:', error);
            reader.message('課題を読み込めませんでした。右上の再読み込みをお試しください。');
        }
    }

    /** お知らせのタブと左のメニューに、新着の件数を出す。 */
    private showNewCount = (count: number) => {
        this.container.querySelector('[data-tab=announcements] .cs-count')!.textContent = count ? String(count) : '';
        showToolCount(count);
    };

    private currentCourse = () => this.tactApiClient.getCurrentSiteId() ?? undefined;
    private courseName = (id: string) => fetchCourse().find(course => course.id === id)?.name || id;

    /**
     * 資料の表示を更新
     */
    private refreshTreeDisplay(): void {
        const container = this.container.querySelector('#tact-structure-container');
        if (!container) return;
        const tree = this.tactApiClient.buildFileTreeFromStorage();
        const course = this.currentCourse();
        this.explorer.update(courseFiles(tree.children), course ? { id: course, name: this.courseName(course) } : undefined);
        // 出したまま差し替えると、スクロール位置とフォーカスが失われる。
        if (container.childNodes.length !== 1 || container.firstChild !== this.explorer.element) container.replaceChildren(this.explorer.element);
    }

    public destroy() {
        // イベントリスナーのクリーンアップなど
        this.container.innerHTML = '';
    }
}