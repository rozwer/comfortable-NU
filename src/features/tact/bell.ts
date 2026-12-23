/** TACT の右上のベルから、読んだ・片付けたお知らせの通知を消す。通知の「×」と同じ窓口を使う。 */
import { eachLimited } from "../cache";
import { fetchDirect } from "../api/fetch";
import { createLogger } from "../../utils/logger";

const logger = createLogger("bell");
export interface Alert { id: number | string; event: string; ref: string }

/** 同じお知らせに、公開や日程変更の通知が重なることがある。返却の印には、その課題の評価の通知だけを対応させる。 */
export function alertsFor(alerts: Alert[], keys: string[]): Alert[] {
    const wanted = new Set(keys.map(key => key.split(":").slice(0, 2).join(":")));
    return alerts.filter(({ event, ref }) => {
        const parts = (ref ?? "").split("/");
        if (event.startsWith("annc.")) return wanted.has(`n:${parts[parts.length - 1]}`);
        return event === "asn.grade.submission" && wanted.has(`r:${parts[4]}`);
    });
}

/** 続けて読んだ時に、大きな一覧を何度も取らない */
let recent: { at: number; alerts: Promise<Alert[]> } | undefined;
const loadAlerts = (): Promise<Alert[]> => {
    if (!recent || Date.now() - recent.at > 60 * 1000) {
        const alerts = fetchDirect("/direct/portal/bullhornAlerts.json").then(data => (data.alerts ?? []) as Alert[]);
        const mine = recent = { at: Date.now(), alerts };
        alerts.catch(() => { if (recent === mine) recent = undefined; });
    }
    return recent.alerts;
};

let queue: Promise<unknown> = Promise.resolve();

/** 消せなかったものがあれば false */
export function clearBell(keys: string[]): Promise<boolean> {
    const run = queue.then(async () => {
        const targets = alertsFor(await loadAlerts(), keys);
        if (!targets.length) return true;
        const done = new Set<Alert["id"]>();
        await eachLimited(targets, 4, async ({ id }) => {
            const response = await fetch(`/direct/portal/clearBullhornAlert?id=${encodeURIComponent(id)}`, { credentials: "include", cache: "no-store" }).catch(() => undefined);
            if (response?.ok) done.add(id);
        });
        const left = (await loadAlerts()).filter(({ id }) => !done.has(id));
        if (recent) recent.alerts = Promise.resolve(left);
        done.forEach(id => document.getElementById(`portal-bullhorn-alert-${id}`)?.remove());
        const counter = document.getElementById("bullhorn-counter");
        if (counter && done.size) left.length ? counter.textContent = String(left.length) : counter.remove();
        return done.size === targets.length;
    }).catch(error => {
        logger.warn("ベルの通知を消せませんでした", error);
        return false;
    });
    queue = run;
    return run;
}
