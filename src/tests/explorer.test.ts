/** @jest-environment jsdom */
import { TactApiClient } from "../features/tact/tact-api";
import { Explorer, fileKind, formatSize } from "../features/tact/explorer";
import { addToPersonal, courseFiles, createPersonalFolder, isSaved, markSaved, movePersonal, personalTree, removePersonal } from "../features/tact/library";
import { parseContentTime } from "../features/tact/file-storage";
import { isNussLink, saveName, withExtension } from "../features/shared/tree-ui";

// chrome.storage の代わり
const store: Record<string, any> = {};
beforeEach(() => {
    Object.keys(store).forEach(key => delete store[key]);
    (global as any).chrome = { runtime: {}, storage: { local: {
        get: (key: string, done?: (data: any) => void) => {
            const data = key in store ? { [key]: JSON.parse(JSON.stringify(store[key])) } : {};
            return done ? done(data) : Promise.resolve(data);
        },
        set: (data: any, done: () => void) => { Object.assign(store, JSON.parse(JSON.stringify(data))); done(); },
    } } };
});

const folder = { title: "第1回", container: "/", type: "collection" };
const file = { title: "資料.pdf", container: "/第1回/", type: "file", url: "/a.pdf" };

test("フォルダがファイルの後に届いても中身を保持する", () => {
    const api = new TactApiClient();
    const result = api.buildFileTree([file, folder]);
    expect(result).toEqual(api.buildFileTree([folder, file]));
    expect(result.children?.[0].children?.[0].name).toBe(file.title);
});

function setup() {
    const explorer = new Explorer({ onRename: () => true, onReload: async () => undefined });
    explorer.update(new TactApiClient().buildFileTree([folder, file, { ...file, title: "資料10.pdf" }, { ...file, title: "資料2.pdf" }]).children!);
    const root = explorer.element;
    const names = () => Array.from(root.querySelectorAll(".cs-explorer-label"), el => el.textContent);
    const click = (name: string, init: MouseEventInit = {}) =>
        Array.from(root.querySelectorAll(".cs-explorer-label")).find(el => el.textContent === name)!
            .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...init }));
    return { root, names, click, download: root.querySelector<HTMLButtonElement>("[data-action=download]")! };
}

test("フォルダをダブルクリックすると中へ入り、上へ戻れる", () => {
    const { root, names, click } = setup();
    expect(names()).toEqual(["第1回"]);
    click("第1回", { detail: 2 });
    expect(names()).toEqual(["資料.pdf", "資料2.pdf", "資料10.pdf"]);
    root.querySelector<HTMLButtonElement>("[data-action=up]")!.click();
    expect(names()).toEqual(["第1回"]);
});

test("クリック、範囲、追加で選択でき、フォルダの選択でもダウンロードできる", () => {
    const { root, click, download } = setup();
    const selected = () => root.querySelectorAll("[aria-selected=true]").length;
    expect(download.disabled).toBe(true);
    click("第1回");
    expect(download.disabled).toBe(false);
    click("第1回", { detail: 2 });
    expect(download.disabled).toBe(true);
    click("資料.pdf");
    click("資料10.pdf", { shiftKey: true });
    expect(selected()).toBe(3);
    click("資料2.pdf", { metaKey: true });
    expect(selected()).toBe(2);
    expect(root.querySelector(".cs-explorer-status")!.textContent).toBe("3項目中2項目を選択");
});

test("Sakaiの更新日時とサイズを読む", () => {
    expect(parseContentTime("20251007013000000")).toBe(Date.UTC(2025, 9, 7, 1, 30));
    expect(parseContentTime(undefined)).toBeUndefined();
    expect([formatSize(), formatSize(820), formatSize(48200), formatSize(1234567)]).toEqual(["--", "820 B", "48 KB", "1.2 MB"]);
});

const tick = () => new Promise(resolve => setTimeout(resolve, 20));

test("フォルダの中まで検索でき、場所を添えて出す", () => {
    const { root, names } = setup();
    const search = root.querySelector<HTMLInputElement>("input[type=search]")!;
    search.value = "第1回 １０";
    search.dispatchEvent(new Event("input"));
    expect(names()).toEqual(["資料10.pdf"]);
    expect(root.querySelector(".cs-explorer-where")!.textContent).toBe("第1回");
});

test("自分のフォルダはショートカットだけを持ち、移動と削除ができる", async () => {
    const nodes = new TactApiClient().buildFileTree([folder, file]).children!;
    const { id } = await createPersonalFolder("", "試験対策");
    await addToPersonal(id, nodes);
    let entries = await addToPersonal(id, nodes); // 同じ資料は増えない
    expect(personalTree(entries)).toMatchObject([{ name: "試験対策", children: [{ name: "第1回", children: [{ name: "資料.pdf", url: "/a.pdf" }] }] }]);
    const inner = entries.find(entry => entry.name === "第1回")!.id;
    expect(await movePersonal([id], inner)).toEqual(entries); // 自分の中へは移せない
    entries = await movePersonal([inner], "");
    expect(personalTree(entries).map(node => node.name)).toEqual(["試験対策", "第1回"]);
    expect((await removePersonal([inner])).map(entry => entry.name)).toEqual(["試験対策"]);
});

test("保存した後に更新された資料は、未保存に戻る", async () => {
    const saved = await markSaved([{ url: "/a.pdf", modified: 100 }], true);
    const node = { name: "a.pdf", type: "file" as const, url: "/a.pdf" };
    expect([isSaved(saved, { ...node, modified: 100 }), isSaved(saved, { ...node, modified: 101 })]).toEqual([true, false]);
    expect(await markSaved([node], false)).toEqual({});
});

test("右クリックから新しいフォルダに追加すると、そのまま名前を付けられる", async () => {
    const { root, click } = setup();
    click("第1回");
    root.querySelector(".cs-explorer-row")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    Array.from(root.querySelectorAll<HTMLButtonElement>("[role=menuitem]")).find(el => el.textContent === "新しいフォルダに追加")!.click();
    await tick();
    expect(root.querySelector<HTMLInputElement>(".cs-explorer-input")!.value).toBe("新しいフォルダ");
    expect(root.querySelector(".cs-explorer-place.is-child")!.textContent).toBe("新しいフォルダ");
});

test("追加した講義フォルダは、元の講義に足された資料も出す", async () => {
    const course = (...items: any[]) => ({
        name: "回路", type: "course" as const, nodeId: "n_1", courseId: "n_1", children: new TactApiClient().buildFileTree([folder, ...items]).children,
    });
    const before = course(file);
    const entries = await addToPersonal("", [{ ...before.children![0], courseId: "n_1", courseName: "回路" }]);
    expect(entries).toHaveLength(1); // 中身は写さない
    const files = (tree: any[]) => tree[0].children.map((node: any) => node.name);
    expect(files(personalTree(entries, [before]))).toEqual(["資料.pdf"]);
    const after = personalTree(entries, [course(file, { ...file, title: "資料2.pdf", url: "/b.pdf" })]);
    expect(files(after)).toEqual(["資料.pdf", "資料2.pdf"]);
    expect(after[0].children![1].synced).toBe("inside");
    expect(personalTree(entries, [{ ...before, children: [] }])[0].synced).toBe("missing");
    expect(personalTree(entries)[0].synced).toBe("root"); // 読み込み前
});

test("表示名と実際のパスが違うフォルダ、同じ名前の資料、content という名前のフォルダを正しく出す", () => {
    const base = "https://x/access/content/group/n_1/";
    const items = [
        { title: "講義サイト", type: "collection", container: "/content/group/", url: base },
        { title: "第1回の資料", type: "collection", container: "/content/group/n_1/", url: `${base}day1/` },
        { title: "資料", type: "file", container: "/content/group/n_1/day1/", url: `${base}day1/a.pdf` },
        { title: "資料", type: "file", container: "/content/group/n_1/day1/", url: `${base}day1/b.pdf` },
        { title: "content", type: "collection", container: "/content/group/n_1/", url: `${base}content/` },
        { title: "x.pdf", type: "file", container: "/content/group/n_1/content/", url: `${base}content/x.pdf` },
    ];
    const tree = courseFiles(new TactApiClient().buildFileTree(items).children);
    expect(tree.map(({ name, nodeId, children }) => [name, !!nodeId, children!.map(({ url }) => url!.split("/").pop())])).toEqual([["第1回の資料", true, ["a.pdf", "b.pdf"]], ["content", true, ["x.pdf"]]]);
    expect(new Set(tree[0].children!.map(({ nodeId }) => nodeId)).size).toBe(2);
});

test("別のタブで消されたフォルダには入れない", async () => {
    const { id } = await createPersonalFolder("", "消す");
    await removePersonal([id]);
    await expect(addToPersonal(id, [{ name: "a", type: "file", url: "/a" }])).rejects.toThrow("消されています");
});

test("同名の片方が消えても、別のタブで名前を変えても、変えた名前は元の資料に付いたまま", () => {
    localStorage.clear();
    const file = (name: string) => ({ title: "資料", type: "file", container: "/content/group/n_1/", url: `https://x/${name}` });
    const names = (api: TactApiClient) => Object.fromEntries(courseFiles(api.buildFileTreeFromStorage().children).map(({ url, name }) => [url!.slice(-1), name]));
    const id = (api: TactApiClient, name: string) => courseFiles(api.buildFileTreeFromStorage().children).find(({ url }) => url!.endsWith(name))!.nodeId!;
    const one = new TactApiClient(), two = new TactApiClient();
    one.setContent("n_1", [file("a"), file("b")]);
    two.setContent("n_1", [file("a"), file("b")]);
    expect([one.renameItem(id(one, "a"), "A"), two.renameItem(id(two, "b"), "B")]).toEqual([true, true]);
    expect(names(two)).toEqual({ a: "A", b: "B" });
    one.setContent("n_1", [file("b")]);
    expect(names(one)).toEqual({ b: "B" });
    two.setContent("n_1", [file("a"), file("b")]);
    two.renameItem(id(two, "a"), "A");
    two.setContent("n_1", [file("b"), file("c")]);
    expect(names(two)).toEqual({ b: "B", c: "資料" }); // 消えた a の名前を c に付けない
});

test("確かめた後に別のタブで中身が増えたフォルダは、消さずに断る", async () => {
    const { id, entries } = await createPersonalFolder("", "空");
    await addToPersonal(id, [{ name: "a", type: "file", url: "/a" }]);
    await expect(removePersonal([id], entries)).rejects.toThrow("増えています");
    expect(await removePersonal([id])).toEqual([]);
    const box = await createPersonalFolder("", "箱"), before = await addToPersonal("", [{ name: "b", type: "file", url: "/b" }]);
    await movePersonal([before.find(({ file }) => file)!.id], box.id);
    await expect(removePersonal([box.id], before)).rejects.toThrow("増えています");
});

test("題に拡張子が無い資料も、URL のファイル名から種類が分かる。自分のフォルダに置いても変わらない", async () => {
    const plain = { ...file, title: "授業資料", url: "/access/content/group/n_1/b.pdf" };
    const [node] = new TactApiClient().buildFileTree([plain]).children!.flatMap(function leaves(node: any): any[] { return node.type === "file" ? [node] : node.children.flatMap(leaves); });
    expect(fileKind(node)).toBe("PDF");
    const [shortcut] = personalTree(await addToPersonal("", [node])).filter(({ name }) => name === "授業資料");
    expect(fileKind(shortcut)).toBe("PDF");
    // 題の末尾が「.3」でも、URL のファイル名から種類が分かる。
    const [versioned] = new TactApiClient().buildFileTree([{ ...plain, title: "講義資料 Ver.3" }]).children!.flatMap(function leaves(node: any): any[] { return node.type === "file" ? [node] : node.children.flatMap(leaves); });
    expect(fileKind(versioned)).toBe("PDF");
});

test("題に拡張子が無い資料は、元のファイルの拡張子を付けて保存する", () => {
    expect(withExtension("第1回資料", "lec1.pdf")).toBe("第1回資料.pdf");
    expect(withExtension("講義資料 Ver.3", "lec3.pdf")).toBe("講義資料 Ver.3.pdf"); // 「.3」は拡張子ではない
    // 保存名は、TACT に置かれたファイルの名前（URL の末尾）から付ける。数字だけの拡張子も、実物の名前なら付ける。
    const tact = (name: string, file: string) => saveName({ type: "file", name, url: `/access/content/group/n_1/${file}` });
    expect([tact("第3回", "lec3.pdf"), tact("講義資料 Ver.3", "lec3.pdf"), tact("第1部", "data.001"), tact("第3回", "lec3"), tact("conf.yaml", "conf.txt")])
        .toEqual(["第3回.pdf", "講義資料 Ver.3.pdf", "第1部.001", "第3回", "conf.yaml"]);
    // NUSS などリンクの資料は、題が「lec3.pptx」でも中身は別の種類のことがある。保存名は題からも URL からも決めず、取得した時に NUSS 側の名前から付ける。
    const nuss = { type: "file" as const, url: "/access/content/group/n_1/https%3A__nuss.nagoya-u.ac.jp_s_AbC123", webLinkUrl: "https://nuss.nagoya-u.ac.jp/s/AbC123" };
    expect([saveName({ ...nuss, name: "第3回", original: "lec3.pptx" }), saveName({ ...nuss, name: "第3回", original: "第3回資料 by Dr.Ito" })]).toEqual(["第3回", "第3回"]);
    // リンク先の欄が無く、TACT 側の URL にリンクが埋まっているだけの資料も同じ。
    expect([saveName({ type: "file", name: "第3回", original: "lec3.pptx", url: nuss.url }), saveName({ type: "file", name: "大学HP", url: "/access/content/group/n_1/https:__www.nagoya-u.ac.jp" })]).toEqual(["第3回", "大学HP"]);
    // NUSS 側の名前からは、数字だけの拡張子も付ける。題に付けた拡張子はそのまま。
    expect([withExtension("data", "data.001"), withExtension("講義資料 Ver.3", "lec3.pdf"), withExtension("lab.v", "lab_v.txt")]).toEqual(["data.001", "講義資料 Ver.3.pdf", "lab.v"]);
    expect([withExtension("資料.pdf", "x.docx"), withExtension("動画.MP4"), withExtension("書庫.7z", "a.zip")]).toEqual(["資料.pdf", "動画.MP4", "書庫.7z"]);
    // 辞書に無い種類も、元のファイル名から付ける。もう付いていれば重ねない。
    expect([withExtension("図面", "a.dwg"), withExtension("図面.DWG", "a.dwg"), withExtension("NUSSのリンク"), withExtension("R", "intro.pdf")]).toEqual(["図面.dwg", "図面.DWG", "NUSSのリンク", "R.pdf"]);
    const explorer = new Explorer({ onRename: () => true, onReload: async () => undefined });
    explorer.update(new TactApiClient().buildFileTree([folder, { ...file, title: "第1回資料", url: "/access/content/group/n_1/lec1.pdf" }]).children!);
    const files = (explorer as any).filesIn((explorer as any).rows.map(({ item }: any) => item));
    expect(files.map(({ filename }: any) => filename)).toEqual(["第1回資料.pdf"]);
});

test("名前に NUSS のホスト名が入っているだけの資料は、TACT の資料として扱う", () => {
    expect(isNussLink("https://tact.ac.thers.ac.jp/access/content/group/n_1/nuss.nagoya-u.ac.jp_ログイン方法.pdf")).toBe(false);
    expect(isNussLink("https://nuss.nagoya-u.ac.jp/s/AbC123")).toBe(true);
    expect(isNussLink("https://tact.ac.thers.ac.jp/access/content/group/n_1/https%3A__nuss.nagoya-u.ac.jp_s_AbC123")).toBe(true);
});

test("先生が TACT で名前を変えても、同じ資料として扱い、自分で付けた名前は残す", () => {
    localStorage.clear();
    const base = "https://x/access/content/group/n_1/";
    const items = (folderTitle: string, fileTitle: string) => [
        { title: folderTitle, type: "collection", container: "/content/group/n_1/", url: `${base}day1/` },
        { title: fileTitle, type: "file", container: "/content/group/n_1/day1/", url: `${base}day1/a.pdf` },
        { title: "演習", type: "file", container: "/content/group/n_1/day1/", url: `${base}day1/b.pdf` },
    ];
    const api = new TactApiClient();
    const tree = () => courseFiles(api.buildFileTreeFromStorage().children)[0];
    api.setContent("n_1", items("第1回", "資料"));
    const before = tree(), [a, b] = before.children!;
    expect(api.renameItem(b.nodeId!, "自分の演習")).toBe(true);
    api.setContent("n_1", items("第1回（改）", "配布資料"));
    const after = tree();
    expect([after.nodeId, after.name]).toEqual([before.nodeId, "第1回（改）"]); // 自分のフォルダからのリンクは nodeId で引く
    expect(after.children!.map(({ nodeId, name }) => [nodeId, name])).toEqual([[a.nodeId, "配布資料"], [b.nodeId, "自分の演習"]]);
});

test("開いたままの画面に残る、消えた資料の名前を変えても、同じ ID を引き継いだ別の資料には付かない", () => {
    localStorage.clear();
    const item = (file: string) => [{ title: "資料", type: "file", container: "/content/group/n_1/", url: `https://x/access/content/group/n_1/${file}` }];
    const tree = (api: TactApiClient) => courseFiles(api.buildFileTreeFromStorage().children)[0];
    const old = new TactApiClient();
    old.setContent("n_1", item("f0.pdf"));
    const { nodeId } = tree(old);
    // 先生が資料を消し、あとから同じ題で上げ直した。別のタブがそれぞれを取り込み、空いた ID が新しい資料に付く。
    const fresh = new TactApiClient();
    fresh.setContent("n_1", []);
    fresh.setContent("n_1", item("f4.pdf"));
    expect(tree(fresh).nodeId).toBe(nodeId);
    expect(old.renameItem(nodeId!, "消えた方の名前")).toBe(false);
    expect(tree(fresh).name).toBe("資料");
    expect(fresh.renameItem(nodeId!, "新しい方の名前")).toBe(true);
});
