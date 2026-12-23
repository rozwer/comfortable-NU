/** カレンダー同期で、画面と background がやり取りする形 */
export interface GoogleAccount { id: string; email: string; name: string; picture: string }

/** due はミリ秒。done は提出済み */
export interface CalendarItem { type: "assignment" | "quiz"; id: string; title: string; due: number; course: string; courseId: string; url: string; done: boolean }

/** courses: 種類ごとに、最新の内容を取れた講義。missed: 取れなかった講義の数 */
export interface Collected { items: CalendarItem[]; courses: Record<CalendarItem["type"], string[]>; missed: number }

export interface SyncResult { added: number; changed: number; removed: number; failed: number; missed: number; reason?: string }

export interface ChromeResponse { success: boolean; account?: GoogleAccount; unavailable?: "setup" | "file"; native?: boolean; result?: SyncResult; error?: string; login?: boolean }
