import { EntityProtocol, EntryProtocol } from "../entity/type";
import { dismissalTime } from "./dismissal";

/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-28
 * Changes    : エントリーマージ時にcheckTimestampフィールドを保持
 * Category   : データ処理
 * -----------------------------------------------------------------
 */

/** 非表示の期限がまだ来ていない */
export const isDismissed = ({ checkTimestamp }: { checkTimestamp?: string | number }) => dismissalTime(checkTimestamp) > Date.now();

const getEntitiesMap = <Entity extends EntityProtocol>(entities: Array<Entity>): Map<string, Entity> => {
    return entities.reduce((map, entity) => {
        return map.set(entity.course.id, entity);
    }, new Map<string, Entity>());
};

export const mergeEntities = <Entity extends EntityProtocol>(oldEntities: Array<Entity>, newEntities: Array<Entity>): Array<Entity> => {
    const entities: Array<Entity> = [];
    const oldEntityMap = getEntitiesMap(oldEntities);
    const newEntityMap = getEntitiesMap(newEntities);
    newEntityMap.forEach((entity, id) => {
        const oldEntity = oldEntityMap.get(id);
        if (oldEntity !== undefined) {
            // 既読の講義に新しいものが増えたら、未読に戻す。小テストには既読が無い（いつも true）。
            const known = oldEntity.getEntriesMap();
            entity.isRead = entity.isRead || (oldEntity.isRead && entity.entries.every(({ id }) => known.has(id)));
            entity.entries = mergeEntries(known, entity.getEntriesMap());
        }
        entities.push(entity);
    });
    return entities;
};

export const mergeEntries = <Entry extends EntryProtocol>(oldEntryMap: Map<string, Entry>, newEntryMap: Map<string, Entry>): Array<Entry> => {
    const entries: Array<Entry> = [];
    newEntryMap.forEach((entry, id) => {
        const oldEntry = oldEntryMap.get(id);
        if (oldEntry !== undefined) {
            // 提出済み状態は一度trueになったら戻さない（API値またはキャッシュ値のどちらかがtrue）
            entry.hasFinished = entry.hasFinished || oldEntry.hasFinished;
            // checkTimestampフィールドも保持する（null/undefinedでない場合）
            if ((oldEntry as any).checkTimestamp !== null && (oldEntry as any).checkTimestamp !== undefined) {
                (entry as any).checkTimestamp = (oldEntry as any).checkTimestamp;
            }
        }
        entries.push(entry);
    });
    // 締切が過ぎて一覧から外れたものも、非表示の印は残す。締切が延びた時に印ごと戻る。
    oldEntryMap.forEach((entry, id) => {
        if (!newEntryMap.has(id) && entry.getCloseDate() <= Date.now() / 1000 && isDismissed(entry)) entries.push(entry);
    });
    return entries;
};
