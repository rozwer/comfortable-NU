/**
 * TACT APIとの統合機能
 * コンテンツ構造の解析とフォルダ管理API
 */
/**
 * TACT API integration for content structure analysis
 */
import { FileStorage, FileSystemNode, lastSegment, parseContentTime } from './file-storage';
import { withExtension } from '../shared/tree-ui';

/** 種類を調べるための名前。題に拡張子が無い資料は、URL の末尾のファイル名を使う。 */
const originalOf = ({ originalName, url, webLinkUrl }: FileSystemNode) =>
    webLinkUrl || withExtension(originalName, lastSegment(url)) === originalName ? originalName : lastSegment(url)!;

export interface TactContentItem {
    title: string;
    type: string;
    container: string;
    url?: string;
    webLinkUrl?: string; // NUSSファイルのNextcloud共有URL
    numChildren?: number;
    name?: string;
    size?: number | string;
    modifiedDate?: string;
}

export interface FolderTreeNode {
    /** 表示名を変える前の名前 */
    original?: string;
    name: string;
    type: 'folder' | 'file';
    children?: FolderTreeNode[];
    url?: string;
    webLinkUrl?: string; // NUSSファイルのNextcloud共有URL
    numChildren?: number;
    isContainer?: boolean;
    system?: boolean;
    nodeId?: string; // ストレージのノードIDを保持
    size?: number;
    modified?: number;
}

/** 講義の資料より上の道筋（/content/group/講義ID） */
const SYSTEM = /^(\/content)?(\/group(-user)?(\/[^/]+)?)?$/;

/**
 * TACT APIから講義コンテンツを取得
 */
export class TactApiClient {
    private fileStorage: FileStorage;

    constructor() {
        this.fileStorage = new FileStorage();
        // 初期化時はストレージは読み込まない（サイトIDが設定されてから読み込む）
    }

    /** 取得した資料一覧を取り込む。変更した表示名は残す。 */
    setContent(siteId: string, items: TactContentItem[]): void {
        this.fileStorage.setSiteId(siteId);
        this.fileStorage.loadFromStorage(); // 別のタブで変えた名前を取り込む
        this.fileStorage.saveNodes(this.fileStorage.createNodes(items));
    }

    /**
     * ストレージからファイルツリーを構築
     */
    buildFileTreeFromStorage(): FolderTreeNode {
        return this.buildTree(this.fileStorage.getAllNodes().filter(node => node.visible));
    }

    buildFileTree(items: TactContentItem[]): FolderTreeNode {
        return this.buildTree(this.fileStorage.createNodes(items));
    }

    private buildTree(nodes: FileSystemNode[]): FolderTreeNode {
        // 元のパスで階層を組み立てる。表示名を変更しても子ファイルは元のフォルダに残す。
        const root: FolderTreeNode = { name: 'Root', type: 'folder', children: [] };
        const folders = new Map<string, FolderTreeNode>();
        for (const node of nodes) {
            let parent = root;
            let path = '';
            const parts = node.displayContainer.split('/').filter(Boolean);
            if (node.type === 'folder') parts.push(lastSegment(node.url) ?? node.originalName);
            for (const part of parts) {
                path += '/' + part;
                let folder = folders.get(path);
                if (!folder) {
                    folder = { type: 'folder', name: part, children: [], isContainer: true, ...(SYSTEM.test(path) && { system: true }) };
                    folders.set(path, folder);
                    parent.children!.push(folder);
                }
                parent = folder;
            }
            if (node.type === 'folder') {
                parent.name = node.displayName;
                parent.isContainer = false;
                parent.nodeId = node.id;
                parent.numChildren = node.numChildren;
                parent.modified = parseContentTime(node.metadata?.lastModified);
            } else {
                parent.children!.push({
                    name: node.displayName, original: originalOf(node), type: 'file', nodeId: node.id,
                    url: node.url, webLinkUrl: node.webLinkUrl,
                    size: node.webLinkUrl ? undefined : node.metadata?.size /* リンクの size は URL の文字数 */, modified: parseContentTime(node.metadata?.lastModified)
                });
            }
        }
        return root;
    }

    /**
     * 現在のページからサイトIDを取得
     */
    getCurrentSiteId(): string | null {
        // URLからサイトIDを抽出
        const match = location.pathname.match(/\/portal\/site-?[a-z]*\/([^/]+)/);
        if (match) {
            return match[1];
        }

        // ページ内からサイトIDを探す
        const siteIdElement = document.querySelector('[data-site-id]') || 
                             document.querySelector('#siteId') ||
                             document.querySelector('input[name="siteId"]');
        
        if (siteIdElement) {
            return siteIdElement.getAttribute('data-site-id') || 
                   (siteIdElement as HTMLInputElement).value;
        }

        return null;
    }

    /**
     * サイトIDを設定
     */
    setSiteId(siteId: string): void {
        this.fileStorage.setSiteId(siteId);
    }

    /**
     * ファイル/フォルダ名を変更
     */
    renameItem(id: string, newName: string): boolean {
        return this.fileStorage.renameNode(id, newName);
    }

    /**
     * ファイル/フォルダを移動
     */
    moveItem(nodeId: string, newContainer: string): boolean {
        return this.fileStorage.moveNode(nodeId, newContainer);
    }

    /**
     * ファイル/フォルダの親を変更
     */
    changeItemParent(nodeId: string, newParentId?: string): boolean {
        return this.fileStorage.changeNodeParent(nodeId, newParentId);
    }

    /**
     * ファイル/フォルダの可視性を切り替え
     */
    toggleItemVisibility(nodeId: string): boolean {
        return this.fileStorage.toggleNodeVisibility(nodeId);
    }

    /**
     * 統計情報を生成
     */
    generateStatistics(items: TactContentItem[]): string {
        if (!items || items.length === 0) {
            return 'No items found';
        }

        const folders = items.filter(item => item.type === 'collection').length;
        const files = items.filter(item => item.type !== 'collection').length;
        
        return `Total: ${items.length} items (${folders} folders, ${files} files)`;
    }

    /**
     * 現在のサイトのストレージをクリア
     */
    clearCurrentSiteStorage(): void {
        this.fileStorage.clearStorage();
    }

    /**
     * 全サイトのストレージをクリア
     */
    clearAllStorage(): void {
        this.fileStorage.clearAllStorage();
    }

}
