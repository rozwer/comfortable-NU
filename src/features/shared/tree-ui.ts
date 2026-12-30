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

/** NUSS の共有リンクか。名前に NUSS のホスト名が入っているだけの TACT の資料は含めない。 */
export function isNussLink(url: string): boolean {
    return nussDownloadUrl(undefined, url) !== undefined;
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

/** よくある拡張子。題の末尾がこのどれかなら、拡張子が付いていると見る。「講義資料 Ver.3」の「.3」や「Dr.Ito」の「.Ito」は拡張子ではない。 */
const EXTENSIONS = new Set((
    'pdf doc docx docm dot dotx ppt pptx pptm pps ppsx xls xlsx xlsm csv tsv txt md rtf tex bib sty cls odt ods odp pages numbers key epub ' +
    'zip 7z gz tgz tar bz2 xz rar lzh png jpg jpeg gif webp bmp svg tif tiff heic ico psd ai eps ps ' +
    'mp4 m4v mov webm mkv avi wmv mp3 m4a wav flac ogg aac html htm css json xml yaml yml ini log dat mat sav sql db ' +
    'c h cpp hpp cc java py ipynb js ts rb m r s asm v sv vhd vhdl sh bat go rs kt swift php pl lua f f90 jl nb ' +
    'exe dmg iso apk jar dwg dxf stl step stp'
).split(' '));
export const hasExtension = (name: string) => EXTENSIONS.has(/\.([A-Za-z0-9]+)$/.exec(name)?.[1].toLowerCase() ?? '');
/** 題に拡張子が無ければ、元のファイル名（original）の拡張子を付ける。 */
export function withExtension(title: string, original = ''): string {
    const ext = /\.[A-Za-z0-9]{1,5}$/.exec(original)?.[0] ?? '';
    return hasExtension(title) || title.toLowerCase().endsWith(ext.toLowerCase()) ? title : title + ext;
}

/**
 * 保存する時の名前。題に拡張子が無ければ、TACT に置かれたファイルの名前（URL の末尾）から付ける。
 * NUSS などリンクの資料は、TACT 側に実物の名前が無い。取得した時に NUSS 側のファイル名から付ける（fetchFile）。
 */
export function saveName(node: TreeNode): string {
    const file = (node.url ?? '').split(/[?#]/)[0].split('/').pop() ?? '';
    return node.webLinkUrl || /^https?(:|%3A)/i.test(file) ? node.name : withExtension(node.name, file);
}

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
        // リンク先は先生が決めた値なので、Web ページだけを開く。
        const pages = failed.map(({ file }) => file.webLinkUrl).filter((url): url is string => /^https?:\/\//i.test(url ?? ''));
        if (!pages.length) alert(message);
        else if (confirm(message + '\n\n元のページを別タブで開きますか？')) pages.forEach(url => window.open(url, '_blank', 'noopener'));
    }
    return saved.length;
}
