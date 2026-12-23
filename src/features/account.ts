/**
 * 保存した内容を、TACT にログインしている人ごとに分ける。
 * 同じ Chrome で別の人がログインしたら、前の人の分をしまい、その人の分（無ければ空）に入れ替える。
 */
import { isAway, MOVING, OWNER, setAway, setUser, withLock } from "./storage";

const kept = (id: string) => `cnuKept:${id}`;
/** 人によらないもの */
const SHARED = /^(cnuOwner|cnuMoving|cnuKept:.*|Hostname|cacheCleanedAt)$/;
/** TACT のページ側に置いている分（資料の表示名と、以前の版のメモ） */
const LOCAL = /^(tact-file-system-|tact-lecture-notes$)/;

interface Kept { data: Record<string, any>; local: Record<string, string> }

/** ログイン中の利用者の ID。ページに埋め込まれた portal の設定から読む。 */
export function readUserId(scripts: { text: string }[]): string | undefined {
    for (const { text } of scripts) {
        const id = /"loggedIn"\s*:\s*true/.test(text) && text.match(/"user"\s*:\s*\{\s*"id"\s*:\s*"([^"]+)"/)?.[1];
        if (id) return id;
    }
    return undefined;
}

/** ほかの処理が保存内容を読む前に呼ぶ。 */
export async function useAccount(userId: string): Promise<void> {
    await switchTo(userId);
    setUser(userId);
    let owner = userId, moving = false;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !(changes[OWNER] || changes[MOVING])) return;
        if (changes[OWNER]) owner = changes[OWNER].newValue;
        if (changes[MOVING]) moving = !!changes[MOVING].newValue;
        const other = owner !== userId || moving;
        if (other && isAway()) return;
        setAway(other);
        document.querySelector(".cs-away")?.remove();
        if (other) tellAway();
    });
}

/** 前の人の画面が残っているタブに、読み直しを促す。 */
function tellAway(): void {
    const box = document.createElement("div"), reload = document.createElement("button");
    box.className = "cs-sync-toast cs-away";
    box.setAttribute("role", "alert");
    reload.type = "button";
    reload.textContent = "再読み込み";
    reload.addEventListener("click", () => location.reload());
    box.append("別の人がTACTにログインしました。この画面の内容は保存されません。", reload);
    document.body.append(box);
}

async function switchTo(userId: string): Promise<void> {
    const area = chrome.storage.local;
    const now = await area.get([OWNER, MOVING]);
    if (now[OWNER] === userId && !now[MOVING]) return;
    await withLock("cnu-update", () => withLock("cnu-write", async () => {
        const all: Record<string, any> = await area.get(null);
        const owner = all[OWNER];
        if (owner === userId && !all[MOVING]) return;
        // 持ち主の記録が無い保存内容は、この版にする前から使っている人のもの。
        if (!owner) {
            await area.set({ [OWNER]: userId });
            return;
        }
        const keys = Object.keys(all).filter(key => !SHARED.test(key));
        const localKeys = Object.keys(localStorage).filter(key => LOCAL.test(key));
        // 前の切り替えが途中で止まっていれば、しまう所までは済んでいる。残りを持ち主の内容として上書きしない。
        if (!all[MOVING]) {
            // 取り置きは取り直せるので、しまわずに捨てる。
            await area.remove(keys.filter(key => key.startsWith("cache:")));
            const old: Kept = {
                data: Object.fromEntries(keys.filter(key => !key.startsWith("cache:")).map(key => [key, all[key]])),
                local: Object.fromEntries(localKeys.map(key => [key, localStorage.getItem(key)!])),
            };
            await area.set({ [kept(owner)]: old, [MOVING]: true });
        }
        const next: Kept = (await area.get(kept(userId)))[kept(userId)] ?? { data: {}, local: {} };
        await area.remove(keys);
        localKeys.forEach(key => localStorage.removeItem(key));
        Object.keys(next.local).forEach(key => localStorage.setItem(key, next.local[key]));
        await area.set({ ...next.data, [OWNER]: userId });
        await area.remove([kept(userId), MOVING]);
    }));
}
