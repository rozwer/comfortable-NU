/**
 * 統一ロガー
 * 本番ビルドでは DEBUG レベルのログを除外する
 */

const enum LogLevel {
    DEBUG = 0,
    INFO = 1,
    WARN = 2,
    ERROR = 3
}

// ブラウザに process は無い。この形のままなら、ビルドの時に値へ置き換わる
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const MIN_LEVEL: LogLevel = IS_PRODUCTION ? LogLevel.INFO : LogLevel.DEBUG;

/** 拡張の更新で処理が途切れただけのもの。再読み込みを案内する（account.ts の watchUpdate）ので、記録しない */
const isCutOff = (args: any[]) => args.some(arg => /Extension context invalidated|拡張が新しくなりました/.test(String(arg?.message ?? arg)));

function createLogger(prefix: string) {
    return {
        debug(...args: any[]) {
            if (MIN_LEVEL <= LogLevel.DEBUG) {
                console.log(`[${prefix}]`, ...args);
            }
        },
        info(...args: any[]) {
            if (MIN_LEVEL <= LogLevel.INFO) {
                console.log(`[${prefix}]`, ...args);
            }
        },
        warn(...args: any[]) {
            if (MIN_LEVEL <= LogLevel.WARN && !isCutOff(args)) {
                console.warn(`[${prefix}]`, ...args);
            }
        },
        error(...args: any[]) {
            if (!isCutOff(args)) console.error(`[${prefix}]`, ...args);
        }
    };
}

export { createLogger };
export type Logger = ReturnType<typeof createLogger>;
