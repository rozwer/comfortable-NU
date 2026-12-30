import { isAway } from "../storage";

/**
 * TACTフォルダ機能のファイルストレージ管理
 * ファイルシステムノードの型定義とローカルストレージ操作
 */
/**
 * ファイルシステムノードの型定義とローカルストレージ管理
 */

export interface FileSystemNode {
    id: string;
    originalName: string;
    displayName: string; // 変更後ファイル名
    type: 'file' | 'folder';
    url?: string;
    webLinkUrl?: string; // NUSSファイルのNextcloud共有URL
    originalContainer: string;
    displayContainer: string; // 変更後コンテナ
    visible: boolean; // 表示/非表示
    numChildren: number;
    children: string[]; // 子ノードのIDリスト
    parentId?: string; // 親ノードID
    metadata: {
        size?: number;
        lastModified?: string;
        contentType?: string;
    };
    localChanges: {
        moved: boolean;
        renamed: boolean;
        hidden: boolean;
    };
}

/** Sakai の日時は UTC の yyyyMMddHHmmssSSS。ISO 形式とエポックミリ秒も受け付ける。 */
export function parseContentTime(value: unknown): number | undefined {
    const text = String(value ?? '');
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{3}$/.exec(text);
    const time = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
        : /^\d{12,13}$/.test(text) ? Number(text) : Date.parse(text);
    return Number.isFinite(time) ? time : undefined;
}

/** フォルダの表示名と、中の資料の道筋に出る名前は違うことがある。道筋の名前は URL の最後にある。 */
export function lastSegment(url: string | undefined): string | undefined {
    const segment = url?.split(/[?#]/)[0].split('/').filter(Boolean).pop();
    try {
        return segment && decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

export class FileStorage {
    private static readonly STORAGE_KEY_PREFIX = 'tact-file-system';
    private nodes: Map<string, FileSystemNode> = new Map();
    private currentSiteId: string | null = null;

    /**
     * 現在のサイトIDを設定
     */
    setSiteId(siteId: string): void {
        if (this.currentSiteId !== siteId) {
            this.currentSiteId = siteId;
            this.loadFromStorage();
        }
    }

    /**
     * 現在のサイト用のストレージキーを取得
     */
    private getStorageKey(): string {
        if (!this.currentSiteId) {
            return `${FileStorage.STORAGE_KEY_PREFIX}-default`;
        }
        return `${FileStorage.STORAGE_KEY_PREFIX}-${this.currentSiteId}`;
    }

    /**
     * 同じフォルダに同じ名前のものがあれば、2 つ目からは道筋の名前を ID に足して分ける。1 つ目は、前に変えた名前を引き継げるよう元の ID のまま。
     * 前に取り込んだものは URL で見分け、先生が TACT で名前を変えても元の ID のままにする。付けた表示名も、自分のフォルダからのリンクも切れない。
     */
    createNodes(items: any[]): FileSystemNode[] {
        const groups = new Map<string, any[]>();
        items.forEach(item => { const id = this.generateId(item); groups.set(id, [...(groups.get(id) ?? []), item]); });
        const ids = new Map<any, string>();
        // 前に取り込んだものは、同名の片方が消えても元の ID のままにする。変えた名前がもう一方へ移らない。
        const known = new Map(this.getAllNodes().map(node => [node.url, node.id]));
        groups.forEach((same, id) => {
            const taken = new Set<string>();
            same.forEach(item => {
                const old = known.get(item.url);
                if (!item.url || !old || taken.has(old)) return;
                ids.set(item, old);
                taken.add(old);
            });
            // 消えた資料に付けた名前を、あとから足された同名の別の資料に引き継がない。
            const before = this.nodes.get(id)?.url;
            if (before && !same.some(({ url }) => url === before)) taken.add(id);
            const own = (item: any) => lastSegment(item.url) === item.title ? 0 : 1;
            same.filter(item => !ids.has(item)).sort((a, b) => own(a) - own(b) || String(a.url).localeCompare(String(b.url)))
                .forEach((item, index) => {
                    const free = taken.has(id) ? `${id}#${lastSegment(item.url) ?? index}` : id;
                    ids.set(item, free);
                    taken.add(free);
                });
        });
        return items.map(item => this.createNodeFromApiData(item, undefined, ids.get(item)));
    }

    /**
     * APIデータからFileSystemNodeを作成
     */
    createNodeFromApiData(item: any, containerId?: string, id = this.generateId(item)): FileSystemNode {
        const isFolder = item.type === 'collection';
        
        // 既存のノードがあるかチェック（名前変更などの情報を保持）
        const existingNode = this.nodes.get(id);
        
        return {
            id,
            originalName: item.title || item.name || 'Unnamed',
            // 自分で付けた名前だけを引き継ぐ。付けていなければ、TACT での今の名前を出す。
            displayName: (existingNode && existingNode.displayName !== existingNode.originalName && existingNode.displayName) || item.title || item.name || 'Unnamed',
            type: isFolder ? 'folder' : 'file',
            url: item.url,
            webLinkUrl: item.webLinkUrl,
            originalContainer: item.container || '/',
            displayContainer: existingNode?.displayContainer || item.container || '/',
            visible: existingNode?.visible ?? true,
            numChildren: item.numChildren || 0,
            children: existingNode?.children || [],
            parentId: containerId,
            metadata: {
                contentType: item.contentType,
                size: item.type !== 'collection' && Number.isFinite(Number(item.size ?? NaN)) ? Number(item.size) : undefined,
                lastModified: item.modifiedDate || item.modifiedTime
            },
            localChanges: existingNode?.localChanges || {
                moved: false,
                renamed: false,
                hidden: false
            }
        };
    }

    /**
     * ノードを保存
     */
    saveNode(node: FileSystemNode): void {
        this.nodes.set(node.id, node);
        this.saveToStorage();
    }

    /**
     * 全ノードを保存
     */
    saveNodes(nodes: FileSystemNode[]): void {
        this.nodes.clear();
        nodes.forEach(node => this.nodes.set(node.id, node));
        this.saveToStorage();
    }

    /**
     * ノードを取得
     */
    getNode(id: string): FileSystemNode | undefined {
        return this.nodes.get(id);
    }

    /**
     * 全ノードを取得
     */
    getAllNodes(): FileSystemNode[] {
        return Array.from(this.nodes.values());
    }

    /**
     * ルートノードを取得
     */
    getRootNodes(): FileSystemNode[] {
        return this.getAllNodes().filter(node => !node.parentId);
    }

    /**
     * 指定したノードの子ノードを取得
     */
    getChildNodes(parentId: string): FileSystemNode[] {
        const parentNode = this.nodes.get(parentId);
        if (!parentNode) return [];
        
        return parentNode.children.map(childId => this.nodes.get(childId)).filter(node => node !== undefined) as FileSystemNode[];
    }

    /**
     * ローカルストレージから読み込み
     */
    loadFromStorage(): void {
        try {
            const stored = localStorage.getItem(this.getStorageKey());
            if (stored) {
                const data = JSON.parse(stored);
                if (data && typeof data === 'object' && !Array.isArray(data)) {
                    // 各エントリが FileSystemNode の必須フィールドを持つか検証
                    const validEntries = Object.entries(data).filter(([, v]: [string, any]) =>
                        v && typeof v === 'object' && typeof v.id === 'string' && typeof v.originalName === 'string'
                    );
                    this.nodes = new Map(validEntries as [string, FileSystemNode][]);
                } else {
                    console.warn('Invalid file storage data format, resetting');
                    this.nodes.clear();
                }
            } else {
                this.nodes.clear();
            }
        } catch (error) {
            console.error('Failed to load from storage:', error);
            this.nodes.clear();
        }
    }

    /**
     * ローカルストレージに保存。失敗時はメモリ上の変更を元に戻す。
     */
    private saveToStorage(): boolean {
        if (isAway()) return false;
        // ロールバック用にスナップショットを保持
        const snapshot = new Map(this.nodes);
        try {
            const data = Object.fromEntries(this.nodes);
            localStorage.setItem(this.getStorageKey(), JSON.stringify(data));
            return true;
        } catch (error) {
            // 保存失敗時はメモリ状態をロールバック
            this.nodes = snapshot;
            if (error instanceof DOMException && error.name === 'QuotaExceededError') {
                console.error('localStorage quota exceeded. Consider clearing old site data.');
            } else {
                console.error('Failed to save to storage:', error);
            }
            return false;
        }
    }

    /**
     * 一意のIDを生成
     */
    private generateId(item: any): string {
        return `${item.container || '/'}/${item.title || item.name || 'unnamed'}`.replace(/\/+/g, '/');
    }

    /**
     * ノードの表示名を変更
     */
    renameNode(id: string, newDisplayName: string): boolean {
        // 別のタブで変えた名前を消さないよう、今の保存内容を読んでから変える。
        const mine = this.nodes.get(id);
        this.loadFromStorage();
        const node = this.nodes.get(id) ?? mine;
        if (!node) return false;
        // この画面を開いた後に資料が入れ替わり、同じ ID が別の資料を指していることがある。
        if (mine?.url && node.url && mine.url !== node.url) return false;
        this.nodes.set(id, node);

        const { displayName } = node;
        node.displayName = newDisplayName;
        node.localChanges.renamed = node.displayName !== node.originalName;
        if (this.saveToStorage()) return true;
        node.displayName = displayName;
        node.localChanges.renamed = displayName !== node.originalName;
        return false;
    }

    /**
     * ノードを新しい場所に移動
     */
    moveNode(nodeId: string, newContainer: string): boolean {
        // IDベースでの検索
        let node = this.nodes.get(nodeId);
        
        // 見つからない場合は名前ベースで検索
        if (!node) {
            const decodedId = this.decodeNodeId(nodeId);
            node = Array.from(this.nodes.values()).find(n => n.originalName === decodedId || n.displayName === decodedId);
        }
        
        if (!node) return false;

        // 新しいコンテナパスを正規化
        const normalizedContainer = newContainer.startsWith('/') ? newContainer : `/${newContainer}`;
        
        node.displayContainer = normalizedContainer;
        node.localChanges.moved = node.displayContainer !== node.originalContainer;
        this.saveToStorage();
        return true;
    }

    /**
     * ノードの親を変更
     */
    changeNodeParent(nodeId: string, newParentId?: string): boolean {
        let node = this.nodes.get(nodeId);
        
        if (!node) {
            const decodedId = this.decodeNodeId(nodeId);
            node = Array.from(this.nodes.values()).find(n => n.originalName === decodedId || n.displayName === decodedId);
        }
        
        if (!node) return false;

        // 古い親から削除
        if (node.parentId) {
            const oldParent = this.nodes.get(node.parentId);
            if (oldParent) {
                oldParent.children = oldParent.children.filter(id => id !== nodeId);
            }
        }

        // 新しい親に追加
        if (newParentId) {
            const newParent = this.nodes.get(newParentId);
            if (newParent) {
                if (!newParent.children.includes(nodeId)) {
                    newParent.children.push(nodeId);
                }
                node.parentId = newParentId;
                // 親のコンテナパスを基にして新しいコンテナパスを設定
                node.displayContainer = `${newParent.displayContainer}/${newParent.displayName}`;
            }
        } else {
            node.parentId = undefined;
            node.displayContainer = '/';
        }

        node.localChanges.moved = node.displayContainer !== node.originalContainer;
        this.saveToStorage();
        return true;
    }

    /**
     * ノードの可視性を切り替え
     */
    toggleNodeVisibility(nodeId: string): boolean {
        let node = this.nodes.get(nodeId);
        
        if (!node) {
            const decodedId = this.decodeNodeId(nodeId);
            node = Array.from(this.nodes.values()).find(n => n.originalName === decodedId || n.displayName === decodedId);
        }
        
        if (!node) return false;

        node.visible = !node.visible;
        node.localChanges.hidden = !node.visible;
        this.saveToStorage();
        return true;
    }

    /**
     * ノードIDをデコード
     */
    private decodeNodeId(id: string): string {
        try {
            return decodeURIComponent(atob(id));
        } catch {
            return id;
        }
    }

    /**
     * ストレージをクリア
     */
    clearStorage(): void {
        this.nodes.clear();
        if (this.currentSiteId) {
            localStorage.removeItem(this.getStorageKey());
        }
    }

    /**
     * 全サイトのストレージをクリア
     */
    clearAllStorage(): void {
        this.nodes.clear();
        // tact-file-system で始まるすべてのキーを削除
        const keysToDelete: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(FileStorage.STORAGE_KEY_PREFIX)) {
                keysToDelete.push(key);
            }
        }
        keysToDelete.forEach(key => localStorage.removeItem(key));
    }
}
