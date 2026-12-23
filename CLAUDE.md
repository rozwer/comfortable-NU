# Comfortable NU

名古屋大学 Sakai LMS (TACT) 向けブラウザ拡張機能。課題・小テスト管理、時間割、Google カレンダー連携などを提供。

## Tech Stack

- **Language**: TypeScript (strict mode, target ES5)
- **UI**: React 18
- **Bundler**: webpack 5 + ts-loader
- **Testing**: Jest + ts-jest
- **Lint/Format**: ESLint + Prettier
- **Platform**: Chrome Extension Manifest V3 (Firefox/Edge/Safari もサポート)

## Project Structure

```
src/
├── background.ts        # Service Worker (課題取得・キャッシュ・通知)
├── content_script.ts    # ページ注入スクリプト
├── calendarSync.ts      # Google カレンダー同期
├── minisakai.tsx         # miniSakai ポップアップ UI
├── subsakai.tsx          # サブ Sakai UI エントリ
├── constant.ts          # 定数定義
├── utils.ts             # ユーティリティ関数
├── components/          # React コンポーネント
├── features/            # 機能別モジュール
└── tests/               # テスト
```

## Commands

```bash
npm install              # 依存インストール
npm test                 # テスト実行
npm run dev              # 専用 Chrome で実際の TACT に開発版を重ねる（保存で自動反映）
npm run build:chrome     # Chrome 向けビルド
node tasks/userscript.js # Safari 版（Userscripts アプリで動く 1 ファイル）を作る
node tasks/demo.js       # LP で動く拡張と、LP から配る Safari 版を、直前のビルドに差し替える
npm run build:firefox    # Firefox 向けビルド
npm run build:all        # 全ブラウザビルド
```

## Conventions

- JSX: `"react"` モード (`tsconfig.json`)
- `@typescript-eslint/ban-ts-comment`: off
- `@typescript-eslint/no-namespace`: off
- コード・コメントは日本語/英語混在可
- webpack エントリポイント: `background`, `content_script`, `subsakai`
