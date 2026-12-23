/** @jest-environment jsdom */
import { readUserId, useAccount, watchUpdate } from "../features/account";
import { fromStorage, isAway, toStorage } from "../features/storage";

let store: Record<string, any>, listeners: any[];
beforeEach(() => {
    store = {};
    listeners = [];
    localStorage.clear();
    const area = {
        get: (keys: any, done?: any) => {
            const data = keys === null ? { ...store } : Object.fromEntries([keys].flat().filter((key: string) => key in store).map((key: string) => [key, store[key]]));
            return done ? done(data) : Promise.resolve(data);
        },
        set: async (data: any, done?: any) => {
            Object.assign(store, data);
            listeners.forEach(run => run(Object.fromEntries(Object.keys(data).map(key => [key, { newValue: data[key] }])), "local"));
            done?.();
        },
        remove: async (keys: any) => { [keys].flat().forEach((key: string) => delete store[key]); },
    };
    (global as any).chrome = { runtime: {}, storage: { local: area, onChanged: { addListener: (run: any) => listeners.push(run) } } };
});

test("利用者の ID は、ログイン中の設定からだけ読む", () => {
    const text = (loggedIn: boolean) => `var portal = { "loggedIn": ${loggedIn}, "user": { "id":"u-1", "eid":"x" } };`;
    expect(readUserId([{ text: "" }, { text: text(true) }])).toBe("u-1");
    expect(readUserId([{ text: text(false) }])).toBeUndefined();
});

test("別の人がログインしたら前の人の内容をしまい、戻ってきたら元に戻す", async () => {
    Object.assign(store, { "tact.example": { Memos: ["A"] }, "cache:notices": { at: 1, data: ["A"] }, Hostname: "tact.example" });
    localStorage.setItem("tact-file-system-n_1", "Aの名前");
    localStorage.setItem("TACTの設定", "そのまま");
    await useAccount("a"); // 前の版から使っている内容は、最初にログインした人のもの
    expect(store["tact.example"].Memos).toEqual(["A"]);

    await useAccount("b");
    expect([store["tact.example"], store["cache:notices"], localStorage.getItem("tact-file-system-n_1")]).toEqual([undefined, undefined, null]);
    expect([store.Hostname, localStorage.getItem("TACTの設定")]).toEqual(["tact.example", "そのまま"]);
    store["tact.example"] = { Memos: ["B"] };

    await useAccount("a");
    expect([store["tact.example"].Memos, localStorage.getItem("tact-file-system-n_1"), store["cnuKept:a"]]).toEqual([["A"], "Aの名前", undefined]);
    await useAccount("b");
    expect(store["tact.example"].Memos).toEqual(["B"]);
});

test("別のタブで人が替わったら、前の人の画面からは読み書きできない", async () => {
    await useAccount("a");
    await toStorage("tact.example", "Memos", ["A"]);
    store.cnuOwner = "b"; // 知らせが届く前
    store["tact.example"] = { Memos: ["B"] };
    await expect(toStorage("tact.example", "Memos", ["A2"])).rejects.toThrow("別の人");
    await expect(fromStorage("tact.example", "Memos", data => data)).rejects.toThrow("別の人");
    expect(store["tact.example"].Memos).toEqual(["B"]);
    listeners.forEach(run => run({ cnuOwner: { newValue: "b" } }, "local"));
    expect([isAway(), !!document.querySelector(".cs-away")]).toEqual([true, true]);
    listeners.forEach(run => run({ cnuMoving: { newValue: true } }, "local"));
    listeners.forEach(run => run({ cnuOwner: { newValue: "a" } }, "local"));
    expect(isAway()).toBe(true); // 切り替えの途中
    listeners.forEach(run => run({ cnuMoving: {} }, "local"));
    expect([isAway(), !!document.querySelector(".cs-away")]).toEqual([false, false]);
});

test("切り替えの途中で閉じても、しまった内容を失わない", async () => {
    await useAccount("a");
    store["tact.example"] = { Memos: ["A"] };
    const { remove } = chrome.storage.local as any;
    let count = 0;
    (chrome.storage.local as any).remove = async (keys: any) => { if (++count === 2) { await remove(keys); throw new Error("閉じた"); } return remove(keys); };
    await expect(useAccount("b")).rejects.toThrow("閉じた");
    (chrome.storage.local as any).remove = remove;
    await expect(toStorage("tact.example", "Memos", ["A2"])).rejects.toThrow("別の人"); // 途中の間、前の人のタブには書かせない
    await useAccount("b");
    expect(store["tact.example"]).toBeUndefined();
    await useAccount("a");
    expect([store["tact.example"].Memos, store.cnuMoving]).toEqual([["A"], undefined]);
});

test("拡張が更新されたら、前の版のボタンを止めて再読み込みを案内する", () => {
    document.body.innerHTML = '<button class="cs-header-btn"></button><a class="link-container cs-tab-due"></a><button class="cs-tact-modal-close"></button>';
    const pressed: string[] = [];
    document.body.addEventListener("click", event => pressed.push((event.target as Element).className));
    const press = () => document.querySelectorAll<HTMLElement>("body > :not(.cs-away)").forEach(element => element.click());
    (chrome.runtime as any).id = "cnu";
    watchUpdate();
    press();
    expect(pressed).toHaveLength(3);
    expect(isAway()).toBe(false);

    delete (chrome.runtime as any).id;
    pressed.length = 0;
    press();
    expect(pressed).toEqual(["link-container cs-tab-due", "cs-tact-modal-close"]); // TACT のリンクと閉じるボタンは使える
    expect([isAway(), document.querySelector(".cs-away")?.textContent]).toEqual([true, "拡張が新しくなりました。再読み込みすると使えます。再読み込み"]);
});
