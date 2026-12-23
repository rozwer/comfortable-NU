/** Google カレンダーとの通信。background で動く。 */
import type { GoogleAccount } from "../../../types/calendar-sync";
import { forget, getToken, LoginRequired, nativeAuth, USERINFO, webSession } from "./auth";
export { LoginRequired } from "./auth";

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export class GoogleError extends Error {
    constructor(public status: number, message: string) {
        super(message);
        Object.setPrototypeOf(this, GoogleError.prototype);
    }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** 期限切れの認証は取り直し、混雑や一時的な障害は待ってやり直す。 */
export async function call(url: string, method = "GET", body?: unknown, wait = pause): Promise<any> {
    let renewed = false;
    for (let attempt = 0; ; attempt++) {
        const token = await getToken(false);
        let response: Response;
        try {
            response = await fetch(url, {
                method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch {
            if (attempt >= 3) throw new GoogleError(0, "Googleにつながりませんでした");
            await wait(1000 * 2 ** attempt);
            continue;
        }
        if (response.ok) return response.status === 204 ? undefined : response.json();
        if (response.status === 401) {
            await forget(token);
            if (renewed) throw new LoginRequired();
            renewed = true;
            continue;
        }
        const text = await response.text();
        const busy = response.status === 429 || response.status >= 500 || /rateLimitExceeded/i.test(text);
        if (busy && attempt < 3) {
            await wait(1000 * 2 ** attempt);
            continue;
        }
        if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(text)) {
            throw new LoginRequired("カレンダーへの書き込みが許可されていません。ログアウトして、もう一度ログインしてください");
        }
        throw new GoogleError(response.status, `Googleカレンダーのエラー（${response.status}）`);
    }
}

export async function getAccount(interactive = false): Promise<GoogleAccount> {
    if (!nativeAuth()) return (await webSession(interactive)).account;
    if (interactive) await getToken(true);
    const { sub, email, name, picture } = await call(USERINFO);
    return { id: sub, email, name: name ?? "", picture: picture ?? "" };
}

/** この拡張が入れた予定。90 日前からの分 */
export async function listEvents(now = Date.now()): Promise<any[]> {
    const events: any[] = [];
    for (const type of ["assignment", "quiz"]) {
        let page: string | undefined;
        do {
            const query = new URLSearchParams({
                timeMin: new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString(), maxResults: "250", singleEvents: "true",
                privateExtendedProperty: `itemType=${type}`, fields: "items(id,description,end,extendedProperties),nextPageToken", ...(page ? { pageToken: page } : {}),
            });
            const data = await call(`${EVENTS}?${query}`);
            events.push(...(data.items ?? []));
            page = data.nextPageToken;
        } while (page);
    }
    return events;
}

/** 同じ ID の予定がもうある時（前に消したものを含む）は、書き換えて元に戻す。 */
export async function addEvent(event: { id: string }): Promise<void> {
    try {
        await call(EVENTS, "POST", event);
    } catch (error) {
        if (!(error instanceof GoogleError) || error.status !== 409) throw error;
        await call(`${EVENTS}/${event.id}`, "PUT", { ...event, status: "confirmed" });
    }
}
export const changeEvent = (id: string, event: object) => call(`${EVENTS}/${encodeURIComponent(id)}`, "PATCH", event);
/** 利用者が先に消していれば、消えたものとして扱う。 */
export async function removeEvent(id: string): Promise<void> {
    try {
        await call(`${EVENTS}/${encodeURIComponent(id)}`, "DELETE");
    } catch (error) {
        if (!(error instanceof GoogleError) || ![404, 410].includes(error.status)) throw error;
    }
}
