import { oauth2 } from "../../../manifest.json";
import { clientId } from "./oauth.json";
import type { GoogleAccount } from "../../../types/calendar-sync";

/** ログインし直さないと解決しない */
export class LoginRequired extends Error {
    constructor(message = "Googleへのログインが必要です") {
        super(message);
        Object.setPrototypeOf(this, LoginRequired.prototype);
    }
}

// Edge や Brave は Chrome と同じストア版を使う。API があっても Chrome 以外では Web 認証にする。
export function nativeAuth(): boolean {
    const ua = typeof navigator === "undefined" ? undefined : navigator as Navigator & {
        userAgentData?: { brands: { brand: string }[] }; brave?: unknown;
    };
    return !!chrome.identity?.getAuthToken && !ua?.brave && !/Edg\//.test(ua?.userAgent ?? "") &&
        (ua?.userAgentData?.brands.some(({ brand }) => brand === "Google Chrome") ?? true);
}
export const canSync = () => nativeAuth() || !!(clientId && chrome.identity?.launchWebAuthFlow);

const chromeToken = (interactive: boolean) => new Promise<string>((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, token => {
        const error = chrome.runtime.lastError?.message;
        if (token) return resolve(token as string);
        if (interactive && /did not approve|cancel|closed/i.test(error ?? "")) return reject(new LoginRequired("ログインが完了しませんでした"));
        reject(new LoginRequired(interactive && error ? `ログインできませんでした（${error}）` : undefined));
    });
});

export const USERINFO = "https://www.googleapis.com/oauth2/v3/userinfo";
interface Session { token: string; expires: number; account: GoogleAccount }
const cache = () => (chrome.storage as typeof chrome.storage & { session: chrome.storage.StorageArea }).session;

function redirectURL(): string {
    const url = new URL(chrome.identity.getRedirectURL());
    // Firefox が拡張内で受け止める、ドメイン所有確認の不要なループバック URI。
    return url.hostname.endsWith(".extensions.allizom.org")
        ? `http://127.0.0.1/mozoauth2/${url.hostname.split(".")[0]}` : url.href;
}

export async function webSession(interactive: boolean): Promise<Session> {
    if (!canSync()) throw new LoginRequired();
    const { calendarAccountId: hint } = await chrome.storage.local.get("calendarAccountId");
    if (!interactive) {
        if (!hint) throw new LoginRequired();
        const { calendarAuth: saved } = await cache().get("calendarAuth");
        if (saved?.account.id === hint && saved.expires > Date.now() + 60000) return saved;
    }

    const state = crypto.randomUUID(), redirect = redirectURL();
    const params = new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, response_type: "token", state, scope: oauth2.scopes.join(" "),
        ...(interactive ? { prompt: "select_account" } : { prompt: "none", login_hint: hint }),
    });
    const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    const result = await new Promise<string>((resolve, reject) => {
        chrome.identity.launchWebAuthFlow({ url, interactive }, response => {
            if (chrome.runtime.lastError || !response) return reject(new LoginRequired(interactive ? "ログインが完了しませんでした" : undefined));
            resolve(response);
        });
    });
    const [target, hash] = result.split("#");
    const values = new URLSearchParams(hash);
    const token = values.get("access_token"), seconds = Number(values.get("expires_in"));
    if (target !== redirect || values.get("state") !== state || !token || !(seconds > 0)) throw new LoginRequired();

    // login_hint は指定した本人である保証にはならない。書き込み前に同期先を照合する。
    const response = await fetch(USERINFO, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new LoginRequired();
    const { sub, email, name, picture } = await response.json();
    if (!sub || (!interactive && sub !== hint)) throw new LoginRequired();
    const session = { token, expires: Date.now() + seconds * 1000, account: { id: sub, email, name: name ?? "", picture: picture ?? "" } };
    await cache().set({ calendarAuth: session });
    return session;
}

/** Chrome でも Web 認証でログインした */
export const WEB = "calendarWebAuth";
export const usesWeb = async () => !nativeAuth() || !!(await chrome.storage.local.get(WEB))[WEB];

export const getToken = async (interactive: boolean) =>
    await usesWeb() ? (await webSession(interactive)).token : chromeToken(interactive);

export async function forget(token?: string): Promise<void> {
    if (await usesWeb() || !token) await cache().remove("calendarAuth");
    if (!nativeAuth()) return;
    return new Promise<void>(resolve => {
        if (token) chrome.identity.removeCachedAuthToken({ token }, () => resolve());
        else chrome.identity.clearAllCachedAuthTokens(() => resolve());
    });
}
