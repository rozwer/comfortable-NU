/**
 * 授業資料の一覧。Finder や Windows のエクスプローラーと同じ操作で扱う。
 * クリックで選択、ダブルクリックで開く、三角で展開、空いた所からのドラッグで範囲選択、
 * 右クリックでメニュー、スペースでプレビュー、列名で並べ替え。
 */
import { icon } from '../shared/icons';
import { ContentFile, DownloadProgress, TreeNode, downloadFiles, saveName, withExtension } from '../shared/tree-ui';
import {
    NussDetail, NussDetails, PersonalEntry, SavedFiles, addToPersonal, createPersonalFolder, isNuss, isSaved, loadAllCourses, loadLinkedCourses,
    loadNussDetails, loadPersonal, loadSaved, lookUpNuss, markSaved, movePersonal, nussKey, personalTree, removePersonal, renamePersonal,
} from './library';
import { canPreview, Preview } from './preview';
import { createLogger } from '../../utils/logger';

const logger = createLogger('explorer');
type SortKey = 'name' | 'modified' | 'size' | 'kind';
type Sort = { key: SortKey; dir: 1 | -1 };
type Item = { key: string; node: TreeNode; children: Item[]; parent?: Item };
type Row = { item: Item; depth: number };
type Place = 'course' | 'recent' | 'all' | 'personal';
type View = { current: string; expanded: Set<string>; sort: Sort };
type MenuItem = { label: string; run: () => void; disabled?: boolean } | 'line' | { heading: string };

const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
const columns: [SortKey, string][] = [['name', '名前'], ['modified', '更新日'], ['size', 'サイズ'], ['kind', '種類']];
const kinds: Record<string, string> = {
    pdf: 'PDF', doc: 'Word', docx: 'Word', ppt: 'PowerPoint', pptx: 'PowerPoint', xls: 'Excel', xlsx: 'Excel', csv: 'CSV',
    txt: 'テキスト', zip: 'ZIP', png: '画像', jpg: '画像', jpeg: '画像', gif: '画像', mp4: '動画', mov: '動画', mp3: '音声', html: 'Web ページ',
};
const places: Record<Place, string> = { course: 'この講義', recent: '最近の更新', all: 'すべての講義', personal: '自分のフォルダ' };
const RECENT = 100;
const MAX_ROWS = 500;

const isFolder = (item: Item) => item.node.type !== 'file';
const dirName = (name: string) => name.replace(/[\\/]/g, '_') + '/';
const plain = (text: string) => text.normalize('NFKC').toLowerCase();

export function fileKind(node: TreeNode, nuss?: NussDetail): string {
    if (node.type === 'course') return '講義';
    if (node.type !== 'file') return 'フォルダ';
    if (nuss?.gone) return '共有終了';
    const ext = /\.([a-z0-9]{1,5})$/i.exec(withExtension(node.name, nuss?.name ?? node.original))?.[1].toLowerCase();
    return ext ? kinds[ext] || ext.toUpperCase() : isNuss(node) ? '--' : 'リンク';
}

export function formatSize(bytes?: number): string {
    if (bytes === undefined) return '--';
    if (bytes < 1000) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1000, unit = 0;
    while (value >= 999.5 && unit < 2) { value /= 1000; unit++; }
    return `${value < 10 && unit ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

function formatModified(time?: number): string {
    if (time === undefined) return '--';
    const d = new Date(time), pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export class Explorer {
    readonly element = document.createElement('div');
    private nodes: Record<Place, TreeNode[]> = { course: [], recent: [], all: [], personal: [] };
    private course?: { id: string; name: string };
    private place: Place = 'course';
    private views = {} as Record<Place, View>;
    private query = '';
    private root!: Item;
    private items = new Map<string, Item>();
    private selected = new Set<string>();
    private cursor = '';
    private anchor = '';
    private rows: Row[] = [];
    private hidden = 0;
    private entries: PersonalEntry[] = [];
    private saved: SavedFiles = {};
    private nuss: NussDetails = {};
    private allLoaded = false;
    /** 自分のフォルダにつないだ講義の資料 */
    private linked: TreeNode[] = [];
    private notice = '';
    private message = '';
    private download?: AbortController;
    private dragging: Item[] = [];
    private dragged = false;
    private preview = new Preview({ onClose: () => this.closePreview(), onDownload: () => { if (this.previewing) void this.save(this.filesIn([this.previewing])); } });
    private previewing?: Item;
    /** 印や NUSS の情報など、覚えてあるものを読み終えたら解決する */
    readonly ready: Promise<void>;

    constructor(private callbacks: { onRename: (nodeId: string, name: string) => boolean; onReload: () => Promise<void>; /** 取り置きが新しくなったので、この講義の表示を合わせる */ onRefresh?: () => Promise<void> }) {
        (Object.keys(places) as Place[]).forEach(place => {
            this.views[place] = { current: '', expanded: new Set(), sort: place === 'recent' ? { key: 'modified', dir: -1 } : { key: 'name', dir: 1 } };
        });
        this.element.className = 'cs-explorer';
        this.element.innerHTML = `
            <nav class="cs-explorer-side" aria-label="場所"></nav>
            <div class="cs-explorer-main">
                <div class="cs-explorer-bar">
                    <button type="button" class="cs-explorer-tool" data-action="up" aria-label="上のフォルダへ" title="上のフォルダへ">${icon('up')}</button>
                    <nav class="cs-explorer-path" aria-label="現在のフォルダ"></nav>
                    <label class="cs-explorer-search">${icon('search')}<input type="search" placeholder="検索" aria-label="資料を検索"></label>
                    <button type="button" class="cs-explorer-tool" data-action="rename" aria-label="名前を変更" title="名前を変更">${icon('edit')}</button>
                    <button type="button" class="cs-explorer-tool" data-action="reload" aria-label="再読み込み" title="再読み込み">${icon('refresh')}</button>
                    <button type="button" class="cs-explorer-unsaved" data-action="unsaved"></button>
                    <button type="button" class="cs-explorer-download" data-action="download">ダウンロード</button>
                </div>
                <div class="cs-explorer-list" role="treegrid" aria-label="授業資料" aria-multiselectable="true" tabindex="0">
                    <div class="cs-explorer-head" role="row">${columns.map(([key, label]) =>
                        `<button type="button" role="columnheader" tabindex="-1" data-sort="${key}">${label}</button>`).join('')}</div>
                    <div class="cs-explorer-rows" role="rowgroup"></div>
                </div>
                <div class="cs-explorer-foot">
                    <span class="cs-explorer-status" role="status"></span>
                    <progress class="cs-explorer-progress" max="1" hidden></progress>
                    <button type="button" class="cs-explorer-cancel" data-action="cancel" hidden>中止</button>
                </div>
            </div>
            <div class="cs-explorer-menu" role="menu" hidden></div>`;
        this.element.append(this.preview.element);
        this.element.addEventListener('click', e => this.onClick(e));
        this.element.addEventListener('contextmenu', e => this.onMenu(e));
        this.element.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !this.menu.hidden) { e.preventDefault(); e.stopPropagation(); this.closeMenu(); this.list.focus({ preventScroll: true }); }
            else if (this.preview.isOpen && !(e.target as HTMLElement).closest('.cs-explorer-list')) this.onKey(e);
        });
        this.list.addEventListener('keydown', e => this.onKey(e));
        this.list.addEventListener('pointerdown', e => this.onPointerDown(e));
        this.list.addEventListener('scroll', () => this.closeMenu());
        this.searchBox.addEventListener('input', () => {
            this.query = this.searchBox.value.trim();
            this.selected.clear();
            this.render();
        });
        this.searchBox.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.isComposing) return;
            if (e.key === 'Escape') { e.preventDefault(); this.clearSearch(); this.render(); this.list.focus(); }
            if ((e.key === 'ArrowDown' || e.key === 'Enter') && this.rows.length) { e.preventDefault(); this.select(this.rows[0].item.key); }
        });
        this.addDragListeners();
        this.setRoot();
        this.render();
        this.ready = Promise.all([loadPersonal(), loadSaved(), loadNussDetails()]).then(([entries, saved, nuss]) => {
            [this.saved, this.nuss] = [saved, nuss];
            this.setPersonal(entries);
            this.render();
        }).catch(error => logger.error('保存済みの情報を読めませんでした', error));
    }

    private find<T extends HTMLElement>(selector: string): T { return this.element.querySelector<T>(selector)!; }
    private get list() { return this.find('.cs-explorer-list'); }
    private get menu() { return this.find('.cs-explorer-menu'); }
    private get searchBox() { return this.find<HTMLInputElement>('.cs-explorer-search input'); }
    private get view() { return this.views[this.place]; }
    private button(action: string) { return this.find<HTMLButtonElement>(`[data-action="${action}"]`); }

    // ---- データ ----

    /** この講義の資料を差し替える。開いている場所、展開、選択は残っている項目について引き継ぐ。 */
    update(nodes: TreeNode[], course?: { id: string; name: string }): void {
        this.nodes.course = nodes;
        this.course = course;
        // 「すべての講義」や、つないだフォルダにも同じ内容を出す。
        if (course) {
            this.renewAll([{ name: course.name, type: 'course', nodeId: course.id, courseId: course.id, courseName: course.name, children: nodes }]);
            this.linked = this.linked.map(item => item.courseId === course.id ? { ...item, children: nodes } : item);
        }
        this.setPersonal(this.entries);
        this.setRoot();
        this.render();
    }

    /** 講義の外（ホームなど）で開いた時 */
    showAllCourses(): void {
        delete (this.nodes as Partial<Record<Place, TreeNode[]>>).course;
        this.goTo('recent');
    }

    private setRoot(): void {
        const node: TreeNode = { name: places[this.place], type: 'folder' };
        if (this.place === 'course' && this.course) Object.assign(node, { courseId: this.course.id, courseName: this.course.name });
        this.root = { key: '', node, children: [] };
        this.items = new Map([['', this.root]]);
        const build = (list: TreeNode[], parent: Item): Item[] => list.map(child => {
            const base = `${parent.key}/${child.nodeId || child.name}`;
            let key = base;
            for (let n = 2; this.items.has(key); n++) key = `${base}#${n}`;
            const item: Item = { key, node: child, children: [], parent };
            this.items.set(key, item);
            item.children = build(child.children || [], item);
            return item;
        });
        // 「最近の更新」は、全講義の資料を新しい順に並べて見せる。
        this.root.children = build(this.place === 'recent' ? this.nodes.all : this.nodes[this.place], this.root);
        if (!this.items.has(this.view.current)) this.view.current = '';
    }

    private setPersonal(entries: PersonalEntry[]): void {
        this.entries = entries;
        // 同じ講義が複数の所にある時は、新しく読んだものから使う。
        const here: TreeNode[] = this.course && this.nodes.course
            ? [{ name: this.course.name, type: 'course', nodeId: this.course.id, courseId: this.course.id, children: this.nodes.course }] : [];
        this.nodes.personal = personalTree(entries, [...this.linked, ...here, ...this.nodes.all]);
        if (this.place === 'personal') this.setRoot();
    }

    /** 「すべての講義」を集め終えた */
    private gathered = false;
    /** 「すべての講義」に新しい内容を入れる。空になった講義は外し、空だった講義に資料が入れば足す。 */
    private renewAll(courses: TreeNode[]): void {
        if (!this.gathered) return;
        const fresh = new Map(courses.map(item => [item.courseId, item]));
        const kept = this.nodes.all.map(item => {
            const now = fresh.get(item.courseId);
            fresh.delete(item.courseId);
            return now ? { ...item, children: now.children } : item;
        });
        this.nodes.all = [...kept, ...Array.from(fresh.values())].filter(item => item.children?.length);
    }

    private goTo(place: Place, key = ''): void {
        this.place = place;
        if (place === 'personal') { this.setPersonal(this.entries); void this.syncLinks(false); }
        this.view.current = key;
        this.selected.clear();
        this.clearSearch();
        this.preview.close();
        this.setRoot();
        this.render();
        this.list.scrollTop = 0;
        if ((place === 'all' || place === 'recent') && !this.allLoaded) void this.loadAll(false);
    }

    private clearSearch(): void {
        this.query = this.searchBox.value = '';
    }

    private async loadAll(force: boolean): Promise<void> {
        this.allLoaded = true;
        const say = (text: string) => { this.notice = text; this.render(); };
        say('すべての講義の資料を集めています…');
        try {
            const { courses, failed } = await loadAllCourses(force, (done, total) => say(`すべての講義の資料を集めています… ${done}/${total}`));
            this.nodes.all = courses.filter(item => item.children?.length);
            this.gathered = true;
            if (force && this.course) void this.callbacks.onRefresh?.();
            this.notice = failed ? `${failed}件の講義は更新できませんでした` : '';
        } catch (error) {
            logger.error('全講義の資料を取得できませんでした', error);
            this.allLoaded = false;
            this.notice = '資料を取得できませんでした。再読み込みしてください。';
        }
        if (this.place === 'all' || this.place === 'recent') this.setRoot();
        this.render();
    }

    /** つないだフォルダの中身を、元の講義に合わせる */
    private async syncLinks(force: boolean): Promise<void> {
        if (!this.entries.some(entry => entry.link || entry.file?.courseId)) return;
        try {
            const { courses, failed } = await loadLinkedCourses(this.entries, force);
            this.linked = courses;
            this.renewAll(courses);
            if (force && this.course) void this.callbacks.onRefresh?.();
            this.notice = failed ? `${failed}件の講義は更新できませんでした` : '';
            this.setPersonal(this.entries);
            if (this.place === 'all' || this.place === 'recent') { this.setRoot(); this.render(); }
            this.refreshDetails();
        } catch (error) {
            logger.error('つないだフォルダを更新できませんでした', error);
        }
    }

    private courseOf(item: Item): { id?: string; name?: string } {
        for (let at: Item | undefined = item; at; at = at.parent) if (at.node.courseId) return { id: at.node.courseId, name: at.node.courseName };
        return {};
    }

    private detail(node: TreeNode): NussDetail | undefined {
        const key = nussKey(node);
        return key ? this.nuss[key] : undefined;
    }
    private size = (node: TreeNode) => isNuss(node) ? this.detail(node)?.size : node.size;

    private compare = (a: Item, b: Item): number => {
        if (isFolder(a) !== isFolder(b)) return isFolder(a) ? -1 : 1;
        const { key, dir } = this.view.sort;
        const byName = collator.compare(a.node.name, b.node.name);
        const order = key === 'name' ? byName
            : key === 'kind' ? collator.compare(fileKind(a.node, this.detail(a.node)), fileKind(b.node, this.detail(b.node)))
            : key === 'size' ? (this.size(a.node) ?? -1) - (this.size(b.node) ?? -1)
            : (a.node.modified ?? -1) - (b.node.modified ?? -1);
        return order * dir || byName;
    };

    // ---- 表示 ----

    /** フォルダの階層ではなく、場所を添えた平らな一覧で出している */
    private get flat() { return this.query !== '' || this.place === 'recent'; }

    private listFlat(): Item[] {
        const all = [...this.items.values()].filter(item => item !== this.root);
        if (!this.query) {
            return all.filter(item => !isFolder(item)).sort((a, b) => (b.node.modified ?? 0) - (a.node.modified ?? 0)).slice(0, RECENT);
        }
        const words = plain(this.query).split(/\s+/);
        // 「電磁気 第4回」のように、講義名やフォルダ名と組み合わせても探せるようにする。
        return all.filter(item => {
            const name = plain(item.node.name);
            if (!words.some(word => name.includes(word))) return false;
            const path = name + ' ' + plain(this.location(item));
            return words.every(word => path.includes(word));
        });
    }

    private location(item: Item): string {
        const names: string[] = [];
        for (let at = item.parent; at && at !== this.root; at = at.parent) names.unshift(at.node.name);
        if (this.place === 'personal' && item.node.courseName) names.push(item.node.courseName);
        return names.join(' › ');
    }

    private render(): void {
        this.rows = [];
        const { expanded, current } = this.view;
        if (this.flat) {
            this.rows = this.listFlat().sort(this.compare).map(item => ({ item, depth: 0 }));
        } else {
            const walk = (items: Item[], depth: number) => [...items].sort(this.compare).forEach(item => {
                this.rows.push({ item, depth });
                if (expanded.has(item.key)) walk(item.children, depth + 1);
            });
            walk(this.items.get(current)!.children, 0);
        }
        this.hidden = Math.max(0, this.rows.length - MAX_ROWS);
        this.rows = this.rows.slice(0, MAX_ROWS);
        const visible = new Set(this.rows.map(row => row.item.key));
        this.selected.forEach(key => { if (!visible.has(key)) this.selected.delete(key); });
        if (!visible.has(this.cursor)) this.cursor = '';
        if (!visible.has(this.anchor)) this.anchor = '';

        const body = this.find('.cs-explorer-rows');
        body.replaceChildren(...this.rows.map((row, i) => this.renderRow(row, i)));
        if (!this.rows.length) {
            const empty = document.createElement('p');
            empty.className = 'cs-explorer-empty';
            empty.textContent = this.query ? '見つかりませんでした'
                : this.place === 'personal' ? (current ? 'このフォルダは空です' : '資料を左の「自分のフォルダ」へドラッグするか、右クリックして追加できます。元の資料はそのまま残ります。')
                : this.notice || '資料はありません';
            body.append(empty);
        }
        this.element.querySelectorAll<HTMLElement>('[data-sort]').forEach(head => {
            const active = head.dataset.sort === this.view.sort.key;
            head.setAttribute('aria-sort', active ? (this.view.sort.dir === 1 ? 'ascending' : 'descending') : 'none');
        });
        this.renderPath();
        this.renderSide();
        this.paint();
        this.lookUp();
    }

    private renderPath(): void {
        const path: Item[] = [];
        for (let item: Item | undefined = this.items.get(this.view.current); item; item = item.parent) path.unshift(item);
        this.find('.cs-explorer-path').replaceChildren(...path.map((item, index) => {
            const last = index === path.length - 1;
            const crumb = document.createElement(last ? 'span' : 'button');
            crumb.textContent = item.node.name;
            if (last) crumb.setAttribute('aria-current', 'location');
            else { crumb.setAttribute('type', 'button'); crumb.dataset.path = item.key; }
            return crumb;
        }));
        this.button('up').disabled = !this.view.current;
        this.searchBox.placeholder = `${places[this.place]}を検索`;
    }

    private renderSide(): void {
        const here = (place: Place, key = '') => this.place === place && (key ? this.view.current === key : place !== 'personal' || !this.view.current);
        const entry = (place: Place, name: Parameters<typeof icon>[0], label: string, key = '') => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'cs-explorer-place';
            button.dataset.place = place;
            button.dataset.key = key;
            button.innerHTML = icon(name);
            const text = document.createElement('span');
            text.textContent = button.title = label;
            button.append(text);
            if (here(place, key)) button.setAttribute('aria-current', 'true');
            return button;
        };
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'cs-explorer-tool';
        add.dataset.action = 'new-folder';
        add.title = '新しいフォルダ';
        add.setAttribute('aria-label', '自分のフォルダに新しいフォルダを作る');
        add.innerHTML = icon('plus');
        const personal = document.createElement('div');
        personal.className = 'cs-explorer-personal';
        personal.append(entry('personal', 'folder', places.personal), add);
        this.find('.cs-explorer-side').replaceChildren(
            ...(this.nodes.course ? [entry('course', 'file', places.course)] : []),
            entry('recent', 'clock', places.recent),
            entry('all', 'books', places.all),
            personal,
            ...this.entries.filter(item => !item.parent && !item.file)
                .sort((a, b) => collator.compare(a.name, b.name))
                .map(item => {
                    const button = entry('personal', 'folder', item.name, `/${item.id}`);
                    button.classList.add('is-child');
                    return button;
                }));
    }

    private renderRow({ item, depth }: Row, index: number): HTMLElement {
        const { node, key } = item;
        const detail = this.detail(node);
        const row = document.createElement('div');
        row.className = 'cs-explorer-row';
        row.id = `cs-explorer-row-${index}`;
        row.dataset.key = key;
        row.setAttribute('role', 'row');
        row.setAttribute('aria-level', String(depth + 1));
        row.classList.toggle('is-gone', !!detail?.gone);
        const cell = (text: string) => {
            const el = document.createElement('span');
            el.setAttribute('role', 'gridcell');
            el.textContent = text;
            row.append(el);
            return el;
        };
        const name = cell('');
        name.className = 'cs-explorer-name';
        name.style.setProperty('--depth', String(depth));
        if (isFolder(item)) {
            if (!this.flat) row.setAttribute('aria-expanded', String(this.view.expanded.has(key)));
            name.innerHTML = `<span class="cs-explorer-caret">${this.flat ? '' : icon('caret')}</span>${icon(node.type === 'course' ? 'books' : 'folder')}`;
        } else {
            name.innerHTML = `<span class="cs-explorer-caret"></span>${icon('file')}`;
        }
        // 資料名は本物のリンクにして、中クリックなどを使えるようにする。
        const label = document.createElement(node.url && !isFolder(item) ? 'a' : 'span');
        label.className = 'cs-explorer-label';
        label.textContent = node.name;
        label.title = node.name;
        label.draggable = true;
        if (label instanceof HTMLAnchorElement) {
            label.href = node.url!;
            label.target = '_blank';
            label.rel = 'noopener';
            label.tabIndex = -1;
        }
        name.append(label);
        const note = (className: string, text: string, title = '') => {
            const el = document.createElement('span');
            el.className = className;
            el.textContent = text;
            if (title) el.title = title;
            name.append(el);
            return el;
        };
        if (node.isNew) note('cs-explorer-new', '新着');
        if (!isFolder(item) && isSaved(this.saved, node)) {
            const mark = note('cs-explorer-saved', '', '保存済み');
            mark.innerHTML = icon('check');
            mark.setAttribute('role', 'img');
            mark.setAttribute('aria-label', '保存済み');
        }
        const where = this.flat || (this.place === 'personal' && (node.synced === 'root' || (!isFolder(item) && !node.synced))) ? this.location(item) : '';
        if (node.synced === 'missing') note('cs-explorer-new', '元のフォルダが見つかりません');
        if (where) note('cs-explorer-where', this.flat ? where : node.courseName || '', where);
        cell(formatModified(node.modified));
        cell(isFolder(item) ? '--' : formatSize(this.size(node)));
        const kind = cell(fileKind(node, detail));
        if (!isFolder(item) && isNuss(node)) {
            const badge = document.createElement('small');
            badge.textContent = 'NUSS';
            kind.append(badge);
        }
        return row;
    }

    /** 選択の見た目だけを更新する。行は作り直さない。 */
    private paint(): void {
        this.list.removeAttribute('aria-activedescendant');
        this.element.querySelectorAll<HTMLElement>('.cs-explorer-row').forEach(row => {
            row.setAttribute('aria-selected', String(this.selected.has(row.dataset.key!)));
            row.classList.toggle('is-cursor', row.dataset.key === this.cursor);
            if (row.dataset.key === this.cursor) this.list.setAttribute('aria-activedescendant', row.id);
        });
        this.button('rename').disabled = !this.canRename();
        const unsaved = this.unsavedFiles().length;
        this.button('unsaved').textContent = `未保存の${unsaved}件を保存`;
        // 全講義をまとめて落とす操作は件数が多すぎるので、講義に入ってから出す。
        this.button('unsaved').hidden = !unsaved || this.place === 'recent' || (this.place === 'all' && !this.view.current);
        this.button('unsaved').disabled = !!this.download;
        this.button('download').disabled = !!this.download || !this.selectedFiles().length;
        if (this.message) return this.say(this.message);
        const count = `${this.rows.length}項目${this.selected.size ? `中${this.selected.size}項目を選択` : ''}`;
        this.find('.cs-explorer-status').textContent = [count, this.hidden ? `ほか${this.hidden}項目は検索で絞り込んでください` : '', this.rows.length ? this.notice : '']
            .filter(Boolean).join('　');
    }

    private lookUp(): void {
        const urls = this.rows.map(({ item }) => nussKey(item.node)).filter((url): url is string => !!url);
        if (!urls.length) return;
        let waiting = false;
        void this.ready?.then(() => lookUpNuss(urls, this.nuss, found => {
            Object.assign(this.nuss, found);
            // 1 件ごとに並びが動かないよう、少しまとめて反映する。名前の入力中は待つ。
            if (waiting) return;
            waiting = true;
            setTimeout(() => { waiting = false; this.refreshDetails(); }, 300);
        })).catch(error => logger.warn('NUSS の情報を調べられませんでした', error));
    }

    private refreshDetails(): void {
        if (this.element.querySelector('.cs-explorer-input') || !this.menu.hidden || this.dragging.length) {
            setTimeout(() => this.refreshDetails(), 500);
            return;
        }
        this.render();
    }

    // ---- 選択と移動 ----

    private selectedItems(): Item[] {
        return this.rows.map(row => row.item).filter(item => this.selected.has(item.key));
    }

    /** 保存する資料。フォルダは中身をすべて含め、保存先でも講義とフォルダを分ける。 */
    private filesIn(items: Item[]): (ContentFile & { node: TreeNode })[] {
        const files = new Map<string, ContentFile & { node: TreeNode }>();
        const add = (item: Item, dir: string) => {
            const { node } = item;
            if (isFolder(item)) item.children.forEach(child => add(child, item === this.root ? dir : dir + dirName(node.name)));
            else if (node.url && !files.has(item.key)) {
                files.set(item.key, { url: node.url, filename: saveName(node), webLinkUrl: node.webLinkUrl, dir, node });
            }
        };
        items.forEach(item => {
            const course = this.place === 'personal' || item.node.type === 'course' ? undefined : this.courseOf(item).name;
            add(item, course ? dirName(course) : '');
        });
        return [...files.values()];
    }

    private selectedFiles() { return this.filesIn(this.selectedItems()); }

    /** 今いるフォルダの中で、まだ保存していない資料。別サイトへのリンクと、終わった共有は除く。 */
    private unsavedFiles() {
        return this.filesIn([this.items.get(this.view.current)!]).filter(({ node }) =>
            !isSaved(this.saved, node) && !this.detail(node)?.gone && (!node.webLinkUrl || isNuss(node)));
    }

    private select(key: string, mode: 'one' | 'toggle' | 'range' = 'one'): void {
        const index = (k: string) => this.rows.findIndex(row => row.item.key === k);
        if (mode === 'range' && this.anchor) {
            const [from, to] = [index(this.anchor), index(key)].sort((a, b) => a - b);
            this.selected = new Set(this.rows.slice(from, to + 1).map(row => row.item.key));
        } else {
            if (mode !== 'toggle') this.selected = new Set([key]);
            else if (!this.selected.delete(key)) this.selected.add(key);
            this.anchor = key;
        }
        this.cursor = key;
        this.paint();
        this.list.focus({ preventScroll: true });
        this.element.querySelector('.is-cursor')?.scrollIntoView?.({ block: 'nearest' });
        if (this.preview.isOpen) this.showPreview();
    }

    private toggle(key: string, open = !this.view.expanded.has(key)): void {
        if (open) this.view.expanded.add(key); else this.view.expanded.delete(key);
        this.render();
    }

    private go(key: string, from = ''): void {
        this.view.current = key;
        this.selected.clear();
        this.clearSearch();
        this.render();
        this.list.scrollTop = 0;
        if (from) this.select(from);
        this.list.focus({ preventScroll: true });
    }

    private up(): void {
        const here = this.items.get(this.view.current)!;
        if (here.parent) this.go(here.parent.key, here.key);
    }

    private open(key: string): void {
        const item = this.items.get(key);
        if (!item) return;
        // 「最近の更新」は平らな一覧なので、フォルダは「すべての講義」で開く。
        if (isFolder(item) && this.place === 'recent') this.goTo('all', key);
        else if (isFolder(item)) this.go(key);
        else if (!this.preview.isOpen && canPreview(withExtension(item.node.name, this.detail(item.node)?.name ?? item.node.original))) {
            if (this.cursor !== key) this.select(key);
            this.showPreview();
        } else this.openTab(item);
    }

    private openTab(item: Item): void {
        if (item.node.url) window.open(item.node.url, '_blank', 'noopener');
    }

    // ---- 操作 ----

    private onClick(e: MouseEvent): void {
        const target = e.target as HTMLElement;
        if (target.closest('.cs-explorer-menu')) return;
        this.closeMenu();
        this.settle();
        if (this.dragged) { e.preventDefault(); return; }
        if (target.closest('input, label.cs-explorer-search')) return;
        const button = target.closest<HTMLElement>('button');
        if (button?.dataset.place) return this.goTo(button.dataset.place as Place, button.dataset.key);
        if (button?.dataset.path !== undefined) return this.go(button.dataset.path);
        if (button?.dataset.sort) {
            const key = button.dataset.sort as SortKey, { sort } = this.view;
            this.view.sort = { key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 };
            return this.render();
        }
        switch (button?.dataset.action) {
            case 'up': return this.up();
            case 'rename': return this.rename();
            case 'reload': return void this.reload();
            case 'unsaved': return void this.save(this.unsavedFiles());
            case 'download': return void this.save(this.selectedFiles());
            case 'cancel': return this.download?.abort();
            case 'new-folder': return void this.newFolder();
        }
        const key = target.closest<HTMLElement>('.cs-explorer-row')?.dataset.key;
        if (!key) {
            if (target.closest('.cs-explorer-list')) { this.selected.clear(); this.paint(); }
            return;
        }
        e.preventDefault();
        if (target.closest('.cs-explorer-caret') && isFolder(this.items.get(key)!) && !this.flat) return this.toggle(key);
        // タッチではダブルクリックが使えないので、名前のタップで開く。
        const tapped = (e as PointerEvent).pointerType === 'touch' && !!target.closest('.cs-explorer-label');
        if (tapped || (e.detail === 2 && !e.metaKey && !e.ctrlKey && !e.shiftKey)) return this.open(key);
        this.select(key, e.shiftKey ? 'range' : e.metaKey || e.ctrlKey || (e as PointerEvent).pointerType === 'touch' ? 'toggle' : 'one');
    }

    private onKey(e: KeyboardEvent): void {
        if ((e.target as HTMLElement).closest('input, button') && !(this.preview.isOpen && e.key !== ' ' && e.key !== 'Enter')) return;
        this.settle();
        const command = e.metaKey || e.ctrlKey;
        // プレビュー中は、開いた資料を送る・閉じるキーだけを使う。隠れた一覧の選択や削除はしない。
        if (this.preview.isOpen && (command || ![' ', 'Escape', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter'].includes(e.key))) return;
        const index = this.rows.findIndex(row => row.item.key === this.cursor);
        const item = this.rows[index]?.item;
        const move = (to: number) => {
            const row = this.rows[Math.max(0, Math.min(this.rows.length - 1, to))];
            if (row) this.select(row.item.key, e.shiftKey ? 'range' : 'one');
        };
        if (command && e.key.toLowerCase() === 'a') {
            this.selected = new Set(this.rows.map(row => row.item.key));
            this.paint();
        } else if (command && e.key.toLowerCase() === 'f') this.searchBox.focus();
        else if (e.key === ' ' || (e.key === 'Escape' && this.preview.isOpen)) {
            if (this.preview.isOpen) this.closePreview(); else this.showPreview();
            e.stopPropagation();
        } else if (e.key === 'Delete' || (command && e.key === 'Backspace')) void this.remove();
        else if (e.key === 'Backspace' || (command && e.key === 'ArrowUp')) this.up();
        else if (command && e.key === 'ArrowDown') this.open(this.cursor);
        else if (command) return;
        else if (e.key === 'ArrowDown') move(index + 1);
        else if (e.key === 'ArrowUp') move(index < 0 ? this.rows.length - 1 : index - 1);
        else if (e.key === 'Home') move(0);
        else if (e.key === 'End') move(this.rows.length - 1);
        else if (e.key === 'Enter') this.open(this.cursor);
        else if (e.key === 'F2') this.rename();
        else if (e.key === 'ArrowRight' && item && isFolder(item) && !this.flat) this.toggle(item.key, true);
        else if (e.key === 'ArrowLeft' && item && !this.flat) {
            if (this.view.expanded.has(item.key)) this.toggle(item.key, false);
            else if (item.parent && item.parent.key !== this.view.current) this.select(item.parent.key);
        } else return;
        e.preventDefault();
    }

    /** 空いた所からのドラッグで範囲選択する。資料名からのドラッグは、自分のフォルダへの追加に使う。 */
    private onPointerDown(e: PointerEvent): void {
        this.dragged = false;
        const target = e.target as HTMLElement;
        if (e.button !== 0 || e.pointerType === 'touch' || target.closest('.cs-explorer-label, .cs-explorer-caret, .cs-explorer-head, input')) return;
        const list = this.list;
        const bounds = list.getBoundingClientRect();
        if (e.clientX - bounds.left > list.clientWidth) return; // スクロールバー
        const point = (event: PointerEvent) => ({ x: event.clientX - bounds.left, y: event.clientY - bounds.top + list.scrollTop });
        const start = point(e);
        const before = e.shiftKey || e.metaKey || e.ctrlKey ? new Set(this.selected) : new Set<string>();
        const box = document.createElement('div');
        box.className = 'cs-explorer-box';
        const onMove = (event: PointerEvent) => {
            const now = point(event);
            if (!this.dragged && Math.hypot(now.x - start.x, now.y - start.y) < 5) return;
            this.dragged = true;
            if (event.clientY > bounds.bottom - 20) list.scrollTop += 12;
            if (event.clientY < bounds.top + 40) list.scrollTop -= 12;
            const top = Math.min(start.y, now.y), bottom = Math.min(Math.max(start.y, now.y), list.scrollHeight - 1);
            Object.assign(box.style, {
                left: `${Math.max(0, Math.min(start.x, now.x))}px`, top: `${Math.max(0, top)}px`,
                width: `${Math.abs(Math.min(now.x, list.clientWidth - 1) - start.x)}px`, height: `${bottom - Math.max(0, top)}px`,
            });
            if (!box.isConnected) list.append(box);
            this.selected = new Set(before);
            list.querySelectorAll<HTMLElement>('.cs-explorer-row').forEach(row => {
                if (row.offsetTop < bottom && row.offsetTop + row.offsetHeight > top) {
                    this.selected.add(row.dataset.key!);
                    this.cursor = this.anchor = row.dataset.key!;
                }
            });
            this.paint();
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            box.remove();
            if (this.dragged) list.focus({ preventScroll: true });
            // 直後の click で選択が消えないようにする。
            setTimeout(() => { this.dragged = false; });
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }

    private addDragListeners(): void {
        /** 落とせる場所（自分のフォルダと、その中のフォルダ）なら id を返す */
        const drop = (e: DragEvent): { element: HTMLElement; id: string } | undefined => {
            if (!this.dragging.length) return undefined;
            const target = e.target as HTMLElement;
            const side = target.closest<HTMLElement>('[data-place=personal]');
            if (side) {
                const id = side.dataset.key!.slice(1);
                return this.entries.some(entry => entry.id === id && entry.link) ? undefined : { element: side, id };
            }
            const row = this.place === 'personal' ? target.closest<HTMLElement>('.cs-explorer-row') : null;
            const item = row && this.items.get(row.dataset.key!);
            return row && item && isFolder(item) && !item.node.synced && !this.dragging.includes(item) ? { element: row, id: item.node.nodeId! } : undefined;
        };
        const clear = () => this.element.querySelectorAll('.is-drop').forEach(el => el.classList.remove('is-drop'));
        this.element.addEventListener('dragstart', e => {
            const key = (e.target as HTMLElement).closest?.<HTMLElement>('.cs-explorer-row')?.dataset.key;
            if (!key) return;
            if (!this.selected.has(key)) this.select(key);
            this.dragging = this.selectedItems();
            this.element.classList.add('is-dragging');
            e.dataTransfer!.effectAllowed = 'copyMove';
            e.dataTransfer!.setData('text/plain', this.dragging.map(item => item.node.name).join('\n'));
        });
        this.element.addEventListener('dragover', e => {
            clear();
            const to = drop(e);
            if (!to) return;
            e.preventDefault();
            to.element.classList.add('is-drop');
        });
        this.element.addEventListener('drop', e => {
            const to = drop(e);
            if (!to) return;
            e.preventDefault();
            void this.putInto(to.id, this.dragging);
        });
        this.element.addEventListener('dragend', () => {
            clear();
            this.dragging = [];
            this.element.classList.remove('is-dragging');
        });
    }

    // ---- 自分のフォルダ ----

    private async personalChange(change: Promise<PersonalEntry[]>): Promise<boolean> {
        try {
            this.setPersonal(await change);
            this.render();
            return true;
        } catch (error) {
            logger.error('自分のフォルダを保存できませんでした', error);
            alert(`自分のフォルダを保存できませんでした。${error instanceof Error ? error.message : ''}`);
            this.setPersonal(await loadPersonal().catch(() => this.entries)); // 別のタブで変わった分に合わせる
            this.render();
            return false;
        }
    }

    private async putInto(id: string, items: Item[]): Promise<void> {
        const name = this.entries.find(entry => entry.id === id)?.name ?? places.personal;
        // つないだフォルダの中身は動かせないので、そこからはショートカットを足す。
        const own = items.filter(item => this.isOwn(item));
        const move = own.length > 0;
        const nodes = items.filter(item => !own.includes(item)).map(item => {
            const { id: courseId, name: courseName } = this.courseOf(item);
            return { ...item.node, courseId, courseName };
        });
        const change = async () => {
            const entries = move ? await movePersonal(own.map(item => item.node.nodeId!), id) : this.entries;
            return nodes.length ? addToPersonal(id, nodes) : entries;
        };
        const done = await this.personalChange(change());
        if (done) this.say(`「${name}」に${move ? '移しました' : '追加しました'}`);
    }

    /** 自分のフォルダの中で、名前の変更や移動ができるもの */
    private isOwn = (item: Item) => this.place === 'personal' && item.node.synced !== 'inside';

    private async newFolder(items: Item[] = []): Promise<void> {
        const here = this.items.get(this.view.current)?.node;
        const parent = this.place === 'personal' && !items.length && !here?.synced ? here?.nodeId ?? '' : '';
        const nodes = items.map(item => {
            const { id: courseId, name: courseName } = this.courseOf(item);
            return { ...item.node, courseId, courseName };
        });
        try {
            const { entries, id } = await createPersonalFolder(parent);
            this.setPersonal(nodes.length ? await addToPersonal(id, nodes) : entries);
            if (this.place !== 'personal' || nodes.length || here?.synced) this.goTo('personal');
            this.clearSearch();
            this.render();
            const item = [...this.items.values()].find(({ node }) => node.nodeId === id);
            if (!item) return;
            this.select(item.key);
            this.rename();
        } catch (error) {
            logger.error('フォルダを作れませんでした', error);
            alert('フォルダを作れませんでした');
        }
    }

    private async remove(): Promise<void> {
        const items = this.selectedItems().filter(this.isOwn);
        if (!items.length) return;
        if (items.some(item => item.children.length && !item.node.synced) && !confirm('フォルダと中のショートカットを消します。元の資料は消えません。')) return;
        await this.personalChange(removePersonal(items.map(item => item.node.nodeId!), this.entries));
    }

    // ---- メニュー ----

    private onMenu(e: MouseEvent): void {
        const target = e.target as HTMLElement;
        if (target.closest('.cs-explorer-menu')) return e.preventDefault();
        if (!target.closest('.cs-explorer-list') || target.closest('input')) return;
        e.preventDefault();
        const key = target.closest<HTMLElement>('.cs-explorer-row')?.dataset.key;
        if (!key) { this.selected.clear(); this.paint(); }
        else if (!this.selected.has(key)) this.select(key);
        else this.cursor = key; // 「プレビュー」は、右クリックした資料を開く
        this.openMenu(e.clientX, e.clientY);
    }

    private menuItems(): MenuItem[] {
        const items = this.selectedItems();
        const only = items.length === 1 ? items[0] : undefined;
        const personal = this.place === 'personal';
        const own = items.length > 0 && items.every(this.isOwn);
        if (!items.length) {
            return [
                ...(personal ? [{ label: '新しいフォルダ', run: () => void this.newFolder() }] : []),
                { label: 'すべて選択', disabled: !this.rows.length, run: () => { this.selected = new Set(this.rows.map(row => row.item.key)); this.paint(); } },
                { label: '再読み込み', run: () => void this.reload() },
            ];
        }
        const files = this.selectedFiles();
        const saved = files.length > 0 && files.every(({ node }) => isSaved(this.saved, node));
        const course = only && this.courseOf(only).id;
        const folders: MenuItem[] = [];
        const walk = (parent: string, depth: number) => this.entries.filter(entry => entry.parent === parent && !entry.file && !entry.link)
            .sort((a, b) => collator.compare(a.name, b.name)).forEach(entry => {
                folders.push({ label: '　'.repeat(depth) + entry.name, run: () => void this.putInto(entry.id, items) });
                walk(entry.id, depth + 1);
            });
        if (!own) walk('', 0);
        return [
            ...(only && isFolder(only) ? [{ label: '開く', run: () => this.open(only.key) }] : []),
            ...(only && !isFolder(only) ? [{ label: 'プレビュー', run: () => this.showPreview() }, { label: '新しいタブで開く', run: () => this.openTab(only) }] : []),
            { label: 'ダウンロード', disabled: !files.length || !!this.download, run: () => void this.save(files) },
            { label: saved ? '未保存に戻す' : '保存済みにする', disabled: !files.length, run: () => void this.mark(files, !saved) },
            'line',
            ...(own ? [] : [
                { heading: '自分のフォルダに追加' }, ...folders,
                { label: '新しいフォルダに追加', run: () => void this.newFolder(items) }, 'line' as const,
            ]),
            ...(course && this.place !== 'course' ? [{ label: '元の講義を開く', run: () => { window.open(`/portal/site/${course}`, '_blank', 'noopener'); } }] : []),
            ...(this.canRename() ? [{ label: '名前を変更', run: () => this.rename() }] : []),
            ...(own ? [{ label: '自分のフォルダから外す', run: () => void this.remove() }] : []),
        ];
    }

    private openMenu(x: number, y: number): void {
        const items = this.menuItems();
        while (items[items.length - 1] === 'line') items.pop();
        const menu = this.menu;
        menu.replaceChildren(...items.map(item => {
            if (item === 'line') return document.createElement('hr');
            if ('heading' in item) {
                const heading = document.createElement('div');
                heading.className = 'cs-explorer-menu-heading';
                heading.textContent = item.heading;
                return heading;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'menuitem');
            button.textContent = item.label;
            button.disabled = !!item.disabled;
            button.addEventListener('click', () => { this.closeMenu(); item.run(); });
            return button;
        }));
        menu.hidden = false;
        const box = this.element.getBoundingClientRect();
        menu.style.left = `${Math.max(4, Math.min(x - box.left, box.width - menu.offsetWidth - 4))}px`;
        menu.style.top = `${Math.max(4, Math.min(y - box.top, box.height - menu.offsetHeight - 4))}px`;
        const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
        buttons[0]?.focus({ preventScroll: true });
        menu.onkeydown = e => {
            const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length].focus();
        };
        document.addEventListener('pointerdown', this.onOutside, true);
    }

    private onOutside = (e: Event) => { if (!this.menu.contains(e.target as Node)) this.closeMenu(); };
    private closeMenu(): void {
        this.menu.hidden = true;
        document.removeEventListener('pointerdown', this.onOutside, true);
    }

    // ---- 名前、プレビュー、保存 ----

    private canRename(): boolean {
        const items = this.selectedItems();
        return items.length === 1 && !!items[0].node.nodeId && (this.place === 'course' || this.isOwn(items[0]));
    }

    private rename(): void {
        if (!this.canRename()) return;
        const { key, node } = this.selectedItems()[0];
        const row = Array.from(this.element.querySelectorAll<HTMLElement>('.cs-explorer-row')).find(el => el.dataset.key === key);
        const label = row?.querySelector<HTMLElement>('.cs-explorer-label');
        if (!label) return;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = node.name;
        input.className = 'cs-explorer-input';
        input.setAttribute('aria-label', '名前');
        let done = false;
        const finish = (save: boolean, refocus: boolean) => {
            if (done) return;
            done = true;
            const name = input.value.trim();
            input.replaceWith(label);
            if (save && name && name !== node.name) {
                if (this.place === 'personal') void this.personalChange(renamePersonal(node.nodeId!, name));
                else if (!this.callbacks.onRename(node.nodeId!, name)) alert('名前を変更できませんでした');
            }
            if (refocus) this.list.focus({ preventScroll: true });
        };
        input.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.isComposing) return; // 日本語の変換を確定する Enter
            if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); finish(e.key === 'Enter', true); }
        });
        input.addEventListener('blur', () => finish(true, false));
        label.replaceWith(input);
        input.focus();
        const dot = node.name.lastIndexOf('.');
        input.setSelectionRange(0, node.type === 'file' && dot > 0 ? dot : node.name.length);
    }

    private showPreview(): void {
        const node = this.items.get(this.cursor)?.node;
        this.previewing = this.items.get(this.cursor);
        if (!node?.url || node.type !== 'file') { this.preview.close(); return; }
        const size = this.size(node);
        this.preview.show({
            file: { url: node.url, webLinkUrl: node.webLinkUrl, filename: node.name },
            name: withExtension(node.name, this.detail(node)?.name ?? node.original), nuss: isNuss(node), size, sizeText: formatSize(size),
        });
    }

    private closePreview(): void {
        this.preview.close();
        this.list.focus({ preventScroll: true });
    }

    private async reload(): Promise<void> {
        const button = this.button('reload');
        button.disabled = true;
        try {
            if (this.place === 'course') await this.callbacks.onReload();
            else if (this.place === 'personal') { await this.personalChange(loadPersonal()); await this.syncLinks(true); }
            else await this.loadAll(true);
        } finally { button.disabled = false; }
    }

    private async mark(files: { node: TreeNode }[], value: boolean): Promise<void> {
        try {
            this.saved = await markSaved(files.map(file => file.node), value);
            this.render();
        } catch (error) {
            logger.error('保存済みの印を記録できませんでした', error);
        }
    }

    /** 下の欄に短く知らせる。次の操作で件数の表示に戻る。 */
    private say(text: string): void {
        this.message = text;
        this.find('.cs-explorer-status').textContent = text;
    }

    private settle(): void {
        if (!this.message || this.download) return;
        this.message = '';
        this.paint();
    }

    private async save(files: (ContentFile & { node: TreeNode })[]): Promise<void> {
        if (!files.length || this.download) return;
        const abort = this.download = new AbortController();
        const progress = this.find<HTMLProgressElement>('.cs-explorer-progress');
        const cancel = this.button('cancel');
        progress.hidden = cancel.hidden = false;
        progress.value = 0;
        this.say('保存先を選んでください');
        this.paint();
        let message = '';
        try {
            const count = await downloadFiles(files, {
                signal: abort.signal,
                onProgress: ({ index, total, name, loaded, size }: DownloadProgress) => {
                    progress.value = (index + (size ? Math.min(1, loaded / size) : 0)) / total;
                    const amount = size ? `（${formatSize(loaded)} / ${formatSize(size)}）` : loaded ? `（${formatSize(loaded)}）` : '';
                    this.say(`${index + 1}/${total}件目　${name}${amount}`);
                },
                onSaved: done => void this.mark(done as (ContentFile & { node: TreeNode })[], true),
            });
            if (count) message = `${count}件を保存しました`;
        } catch (error) {
            if (abort.signal.aborted) message = '保存を中止しました';
            else {
                logger.error('ダウンロードエラー:', error);
                alert('ダウンロード中にエラーが発生しました。');
            }
        } finally {
            this.download = undefined;
            this.message = message;
            progress.hidden = cancel.hidden = true;
            this.render();
        }
    }
}
