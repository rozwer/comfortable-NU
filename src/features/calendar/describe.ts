import type { SyncResult } from "../../../types/calendar-sync";

export function describeResult({ added, changed, removed, failed, missed, reason }: SyncResult): string {
    const done = [added && `${added}件をカレンダーに追加`, changed && `${changed}件を更新`, removed && `取り消された${removed}件を削除`].filter(Boolean).join("、");
    if (missed) return `${done ? `${done}しました。` : ""}${missed}件の講義は締切を取得できませんでした。時間をおいて、もう一度同期してください`;
    if (failed) return `${done ? `${done}しました。` : ""}${failed}件は入れられませんでした（${reason}）`;
    return done ? `${done}しました` : "カレンダーは最新です";
}
