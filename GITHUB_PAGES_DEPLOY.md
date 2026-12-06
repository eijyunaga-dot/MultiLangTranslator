# MultiLang Translator PWA 公開・運用ガイド（GitHub Pages + GAS）

本ドキュメントは、**MultiLang Translator** の Web / PWA 版を **GitHub Pages（無料・HTTPS）** 上に公開し、**Google Apps Script (GAS)** を無料翻訳プロキシとして利用して iPhone / iPad / PC ブラウザから使うための手順書です。

> **使い分けの目安**
> - **個人利用・無料・サーバー管理不要で始めたい**: 本ガイド（**GitHub Pages + GAS**）
> - **Google Workspace 社内限定公開 (IAP) や公式 Cloud Translation v3 / Cloud TTS を使いたい**: [PWA_DEPLOY.md](./PWA_DEPLOY.md)（Firebase / Cloud Run）

---

## 1. 全体構成

1. **フロントエンド（GitHub Pages）**:
   - 多言語仮想キーボード（13レイアウト・Singlish・Myanmar3・ピンイン・ハングル等）
   - 日本語読み上げ（iPhone / iPad / ブラウザ標準の Web Speech API — 無料）
   - Service Worker によるアプリシェルキャッシュ・ホーム画面追加（PWA）
2. **翻訳プロキシ（GAS ウェブアプリ）**:
   - [gas-proxy/Code.gs](./gas-proxy/Code.gs) を Google Apps Script に貼り付けてウェブアプリ公開
   - GAS 標準の `LanguageApp.translate` を使用して Google 翻訳を実行（API キー・課金設定不要）

---

## 2. Step 1: GAS（Google Apps Script）翻訳プロキシのデプロイ

1. ブラウザで [Google Apps Script](https://script.google.com/) を開き、**「新しいプロジェクト」** を作成します（プロジェクト名例: `MultiLang Translator GAS Proxy`）。
2. エディタ上の初期コード（`Code.gs`）をすべて削除し、リポジトリ内の [gas-proxy/Code.gs](./gas-proxy/Code.gs) の内容をそのまま貼り付けて保存します（`Cmd + S`）。
3. 画面右上の **「デプロイ」→「新しいデプロイ」** をクリックします。
4. 種類の選択（歯車アイコン）から **「ウェブアプリ」** を選び、以下を設定します：
   - **説明**: `v4.0.0` など任意
   - **次のユーザーとして実行**: **自分**
   - **アクセスできるユーザー**: **全員**
     > ※ Google Workspace アカウントの場合、「組織内の全員」ではなく **「全員」** にしないと iPhone/iPad や他端末の `credentials: "omit"` リクエストで認証リダイレクトが起き、CORS エラーになります。
5. **「デプロイ」** を押し、アクセス承認画面が出たら自分の Google アカウントで許可します。
6. 発行された **ウェブアプリ URL**（`https://script.google.com/macros/s/XXXX.../exec`）をコピーして控えます。
7. **動作確認**: コピーした URL をブラウザのアドレスバーで開き、以下のような JSON が表示されれば成功です：
   ```json
   {"status":"ok","runtime":"gas","version":"4.0.0","tokenRequired":false}
   ```

### （任意）簡易アクセス制限トークンを設定したい場合
不特定多数に GAS URL を直接使われるのを防ぎたい場合は、簡易的な共有トークンを設定できます：
1. GAS エディタ左メニューの **「プロジェクトの設定」（歯車）→「スクリプト プロパティ」→「スクリプト プロパティを追加」**
2. プロパティ名に `API_TOKEN`、値に任意のパスワード文字列を設定して保存
3. 以降、PWA 側の ⚙️ 設定画面（または GitHub Variables `VITE_GAS_API_TOKEN`）に同じ文字列を入力した端末だけが翻訳を実行できるようになります。

> **GAS のコードを後から修正した場合の注意**: GAS では「デプロイ」→「デプロイを管理」→ 鉛筆アイコン → バージョンを **「新バージョン」** にして再デプロイしないと変更が反映されません。

---

## 3. Step 2: GitHub リポジトリ作成 & GitHub Pages 公開

> GitHub 無料プランで GitHub Pages を使う場合、リポジトリは **Public** にしてください（GAS URL 自体はアプリ内設定画面から保存するか、公開しても問題ない構成で運用します。`API_TOKEN` を公開ビルドに埋め込みたい場合は Private リポジトリ＋GitHub Pro 等を検討し、Public リポジトリではアプリ設定画面から各端末で入力する運用をおすすめします）。

### 3.1 リポジトリ初期化とプッシュ
```bash
cd /Volumes/DevSSD/Windows移行/multilang-translator

# Git 未初期化の場合
git init -b main
git add .
git commit -m "feat: add GitHub Pages + GAS PWA support"

# GitHub CLI (gh) を使う場合、または GitHub Web で作成したリモートを追加して push
gh auth login
gh repo create multilang-translator --public --source=. --remote=origin --push
```

### 3.2 GitHub Pages の有効化
1. GitHub 上でリポジトリの **Settings → Pages** を開きます。
2. **Build and deployment → Source** を **「GitHub Actions」** に変更します。
3. （任意）全利用者のブラウザに GAS URL を最初から組み込みたい場合：
   - **Settings → Secrets and variables → Actions → Variables** タブで **New repository variable** を作成
   - Name: `VITE_WEB_API_BASE_URL`
   - Value: 先ほどコピーした GAS ウェブアプリ URL（`https://script.google.com/macros/s/.../exec`）
   - ※ 設定しない場合でも、各端末の ⚙️ 設定画面から GAS URL を一度入力・保存すれば利用できます。
4. `main` ブランチへの push（または **Actions → Deploy PWA to GitHub Pages → Run workflow**）が完了すると、`https://<ユーザー名>.github.io/<リポジトリ名>/` に PWA が公開されます。

---

## 4. Step 3: iPhone / iPad / ブラウザでの初期設定と利用方法

1. Safari で公開された URL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）を開きます。
2. ビルド時に `VITE_WEB_API_BASE_URL` を設定していない場合は、右上の **⚙️ ボタン** を開き：
   - **「翻訳バックエンド / GAS ウェブアプリ URL」** に GAS の `/exec` URL を貼り付け
   - **「🔍 接続テスト」** を押して `✅ GAS 翻訳プロキシに接続できました` を確認
   - （`API_TOKEN` を設定している場合は「共有トークン」も入力）
   - **「保存」** を押します。
3. **ホーム画面に追加（PWA 化）**:
   - Safari の共有ボタン（□↑）→ **「ホーム画面に追加」** をタップすると、アドレスバーなしの全画面アプリとして起動できます。
4. **入力切替**:
   - 画面内の仮想キーボード使用中は iOS 標準キーボードを抑止します。標準キーボードや音声入力を使いたいときは **「📱 OS入力へ切替」** をタップしてください。

---

## 5. ローカルでの確認コマンド

```bash
# 1. Lint & 型チェック
npm run lint
npx tsc -b --noEmit

# 2. GAS プロキシ単体テスト & Cloud Run API テスト
npm run test:gas
npm run test:api

# 3. GitHub Pages 向けビルド確認（相対パス ./ ベース）
npm run build:gh-pages

# 4. サブパス指定ビルド確認（例: /multilang-translator/）
VITE_BASE_PATH=/multilang-translator/ npm run build:pwa
```

---

## 6. 制限事項・トラブルシューティング

- **GAS の日次利用上限**: Google 無料アカウントの `LanguageApp.translate` には 1 日あたり約 5,000〜20,000 回相当のクォータ制限があります（通常個人利用では十分ですが、大量アクセスには Cloud Translation API への切り替えを推奨）。
- **自動言語検出バッジ**: GAS の `LanguageApp.translate` は検出言語コードを返さない仕様のため、Web/GAS モードでは「検出: ○○」バッジは表示されません（自動検出翻訳自体は正常に動作します）。
- **接続テストで HTML や CORS エラーになる場合**:
  - GAS の URL 末尾が `/dev` ではなく **`/exec`** になっているか確認してください。
  - デプロイ設定の「アクセスできるユーザー」が **「全員」** になっているか確認してください。
