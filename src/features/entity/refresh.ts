import { Course } from "../course/types";
import { mergeEntities } from "../merge";
import { fromStorage, toStorage, updateStorage } from "../storage";
import { eachLimited } from "../cache";
import { EntityProtocol } from "./type";
import { createLogger } from "../../utils/logger";

const logger = createLogger("refresh");

// 取得に失敗した講義だけ前回の内容を保持する。正常な空配列は最新の結果として扱う。
export async function refreshEntities<T extends EntityProtocol>(
    hostname: string,
    courses: Course[],
    decode: (stored: any) => T[],
    load: (course: Course) => Promise<T>,
    storageKey: string,
    timeKey: string,
    includeCachedOnError: boolean
): Promise<T[]> {
    if (courses.length === 0) return includeCachedOnError ? fromStorage(hostname, storageKey, decode) : [];
    const failed = new Set<string>();
    // 一度に全講義を頼むと、順番待ちの間に時間切れになる。
    const results = await eachLimited(courses, 6, async course => {
        try {
            return await load(course);
        } catch (error) {
            failed.add(course.id);
            logger.warn(`Could not refresh ${storageKey} for ${course.id}`, error);
            return undefined;
        }
    });
    let fresh: T[] = [];
    // 取得を待つ間に付けた非表示や既読を消さないよう、保存する直前の内容に重ねる。
    const combined = await updateStorage<T[]>(hostname, storageKey, [], raw => {
        const stored = decode(raw);
        fresh = mergeEntities(stored, results.filter((result): result is Awaited<T> => result !== undefined));
        return [...fresh, ...stored.filter(entity => failed.has(entity.course.id))];
    });
    // null は一部または全件の取得失敗。次のアクセスで再取得する。
    await toStorage(hostname, timeKey, failed.size ? null : Date.now() / 1000);
    // カレンダーへは今回取得できたデータだけを渡す。
    return includeCachedOnError ? combined : fresh;
}
