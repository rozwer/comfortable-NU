/** ログイン画面が開いたまま残っても、ほかの処理を待たせない */
test("Googleのログインが終わらなくても、同期画面のアカウント確認とやり直しは進む", async () => {
    const event = { addListener: () => undefined };
    const stored: Record<string, any> = {}, session: Record<string, any> = {};
    const waiting: ((token?: string) => void)[] = [];
    let listener: any;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgentData: { brands: [{ brand: "Google Chrome" }] } } });
    Object.assign(globalThis, {
        crypto: { randomUUID: () => "state" },
        fetch: async () => ({ ok: true, status: 200, json: async () => ({ sub: "account", email: "a@example.com" }) }),
        chrome: {
            runtime: { onConnect: event, onInstalled: event, onStartup: event, onMessage: { addListener: (f: any) => { listener = f; } } },
            alarms: { onAlarm: event, get: (_: string, done?: any) => done ? done() : Promise.resolve(undefined), create: () => undefined, clear: async () => true },
            tabs: { query: async () => [] },
            identity: {
                getAuthToken: ({ interactive }: any, done: any) => interactive ? waiting.push(done) : done("token"),
                getRedirectURL: () => "https://id.chromiumapp.org/",
                launchWebAuthFlow: ({ url }: any, done: any) => {
                    const query = new URL(url).searchParams;
                    done(`https://id.chromiumapp.org/#state=${query.get("state")}&access_token=web&expires_in=3600`);
                },
                clearAllCachedAuthTokens: (done: any) => done(),
            },
            storage: {
                onChanged: event,
                session: { get: async () => session, set: async (data: object) => { Object.assign(session, data); }, remove: async (key: string) => { delete session[key]; } },
                local: {
                    get: (_: any, done?: any) => done ? done(stored) : Promise.resolve(stored),
                    remove: async (keys: string[]) => { keys.forEach(key => delete stored[key]); },
                    set: (data: object, done?: any) => { Object.assign(stored, data); return done ? done() : Promise.resolve(); },
                },
            },
        },
    });
    await import("../background");
    const ask = (action: string, web = false) => new Promise<any>(resolve => listener({ action, web }, {}, resolve));
    const soon = (work: Promise<any>) => Promise.race([work, new Promise(resolve => setTimeout(() => resolve("止まった"), 300))]);

    void ask("calendarLogin"); // 画面を閉じずに放置
    expect(await soon(ask("calendarAccount"))).toMatchObject({ success: true, account: undefined });
    const again = ask("calendarLogin");
    await new Promise(resolve => setTimeout(resolve, 20));
    waiting[1]("token");
    expect(await soon(again)).toMatchObject({ success: true, account: { id: "account" } });
    expect(stored).toMatchObject({ userAuthenticatedExplicitly: true, calendarAccountId: "account", calendarWebAuth: false });

    // Chrome の画面が出ない時は、Web 認証に切り替えてログインでき、そのあとも Web 認証を使い続ける
    await ask("calendarLogout");
    void ask("calendarLogin");
    expect(await soon(ask("calendarLogin", true))).toMatchObject({ success: true, account: { id: "account" } });
    expect(stored.calendarWebAuth).toBe(true);
    const { getToken } = await import("../features/calendar/auth");
    expect(await getToken(false)).toBe("web");
    await ask("calendarLogout");
    expect(stored.calendarWebAuth).toBeUndefined();
    expect(session).toEqual({});
});
