import { chooseSaveTarget } from "../features/shared/save";

const fail = (name: string) => Object.assign(new Error(name), { name });

/** メモリ上のフォルダ */
function folder(name = "保存先") {
    const files: Record<string, unknown> = {}, dirs: Record<string, any> = {};
    return {
        name, files, dirs,
        async getDirectoryHandle(key: string) { return (dirs[key] ??= folder(key)); },
        async getFileHandle(key: string, options?: { create: boolean }) {
            if (!(key in files)) {
                if (!options?.create) throw fail("NotFoundError");
                files[key] = undefined;
            }
            return { createWritable: async () => ({ write: async (data: unknown) => { files[key] = data; }, close: async () => {} }) };
        },
    };
}

afterEach(() => { delete (globalThis as any).showDirectoryPicker; });

test("複数の資料は、1回選んだフォルダに元のファイルのまま保存する", async () => {
    const root = folder();
    root.files["a.pdf"] = "前からある";
    const pick = jest.fn(async () => root);
    (globalThis as any).showDirectoryPicker = pick;
    const target = (await chooseSaveTarget(3))!;
    await target.save("", "a.pdf", "1" as any);
    await target.save("", "a.pdf", "2" as any);
    await target.save("第1回/資料/", "問1/2: 解答.pdf", "3" as any);
    await target.finish();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(root.files).toEqual({ "a.pdf": "前からある", "a (2).pdf": "1", "a (3).pdf": "2" });
    expect(root.dirs["第1回"].dirs["資料"].files).toEqual({ "問1_2_ 解答.pdf": "3" });
});

test("フォルダ選択を取り消したら何もしない", async () => {
    (globalThis as any).showDirectoryPicker = async () => { throw fail("AbortError"); };
    expect(await chooseSaveTarget(2)).toBeUndefined();
});

test("1件だけの時と、ZIPの設定がオンの時はフォルダを訊かない", async () => {
    const pick = jest.fn();
    (globalThis as any).showDirectoryPicker = pick;
    expect((await chooseSaveTarget(1))?.folder).toBeUndefined();
    expect((await chooseSaveTarget(5, true))?.folder).toBeUndefined();
    expect(pick).not.toHaveBeenCalled();
});
