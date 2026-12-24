/**
 * 講義ごとのお知らせの停止。止めた講義のお知らせは新着にも未読にも数えず、ベルの通知も消す。一覧と検索には残る。
 * あわせて、TACT の「設定 > 通知」にある講義別のメール設定も切り替える。
 */
import { fetchDirect } from "../api/fetch";
import { fromStorage, updateStorage, withLock } from "../storage";
import { createLogger } from "../../utils/logger";

const logger = createLogger("mute");
const KEY = "mutedCourses";
const PREF = "noti:types:sakai:announcement_override";
const STOP = "1";
/** TACT では、講義別の値が 0 なら全体の設定に従う */
const FOLLOW = "0";
/** 講義 ID ごとの、止める前のメール設定（読めなかった時は無い）。todo: メール設定をまだ止められていない */
interface Stop { before?: string; todo?: boolean }
export type Muted = Record<string, Stop>;
/** 再開したが、メール設定を戻せていない講義と、戻す値 */
const LEFT = "mailToRestore";

export const loadMuted = () => fromStorage<Muted>(location.hostname, KEY, stored => stored ?? {});
const loadLeft = () => fromStorage<Record<string, string>>(location.hostname, LEFT, stored => stored ?? {});

const userId = async (): Promise<string> => (await fetchDirect("/direct/user/current.json")).id;
async function mailSetting(user: string, courseId: string): Promise<string> {
    return String((await fetchDirect(`/direct/userPrefs/key/${user}/${PREF}.json`)).data?.[courseId] ?? FOLLOW);
}

/** 書いた後に読み戻し、変わっていなければ失敗とする。 */
async function setMail(user: string, courseId: string, value: string): Promise<void> {
    if (await mailSetting(user, courseId) === value) return;
    const response = await fetch(`/direct/userPrefs/updateKey/${user}/${PREF}?queryString=${encodeURIComponent(`${courseId}=${value}`)}`, { method: "PUT", credentials: "include" });
    if (!response.ok || await mailSetting(user, courseId) !== value) throw new Error(`Mail setting failed: ${response.status}`);
}

const saveMuted = (courseId: string, value?: Stop) => updateStorage<Muted>(location.hostname, KEY, {}, stored => {
    const next = { ...stored };
    if (value) next[courseId] = value;
    else delete next[courseId];
    return next;
});
const saveLeft = (courseId: string, value?: string) => updateStorage<Record<string, string>>(location.hostname, LEFT, {}, stored => {
    const next = { ...stored };
    if (value !== undefined) next[courseId] = value;
    else delete next[courseId];
    return next;
});

/** 画面や別のタブの操作と、やり直しが重ならないようにする */
const inTurn = <T>(run: () => Promise<T>) => withLock("cnu-mail", run);

/** mail: TACT のメール設定も変えられたか */
export const setMuted = (courseId: string, muted: boolean): Promise<{ list: Muted; mail: boolean }> => inTurn(async () => {
    const old = (await loadMuted())[courseId];
    if (muted) {
        await saveMuted(courseId, { ...old, todo: true });
        const mail = await stopMail(courseId);
        return { list: await loadMuted(), mail };
    }
    // 戻す値は、戻し終わるまで別に控えておく。
    if (old?.before !== undefined) await saveLeft(courseId, old.before);
    return { list: await saveMuted(courseId), mail: await putBack(courseId) };
});

async function stopMail(courseId: string): Promise<boolean> {
    try {
        const user = await userId();
        const before = (await loadMuted())[courseId]?.before ?? (await loadLeft())[courseId] ?? await mailSetting(user, courseId);
        // 元の値を控えてから変える。
        await saveMuted(courseId, { before, todo: true });
        await saveLeft(courseId);
        await setMail(user, courseId, STOP);
        await saveMuted(courseId, { before });
        return true;
    } catch (error) {
        logger.warn("TACT のメール設定を変えられませんでした", error);
        return false;
    }
}

/** 途中で失敗したメール設定（止める分と戻す分）を、もう一度変える。残りが無ければ true */
export const retryMail = (): Promise<boolean> => inTurn(async () => {
    const muted = await loadMuted();
    let done = true;
    for (const id of Object.keys(muted)) if (muted[id].todo || muted[id].before === undefined) done = await stopMail(id) && done;
    return await putBack() && done;
});

/** 戻せていないメール設定を戻す。残りが無ければ true */
async function putBack(only?: string): Promise<boolean> {
    const left = await loadLeft();
    const ids = Object.keys(left).filter(id => only === undefined || id === only);
    if (!ids.length) return true;
    try {
        const user = await userId();
        for (const id of ids) {
            await setMail(user, id, left[id]);
            await saveLeft(id);
        }
        return true;
    } catch (error) {
        logger.warn("TACT のメール設定を戻せませんでした", error);
        return false;
    }
}
