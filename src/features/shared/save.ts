/**
 * 取得した資料の保存先。
 * 複数の資料は、最初に選んだ 1 つのフォルダへ元のファイルのまま書き込む（保存先を訊くのは 1 回だけ）。
 * 設定でオンにした時と、フォルダを選べないブラウザでは ZIP にまとめる。
 * 1 件だけの時は普通にダウンロードする。
 */
import JSZip from "jszip";

/** Firefox のページ側のバッファは、拡張内の JSZip / pdf-lib の instanceof 判定を通らない。 */
export function fileBytes(buffer: ArrayBuffer): Uint8Array {
    const bytes = new Uint8Array(buffer);
    return buffer instanceof ArrayBuffer ? bytes : new Uint8Array(bytes);
}

export interface SaveTarget {
    /** フォルダに直接書き込む時の、選ばれたフォルダの名前 */
    folder?: string;
    /** dir は "配布資料/第1回/" の形 */
    save(dir: string, filename: string, data: Blob): Promise<void>;
    finish(): Promise<void>;
}

const safeName = (name: string) =>
    // eslint-disable-next-line no-control-regex
    name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().replace(/^\.+|[. ]+$/g, "_") || "_";

/** 同じ名前の資料を上書きしないよう (2)、(3) … を付ける */
async function freeName(filename: string, taken: (name: string) => boolean | Promise<boolean>): Promise<string> {
    const clean = safeName(filename);
    const dot = clean.lastIndexOf(".");
    const base = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : "";
    let name = clean;
    for (let n = 2; await taken(name); n++) name = `${base} (${n})${ext}`;
    return name;
}

const dirNames = (dir: string) => dir.split("/").filter(Boolean).map(safeName);

function folderTarget(root: any): SaveTarget {
    return {
        folder: root.name,
        async save(dir, filename, data) {
            let folder = root;
            for (const name of dirNames(dir)) folder = await folder.getDirectoryHandle(name, { create: true });
            const name = await freeName(filename, async candidate => {
                try {
                    await folder.getFileHandle(candidate);
                    return true;
                } catch (error) {
                    if ((error as Error).name === "NotFoundError") return false;
                    if ((error as Error).name === "TypeMismatchError") return true; // 同名のフォルダがある
                    throw error;
                }
            });
            const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
            await writable.write(data);
            await writable.close();
        },
        async finish() { /* 書き込み済み */ },
    };
}

function downloadTarget(): SaveTarget {
    const zip = new JSZip();
    return {
        async save(dir, filename, data) {
            const path = dirNames(dir).map(name => name + "/").join("");
            zip.file(path + (await freeName(filename, name => zip.file(path + name) !== null)), fileBytes(await data.arrayBuffer()));
        },
        async finish() {
            const files = Object.values(zip.files).filter(entry => !entry.dir);
            if (!files.length) return;
            const now = new Date();
            const pad = (n: number) => String(n).padStart(2, "0");
            const single = files.length === 1;
            const blob = single ? await files[0].async("blob") : await zip.generateAsync({ type: "blob" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = single
                ? files[0].name.split("/").pop()!
                : `tact-files-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.zip`;
            link.style.display = "none";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        },
    };
}

/** 保存先を決める。クリック直後に呼ぶ（時間が空くとブラウザがフォルダ選択を開かない）。取り消された時は undefined。 */
export async function chooseSaveTarget(count: number, asZip = false): Promise<SaveTarget | undefined> {
    const pick = (globalThis as any).showDirectoryPicker;
    if (count < 2 || asZip || !pick) return downloadTarget();
    try {
        // id を付けると、次回は前に選んだフォルダから始まる。
        return folderTarget(await pick.call(globalThis, { id: "comfortable-nu", mode: "readwrite", startIn: "downloads" }));
    } catch (error) {
        if ((error as Error).name === "AbortError") return undefined;
        throw error;
    }
}
