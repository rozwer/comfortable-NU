/**
 * 授業資料の共通処理（型、TACT の都合のフォルダの除去、ダウンロード）
 */
import { abortError, fetchNuss, nussDownloadUrl, NussError } from './nuss';
import { chooseSaveTarget } from './save';
import { getStoredSettings } from '../setting/getSetting';
import { createLogger } from '../../utils/logger';

const logger = createLogger('tree-ui');

// ---------------------------------------------------------------------------
// 共通型
// ---------------------------------------------------------------------------

/** ツリーノード共通型 */
export interface TreeNode {
    name: string;
    /** 表示名を変える前の名前。種類（拡張子）を調べるのに使う */
    original?: string;
    type: 'semester' | 'course' | 'folder' | 'file';
    children?: TreeNode[];
    url?: string;
    webLinkUrl?: string;
    nodeId?: string;
    /** 講義の資料より上にある、TACT の都合のフォルダ */
    system?: boolean;
    isNew?: boolean;
    numChildren?: number;
    size?: number;
    modified?: number;
    courseId?: string;
    courseName?: string;
    /** 自分のフォルダに置いた講義フォルダ（root）と、その中身（inside）。中身は元の講義と同じなので変えられない */
    synced?: 'root' | 'inside' | 'missing';
}

/** ダウンロードする資料。dir は保存先の中でのフォルダ（末尾は /） */
export interface ContentFile { url: string; filename: string; webLinkUrl?: string; dir?: string }

// ---------------------------------------------------------------------------
// ユーティリティ
// ---------------------------------------------------------------------------

export function isNussLink(url: string): boolean {
    return url.includes('nuss.nagoya-u.ac.jp') || url.includes('https%3A__nuss.nagoya-u.ac.jp');
}

/** /content/group/講義ID のような、講義の資料より上のフォルダを外す。利用者が付けた名前では決めない。 */
export const unwrapSystemFolders = (nodes: TreeNode[]): TreeNode[] =>
    nodes.flatMap(node => node.system ? unwrapSystemFolders(node.children ?? []) : [node]);

// ---------------------------------------------------------------------------
// ダウンロード処理
// ---------------------------------------------------------------------------

/** NUSS を別タブで開いてよいかを初回だけ訊く。断った時は記録せず、次の機会にまた訊く。 */
async function allowNussTab(): Promise<boolean> {
    const key = 'nussTabAllowed';
    if ((await chrome.storage.local.get(key))[key]) return true;
    const allowed = confirm(
        'この資料の取得には、NUSSへのログインが必要です。\n\n' +
        'NUSSを別タブで開き、そのタブから資料を取得してもよいですか？\n' +
        'TACTのログインで自動的に進み、取得が終わるとタブを閉じます。\n' +
        'パスワードを求められた時は、そのタブで入力してください。（次回からは確認しません）'
    );
    if (allowed) await chrome.storage.local.set({ [key]: true });
    return allowed;
}

export interface DownloadProgress { index: number; total: number; name: string; loaded: number; size?: number }

interface FetchOptions { signal?: AbortSignal; onBytes?: (loaded: number, size?: number) => void }

/** 資料の中身を取得する。題名に拡張子が無い NUSS の資料は、NUSS 側のファイル名から補う。 */
export async function fetchFile(file: ContentFile, { signal, onBytes }: FetchOptions = {}): Promise<{ data: Blob; filename: string }> {
    if (isNussLink(file.url) || isNussLink(file.webLinkUrl || '')) {
        const url = nussDownloadUrl(file.webLinkUrl, file.url);
        if (!url) throw new Error('共有URLが分かりません');
        const { data, name } = await fetchNuss(url, { signal, onBytes }).catch(async error => {
            if (!(error instanceof NussError && error.auth) || !(await allowNussTab())) throw error;
            return fetchNuss(url, { tab: true, signal, onBytes });
        });
        return { data, filename: withExtension(file.filename, name) };
    }
    const response = await fetch(file.url, { credentials: 'include', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (!onBytes || !response.body) return { data: await response.blob(), filename: file.filename };
    const size = Number(response.headers.get('content-length')) || undefined;
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
        parts.push(part.value);
        onBytes(loaded += part.value.length, size);
    }
    return { data: new Blob(parts), filename: file.filename };
}

const EXTENSION = /\.[A-Za-z0-9]{1,5}$/;
export const withExtension = (title: string, original = '') =>
    EXTENSION.test(title) ? title : title + (EXTENSION.exec(original)?.[0] || '');

interface DownloadOptions {
    signal?: AbortSignal;
    onProgress?: (progress: DownloadProgress) => void;
    /** 保存し終えた資料 */
    onSaved?: (files: ContentFile[]) => void;
}

/** 保存できた件数を返す。保存先の選択を取り消した時は undefined。中止した時は AbortError。 */
export async function downloadFiles(files: ContentFile[], { signal, onProgress, onSaved }: DownloadOptions = {}): Promise<number | undefined> {
    const { miniSakaiOption } = await getStoredSettings(window.location.hostname);
    const target = await chooseSaveTarget(files.length, miniSakaiOption.downloadAsZip);
    if (!target) return undefined;

    const saved: ContentFile[] = [];
    const failed: { file: ContentFile; reason: string }[] = [];
    for (const [index, file] of Array.from(files.entries())) {
        const report = (loaded = 0, size?: number) => onProgress?.({ index, total: files.length, name: file.filename, loaded, size });
        report();
        try {
            const { data, filename } = await fetchFile(file, { signal, onBytes: report });
            await target.save(file.dir || '', filename, data);
            saved.push(file);
            if (target.folder !== undefined) onSaved?.([file]);
        } catch (error) {
            if (signal?.aborted) throw abortError();
            logger.error(`${file.filename} の保存に失敗:`, error);
            failed.push({ file, reason: error instanceof Error ? error.message : String(error) });
        }
    }
    if (signal?.aborted) throw abortError();
    await target.finish();
    if (target.folder === undefined && saved.length) onSaved?.(saved);

    if (failed.length) {
        const message = `${failed.length}件を保存できませんでした。\n` + failed.map(({ file, reason }) => `・${file.filename}（${reason}）`).join('\n');
        const pages = failed.map(({ file }) => file.webLinkUrl).filter((url): url is string => !!url);
        if (!pages.length) alert(message);
        else if (confirm(message + '\n\n元のページを別タブで開きますか？')) pages.forEach(url => window.open(url, '_blank', 'noopener'));
    }
    return saved.length;
}
