import { canSync, forget, getToken, LoginRequired } from "../features/calendar/auth";
import oauth from "../features/calendar/oauth.json";
import manifest from "../../manifest.json";

const { manifestFor } = require("../../tasks/manifest-webpack-plugin");
const edge = "https://adajbdapblogpigfidemhaddanpodbij.chromiumapp.org/";
const hash = "60d8c4a263a2052e5dd0937e4ebc02e67dc0483e";
let session: Record<string, any>, requests: URLSearchParams[], redirect: string, state: string | null;
const config = oauth.clientId;

beforeEach(() => {
    oauth.clientId = "web-client";
    session = {};
    requests = [];
    redirect = edge;
    state = null;
    Object.assign(globalThis, {
        crypto: { randomUUID: () => "test-state" },
        fetch: async () => ({ ok: true, json: async () => ({ sub: "account" }) }),
        chrome: {
            runtime: {},
            identity: {
                getRedirectURL: () => redirect,
                launchWebAuthFlow: ({ url, interactive }: any, done: (url: string) => void) => {
                    const query = new URL(url).searchParams;
                    requests.push(query);
                    expect(interactive).toBe(query.get("prompt") !== "none");
                    done(`${query.get("redirect_uri")}#state=${state ?? query.get("state")}&access_token=token${requests.length}&expires_in=3600`);
                },
            },
            storage: {
                local: { get: async () => ({ calendarAccountId: "account" }) },
                session: {
                    get: async () => session, set: async (data: object) => Object.assign(session, data),
                    remove: async (key: string) => { delete session[key]; },
                },
            },
        },
    });
});
afterEach(() => { oauth.clientId = config; });

test("Chrome は既存の認証を使い、Edge と Brave は Web クライアントが必要", async () => {
    oauth.clientId = "";
    (chrome.identity as any).getAuthToken = (_: any, done: any) => done("existing");
    const brand = (name: string) => Object.defineProperty(globalThis, "navigator", {
        configurable: true, value: { userAgentData: { brands: [{ brand: name }] } },
    });
    brand("Google Chrome");
    expect(await getToken(false)).toBe("existing");
    for (const name of ["Microsoft Edge", "Brave"]) {
        brand(name);
        expect(canSync()).toBe(false);
    }
    expect(requests).toHaveLength(0);
});

test("Web 認証は期限まで再利用し、期限切れは同じアカウントで静かに取り直す", async () => {
    expect(await getToken(true)).toBe("token1");
    expect(requests[0].get("redirect_uri")).toBe(edge);
    expect(await getToken(false)).toBe("token1");
    session.calendarAuth.expires = Date.now() - 1;
    expect(await getToken(false)).toBe("token2");
    expect(Object.fromEntries(requests[1])).toMatchObject({ prompt: "none", login_hint: "account" });
    await forget("token2");
    expect(session).toEqual({});
    await getToken(true);
    await forget();
    expect(session).toEqual({});
});

test("Firefox のループバック URI、state と同期先の照合", async () => {
    redirect = `https://${hash}.extensions.allizom.org/`;
    state = "mismatch";
    await expect(getToken(true)).rejects.toThrow(LoginRequired);
    expect(requests[0].get("redirect_uri")).toBe(`http://127.0.0.1/mozoauth2/${hash}`);
    state = null;
    (globalThis as any).fetch = async () => ({ ok: true, json: async () => ({ sub: "other" }) });
    await expect(getToken(false)).rejects.toThrow(LoginRequired);
    expect(session).toEqual({});
});

test("Firefox だけ MV3 の背景処理とシラバス権限を変更し、認証の申告をビルドに合わせる", () => {
    const ff = manifestFor("firefox", false);
    expect(ff.manifest_version).toBe(3);
    expect(ff.background).toEqual({ scripts: ["background.js"] });
    expect(ff.host_permissions).toContain(manifest.optional_host_permissions[0]);
    expect(ff.optional_host_permissions).toBeUndefined();
    expect(ff.oauth2).toBeUndefined();
    const required = (m: any) => m.browser_specific_settings.gecko.data_collection_permissions.required;
    expect(required(ff)).not.toContain("authenticationInfo");
    const enabled = manifestFor("firefox", true);
    expect(required(enabled)).toContain("authenticationInfo");
    expect(ff.permissions).not.toContain("identity");
    expect(enabled.permissions).toContain("identity");
    expect(enabled.host_permissions).toContain("https://www.googleapis.com/*");
    expect(manifestFor("chrome")).toEqual(manifest);
});
