# Comfortable Sakai

Sakai LMS（TACT など）をより快適に使うためのブラウザ拡張です。課題・小テスト・資料を見やすく整理し、コース横断のチェックやスケジュール連携をサポートします。


## 対応環境
- Sakai 20 / 21（主要機能を確認済み）
- TACT（名古屋大学）
- それ以外のバージョンは一部未検証

## インストール

### Chrome・Edge・Brave

[Chrome ウェブストア](https://chromewebstore.google.com/detail/comfortable-nu/adajbdapblogpigfidemhaddanpodbij)で「追加」を押し、TACTを開き直します。Edgeで確認が出たら「他のストアからの拡張機能を許可」を選びます。

### Firefox（パソコン版 140 以降）

一般配布には Mozilla の署名が必要です。開発版を試すには、Firefox用のZIPを展開し、`about:debugging#/runtime/this-firefox` →「一時的なアドオンを読み込む」→ 展開した中の `manifest.json` を選びます。Firefoxを終了すると外れます。

Chrome以外でGoogle同期のボタンがない場合は、カレンダーの窓で「ファイルで保存」を押し、保存した .ics をカレンダーで開いてください。

### Safari（試作版）

1. App Store で無料の [Userscripts](https://apps.apple.com/jp/app/userscripts/id1463298887) を入れます。
2. iPhone・iPadは「設定」→「アプリ」→「Safari」→「機能拡張」→「Userscripts」をオンにします。Macは「Safari」→「設定」→「機能拡張」で Userscripts にチェックを入れます。
3. Userscripts アプリを開き、「Set Userscripts Directory」で保存用のフォルダを選びます。次に Safari で [comfortable-nu.user.js](https://rozwer.github.io/comfortable-NU/comfortable-nu.user.js) を開き、Userscripts のボタンから入れます。
4. Safari で [TACT](https://tact.ac.thers.ac.jp/portal) を開き、ページメニューまたはツールバーの「Userscripts」でこのサイトへのアクセスを許可します。再読み込み後、上部に時間割のボタンが出れば完了です。シラバスの読み込み時に確認が出たら、シラバスのサイトも許可します。

Safariではカレンダーは .ics 保存、複数資料はZIP保存です。NUSSの資料は元のリンクを開いて保存してください。

## 主な機能（抜粋）
- 課題タブの強化: 期限に応じた色分け、再提出/遅延可のタグ表示、非公開課題の表示切替
- タブ拡張: 隠すタブ、提出済みタブ、自動振り分け
- 時間割ビュー: コースを時間割形式で一覧し各サイトへ移動
- Google カレンダー連携: TACT アクセス時に自動同期（設定により制御）
- メモ/資料管理: コースごとのメモ、外部リンク、資料のフォルダ表示と一括ダウンロード
- 通知バッジ: 未確認の新着課題を表示
- miniSakai: コース横断の課題/小テスト一覧、メモ課題の追加、チェックボックス管理
- キャッシュ: REST API 取得の間隔調整（既定: 課題2分・小テスト10分）

## ビルド（開発者向け）
```bash
npm install
export NODE_ENV=production
npm run build:all
```
出力は `dist/release/` に作成されます。各ブラウザごとのビルドは `npm run build:<browser>`（chrome|firefox|edge|safari）を参照してください。

## テスト
```bash
npm test
```

## プライバシーポリシー
当拡張のデータ取扱いは `PRIVACY_POLICY.md` を参照してください。

## ライセンス
Apache-2.0
