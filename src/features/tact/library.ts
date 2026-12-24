/**
 * エクスプローラーが覚えておくもの。
 * - 自分のフォルダ: 元の資料とフォルダへのショートカットだけを持つ。TACT 側の資料は変えない
 * - 保存済みの印、NUSS 資料の種類とサイズ、全講義の資料一覧
 */
import { fromStorage, updateStorage } from "../storage";
import { eachLimited } from "../cache";
import { fetchCourse } from "../api/fetch";
import { fetchNussInfo, nussDownloadUrl, NussError, NussInfo } from "../shared/nuss";
import { isNussLink, TreeNode, unwrapSystemFolders } from "../shared/tree-ui";
import { courseContent } from "./content";
import { TactApiClient, TactContentItem } from "./tact-api";
import { createLogger } from "../../utils/logger";

const logger = createLogger("library");
const HOUR = 60 * 60 * 1000;

const change = <T extends object>(key: string, empty: T, edit: (data: T) => T) => updateStorage(location.hostname, key, empty, edit);
const load = <T extends object>(key: string, empty: T) => fromStorage<T>(location.hostname, key, stored => stored ?? empty);

// ---- 自分のフォルダ ----

export interface PersonalEntry {
    id: string;
    /** 親フォルダの id。一番上は "" */
    parent: string;
    name: string;
    /** 講義のフォルダ（folder が講義 ID なら講義全体）。中身は持たず、いつも元の講義から出す */
    link?: { courseId: string; courseName?: string; folder: string };
    /** file も link も無ければ、自分で作ったフォルダ */
    file?: Pick<TreeNode, "url" | "original" | "webLinkUrl" | "size" | "modified" | "courseId" | "courseName">;
}

const PERSONAL = "personalFolders";
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const loadPersonal = () => load<PersonalEntry[]>(PERSONAL, []);

/** 別のタブで消されたフォルダへ入れると、資料がどこにも出なくなる。 */
function needFolder(list: PersonalEntry[], id: string): void {
    if (id && !list.some(entry => entry.id === id && !entry.file && !entry.link)) throw new Error("移す先のフォルダは、別のタブで消されています");
}

type Link = NonNullable<PersonalEntry["link"]>;

/** courses は講義の資料。リンク先の講義が無い時（読み込み前）は空、フォルダが無い時は missing にする。 */
export function personalTree(entries: PersonalEntry[], courses: TreeNode[] = [], parent = ""): TreeNode[] {
    // ショートカットの更新日時とサイズは、置いた時の値のままにせず、今の資料から取る。
    const latest = new Map<string, TreeNode>();
    if (entries.some(entry => entry.file)) {
        const wanted = new Set(entries.map(entry => entry.file?.url));
        const walk = (nodes: TreeNode[]) => nodes.forEach(node => {
            if (node.url && wanted.has(node.url) && !latest.has(node.url)) latest.set(node.url, node);
            if (node.children) walk(node.children);
        });
        walk(courses);
    }
    return level(entries, courses, parent, latest);
}

function level(entries: PersonalEntry[], courses: TreeNode[], parent: string, latest: Map<string, TreeNode>): TreeNode[] {
    const inside = (nodes: TreeNode[] = []): TreeNode[] =>
        nodes.map(node => ({ ...node, synced: "inside" as const, ...(node.children && { children: inside(node.children) }) }));
    return entries.filter(entry => entry.parent === parent).map(({ id, name, file, link }): TreeNode => {
        if (file) {
            const now = latest.get(file.url ?? "");
            return { ...file, ...(now && { size: now.size, modified: now.modified, webLinkUrl: now.webLinkUrl, original: now.original }), name, type: "file", nodeId: id };
        }
        if (!link) return { name, type: "folder", nodeId: id, children: level(entries, courses, id, latest) };
        const course = courses.find(node => node.courseId === link.courseId);
        const source = course && findFolder(course, link);
        return {
            name, type: "folder", nodeId: id, courseId: link.courseId, courseName: link.courseName,
            modified: source?.modified, synced: course && !source ? "missing" : "root", children: inside(source?.children),
        };
    });
}

function findFolder(node: TreeNode, link: Link): TreeNode | undefined {
    if (node.nodeId === link.folder && node.type !== "file") return node;
    for (const child of node.children ?? []) {
        const found = findFolder(child, link);
        if (found) return found;
    }
    return undefined;
}

export async function createPersonalFolder(parent: string, name = "新しいフォルダ"): Promise<{ entries: PersonalEntry[]; id: string }> {
    const id = newId();
    const entries = await change<PersonalEntry[]>(PERSONAL, [], list => {
        needFolder(list, parent);
        const taken = new Set(list.filter(entry => entry.parent === parent).map(entry => entry.name));
        let free = name;
        for (let n = 2; taken.has(free); n++) free = `${name} ${n}`;
        return [...list, { id, parent, name: free }];
    });
    return { entries, id };
}

/** 資料とフォルダへのショートカットを置く。フォルダは中身を写さず、元のフォルダにつなぐ。同じ場所に同じ資料があれば足さない。 */
export function addToPersonal(parent: string, nodes: TreeNode[]): Promise<PersonalEntry[]> {
    return change<PersonalEntry[]>(PERSONAL, [], list => {
        needFolder(list, parent);
        const result = [...list];
        const add = (node: TreeNode, to: string, course: Pick<TreeNode, "courseId" | "courseName">) => {
            const from = { courseId: node.courseId ?? course.courseId, courseName: node.courseName ?? course.courseName };
            if (node.type === "file") {
                if (!node.url || result.some(entry => entry.parent === to && entry.file?.url === node.url)) return;
                const { url, original = node.name, webLinkUrl, size, modified } = node;
                result.push({ id: newId(), parent: to, name: node.name, file: { url, original, webLinkUrl, size, modified, ...from } });
                return;
            }
            if (from.courseId && node.nodeId) {
                const link: Link = { courseId: from.courseId, courseName: from.courseName, folder: node.nodeId };
                if (!result.some(entry => entry.parent === to && entry.link?.courseId === link.courseId && entry.link.folder === link.folder)) {
                    result.push({ id: newId(), parent: to, name: node.name, link });
                }
                return;
            }
            let folder = result.find(entry => entry.parent === to && !entry.file && !entry.link && entry.name === node.name);
            if (!folder) result.push(folder = { id: newId(), parent: to, name: node.name });
            const { id } = folder;
            node.children?.forEach(child => add(child, id, from));
        };
        nodes.forEach(node => add(node, parent, {}));
        return result;
    });
}

export const renamePersonal = (id: string, name: string) =>
    change<PersonalEntry[]>(PERSONAL, [], list => list.map(entry => entry.id === id ? { ...entry, name } : entry));

/** 自分自身や自分の中へは移せない。 */
export function movePersonal(ids: string[], parent: string): Promise<PersonalEntry[]> {
    return change<PersonalEntry[]>(PERSONAL, [], list => {
        needFolder(list, parent);
        const above = new Set<string>();
        const climb = (id?: string) => {
            if (!id || above.has(id)) return;
            above.add(id);
            climb(list.find(entry => entry.id === id)?.parent);
        };
        climb(parent);
        return list.map(entry => ids.includes(entry.id) && !above.has(entry.id) ? { ...entry, parent } : entry);
    });
}

/** known: 画面に出ている項目。確かめた後に別のタブで中身が増えていれば、消さずに断る。 */
export function removePersonal(ids: string[], known?: PersonalEntry[]): Promise<PersonalEntry[]> {
    return change<PersonalEntry[]>(PERSONAL, [], list => {
        const gone = new Set(ids);
        for (let size = -1; size !== gone.size;) {
            size = gone.size;
            list.forEach(entry => { if (gone.has(entry.parent)) gone.add(entry.id); });
        }
        const shown = known && new Map(known.map(({ id, parent }) => [id, parent]));
        if (shown && list.some(({ id, parent }) => gone.has(id) && shown.get(id) !== parent)) throw new Error("別のタブで中身が増えています。確かめてから、もう一度外してください");
        return list.filter(entry => !gone.has(entry.id));
    });
}

// ---- 保存済みの印 ----

/** 資料の URL → 保存した時の更新日時。その後に更新された資料は未保存に戻る。 */
export type SavedFiles = Record<string, number>;
const SAVED = "savedFiles";

export const loadSaved = () => load<SavedFiles>(SAVED, {});
export const isSaved = (saved: SavedFiles, node: TreeNode) =>
    node.url !== undefined && node.url in saved && (node.modified ?? 0) <= saved[node.url];

export function markSaved(nodes: Pick<TreeNode, "url" | "modified">[], value: boolean): Promise<SavedFiles> {
    return change<SavedFiles>(SAVED, {}, saved => {
        const result = { ...saved };
        nodes.forEach(({ url, modified }) => {
            if (!url) return;
            if (value) result[url] = modified ?? 0;
            else delete result[url];
        });
        return result;
    });
}

// ---- NUSS 資料の種類とサイズ ----

export type NussDetail = NussInfo & { gone?: boolean; at: number };
export type NussDetails = Record<string, NussDetail>;
const NUSS = "nussDetails";

export const isNuss = (node: Pick<TreeNode, "url" | "webLinkUrl">) => isNussLink(node.url || "") || isNussLink(node.webLinkUrl || "");
export const nussKey = (node: Pick<TreeNode, "url" | "webLinkUrl">) => isNuss(node) ? nussDownloadUrl(node.webLinkUrl, node.url) : undefined;
export const loadNussDetails = () => load<NussDetails>(NUSS, {});

const asked = new Set<string>();
/** まだ調べていないものを 4 件ずつ問い合わせる。同じ資料は 1 週間に 1 回だけ。 */
export async function lookUpNuss(urls: string[], known: NussDetails, onFound: (found: NussDetails) => void): Promise<void> {
    const queue = urls.filter((url, i) => urls.indexOf(url) === i && !asked.has(url) && !(Date.now() - known[url]?.at < 7 * 24 * HOUR));
    queue.forEach(url => asked.add(url));
    const found: NussDetails = {};
    await Promise.all([0, 1, 2, 3].map(async () => {
        for (let url = queue.shift(); url; url = queue.shift()) {
            try {
                found[url] = { ...await fetchNussInfo(url), at: Date.now() };
            } catch (error) {
                if (!(error instanceof NussError && error.gone)) continue;
                found[url] = { gone: true, at: Date.now() };
            }
            onFound({ [url]: found[url] });
        }
    }));
    if (Object.keys(found).length) await change<NussDetails>(NUSS, {}, details => ({ ...details, ...found }));
}

// ---- 全講義の資料 ----

/** 自分のフォルダに置いた資料とフォルダの、元の講義だけを読む。同期が遅れないよう、10 分たったら取り直す。 */
export function loadLinkedCourses(entries: PersonalEntry[], force: boolean) {
    const names = new Map<string, string | undefined>();
    entries.forEach(({ link, file }) => {
        const { courseId, courseName } = link ?? file ?? {};
        if (courseId) names.set(courseId, courseName);
    });
    return loadCourses(Array.from(names.entries()).map(([id, name]) => ({ id, name })), force ? 0 : HOUR / 6, () => undefined);
}

/** 全講義の資料を集める。2 時間は前回の結果を使う。 */
export const loadAllCourses = (force: boolean, onProgress: (done: number, total: number) => void) =>
    loadCourses(fetchCourse(), force ? 0 : 2 * HOUR, onProgress);

/** 取れなかった講義は前回の分を出す。 */
async function loadCourses(courses: { id: string; name?: string }[], maxAge: number, onProgress: (done: number, total: number) => void): Promise<{ courses: TreeNode[]; failed: number }> {
    let done = 0;
    let failed = 0;
    const contents = await eachLimited(courses, 6, async ({ id }): Promise<TactContentItem[] | undefined> => {
        try {
            const result = await courseContent(id, maxAge);
            if (result.failed) failed++;
            return result.data;
        } catch (error) {
            failed++;
            logger.warn(`${id} の資料を取得できませんでした`, error);
            return undefined;
        } finally {
            onProgress(++done, courses.length);
        }
    });
    return {
        failed,
        // 資料が無くなった講義も返す。返さないと、つないだフォルダに前の資料が残る。
        courses: courses.flatMap(({ id, name }, index) => {
            const items = contents[index];
            if (!items) return [];
            const client = new TactApiClient();
            client.setSiteId(id); // この講義で変えた表示名を引き継ぐ
            return {
                name: name || id, type: "course" as const, nodeId: id, courseId: id, courseName: name || id,
                children: courseFiles(client.buildFileTree(items).children),
            };
        }),
    };
}

/** TACT の都合で付くフォルダと、空のフォルダを除いた、講義の資料 */
export const courseFiles = (nodes: TreeNode[] = []) =>
    unwrapSystemFolders(nodes).filter(node => node.type !== "folder" || node.children?.length);
