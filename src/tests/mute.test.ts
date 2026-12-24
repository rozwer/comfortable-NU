/** @jest-environment jsdom */
import { loadMuted, retryMail, setMuted } from "../features/tact/mute";

let store: Record<string, any>, mail: Record<string, string>, broken: boolean;
beforeEach(() => {
    store = {}; mail = { c1: "2" }; broken = false;
    (global as any).chrome = { runtime: {}, storage: { local: {
        get: (key: string, done: any) => done(key in store ? { [key]: JSON.parse(JSON.stringify(store[key])) } : {}),
        set: (data: any, done: any) => { Object.assign(store, JSON.parse(JSON.stringify(data))); done(); },
    } } };
    (global as any).fetch = async (url: string, options: any = {}) => {
        if (options.method === "PUT") {
            if (broken) return { ok: false, status: 503 };
            const [id, value] = decodeURIComponent(url.split("queryString=")[1]).split("=");
            mail[id] = value;
            return { ok: true, status: 204 };
        }
        return { ok: true, status: 200, json: async () => url.includes("/user/current") ? { id: "me" } : { data: mail } };
    };
});

test("メール設定を止められなければ次の機会にやり直し、再開したら元の値に戻す", async () => {
    broken = true;
    expect((await setMuted("c1", true)).mail).toBe(false);
    expect([await retryMail(), mail.c1]).toEqual([false, "2"]);
    broken = false;
    expect([await retryMail(), mail.c1, await loadMuted()]).toEqual([true, "1", { c1: { before: "2" } }]);
    broken = true;
    expect((await setMuted("c1", false)).mail).toBe(false);
    broken = false;
    expect([await retryMail(), mail.c1, await loadMuted()]).toEqual([true, "2", {}]);
});
