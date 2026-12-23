/** ログイン画面が開いたまま残っても、ほかの処理を待たせない */
test("Googleのログインが終わらなくても、同期画面のアカウント確認とやり直しは進む", async () => {
    const event = { addListener: () => undefined };
    const stored: Record<string, any> = {};
    const waiting: ((token?: string) => void)[] = [];
    let listener: any;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgentData: { brands: [{ brand: "Google Chrome" }] } } });
    Object.assign(globalThis, {
        fetch: async () => ({ ok: true, status: 200, json: async () => ({ sub: "account", email: "a@example.com" }) }),
        chrome: {
            runtime: { onConnect: event, onInstalled: event, onStartup: event, onMessage: { addListener: (f: any) => { listener = f; } } },
            alarms: { onAlarm: event, get: (_: string, done?: any) => done ? done() : Promise.resolve(undefined), create: () => undefined, clear: async () => true },
            tabs: { query: async () => [] },
            identity: { getAuthToken: ({ interactive }: any, done: any) => interactive ? waiting.push(done) : done("token") },
            storage: {
                onChanged: event,
                local: {
                    get: (_: any, done?: any) => done ? done(stored) : Promise.resolve(stored),
                    set: (data: object, done?: any) => { Object.assign(stored, data); return done ? done() : Promise.resolve(); },
                },
            },
        },
    });
    await import("../background");
    const ask = (action: string) => new Promise<any>(resolve => listener({ action }, {}, resolve));
    const soon = (work: Promise<any>) => Promise.race([work, new Promise(resolve => setTimeout(() => resolve("止まった"), 300))]);

    void ask("calendarLogin"); // 画面を閉じずに放置
    expect(await soon(ask("calendarAccount"))).toMatchObject({ success: true, account: undefined });
    const again = ask("calendarLogin");
    await new Promise(resolve => setTimeout(resolve, 20));
    waiting[1]("token");
    expect(await soon(again)).toMatchObject({ success: true, account: { id: "account" } });
    expect(stored).toMatchObject({ userAuthenticatedExplicitly: true, calendarAccountId: "account" });
});
