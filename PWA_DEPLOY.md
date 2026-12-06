# MultiLang Translator PWA デプロイガイド（企業版 Google / Firebase + Cloud Run）

本ドキュメントは、**MultiLang Translator** を企業版 Google 環境（Google Cloud Run / Firebase Hosting + Cloud Translation API / IAP）上に PWA として展開し、社内 iPad / iPhone から安全に利用するための手順書です。

---

## 1. アーキテクチャ選択

### パターン A: Cloud Run 単体 ＋ IAP（社内限定公開に最もおすすめ）
- **特徴**: 1 つの Cloud Run コンテナで **PWA 静的画面 (`dist/`)** と **翻訳/TTS API (`/api/*`)** の両方を配信します。
- **認証**: Google Cloud Load Balancing + **Identity-Aware Proxy (IAP)** を前面に置くことで、**自社の Google Workspace アカウントでログインした社員のみ**アクセス可能にできます（追加ログイン画面の開発不要）。
- **iPad / iPhone 動作**: 同一オリジン通信のため CORS 不要で、認証後のホーム画面 PWA 動作も最も安定します。

### パターン B: Firebase Hosting ＋ Cloud Run（CDN 配信重視・Google 社内認証または公開）
- **特徴**: 静的フロントエンドを Firebase Hosting（`firebase.json`）から配信し、`/api/**` を Cloud Run（`multilang-translator-api`）へリライトします。
- ※ 注意: Firebase Hosting の無料枠標準 URL に社内限定 SSO を掛ける場合は、Firebase Auth（Google Workspace ドメイン制限）または Cloud Armor / IAP 構成を併用してください。

---

## 2. 事前準備（GCP プロジェクト & API 有効化）

```bash
# GCP プロジェクトを設定
export PROJECT_ID="your-gcp-project-id"
export REGION="asia-northeast1"
gcloud config set project "$PROJECT_ID"

# 必要な API を有効化
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  translate.googleapis.com \
  texttospeech.googleapis.com
```

### サービスアカウント権限の付与
Cloud Run のデフォルトサービスアカウント（または専用サービスアカウント）に以下のロールを付与します（API キーの埋め込み不要・ADC 自動認証）:
- `roles/cloudtranslate.user`（Cloud Translation API v3 利用）
- ※ Cloud Text-to-Speech をサーバー側で使う場合は、API 有効化のみで追加ロール不要（課金対象になります）。

---

## 3. Cloud Run へのビルド & デプロイ

### パターン A（Cloud Run 単体で PWA + API を配信）
```bash
# ソースから直接 Cloud Build でコンテナ化＆Cloud Run へデプロイ
gcloud run deploy multilang-translator-api \
  --source . \
  --region "$REGION" \
  --platform managed \
  --set-env-vars "GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=global,ENABLE_CLOUD_TTS=false" \
  --allow-unauthenticated
```
- **⚠️ 社内限定公開にする場合**:
  - 上記に External Application Load Balancer + **IAP** を接続し、Cloud Run 側の Ingress を「内部と Cloud Load Balancing」に絞った上で、IAP で企業グループ / ドメインのみに `IAP-secured Web App User` を付与してください。
  - さらにアプリ側でも二重チェックする場合は環境変数 `ALLOWED_DOMAIN=your-company.co.jp` を設定します（`x-goog-authenticated-user-email` を検証します）。
- **音声読み上げのコスト方針**:
  - 既定値（`ENABLE_CLOUD_TTS=false`）では **iPad / iPhone 標準の音声読み上げ機能（無料）** を使用するため、Cloud TTS の課金は発生しません。
  - より高品質な AI 音声を使いたい場合のみ `ENABLE_CLOUD_TTS=true` にしてください。

### パターン B（Firebase Hosting ＋ Cloud Run 連携）
1. `.firebaserc.example` を `.firebaserc` にコピーし、`your-gcp-project-id` を実際のプロジェクト ID に書き換えます。
2. 上記と同じ手順で Cloud Run サービス `multilang-translator-api`（`asia-northeast1`）をデプロイします。
3. PWA をビルドし Firebase Hosting へデプロイします:
   ```bash
   npm run build:pwa
   firebase deploy --only hosting
   ```

---

## 4. ローカル環境での動作確認

ローカル PC で PWA ビルドと Node API サーバーをまとめて起動・確認できます（テスト用フォールバック翻訳有効化例）:

```bash
# 1. PWA フロントエンドをビルド
npm run build:pwa

# 2. API + 静的配信サーバーを起動（テスト用の簡易フォールバック翻訳を有効化）
LOCAL_FALLBACK_TRANSLATE=true npm run dev:api

# 3. ユニットテスト実行
npm run test:api
```
ブラウザで `http://localhost:8080` を開くと動作を確認できます。

---

## 5. iPad / iPhone での利用手順

1. **Safari** でデプロイ先の HTTPS URL を開きます（企業 Workspace アカウントでログイン）。
2. 下部（または上部）の **共有ボタン（□↑）** → **「ホーム画面に追加」** をタップします。
3. ホーム画面の「MultiLang」アイコンから全画面アプリとして起動できます。
4. **入力方法の切り替え**:
   - 画面下部の仮想キーボードが表示されている間は、iOS 標準キーボードが被らないよう制御されます（Singlish / ハングル / ピンイン / ネパール語 / タミル語等がそのまま使えます）。
   - **iOS 標準キーボードや音声入力**を使いたいときは、入力欄下の **「📱 OS入力へ切替」**（または右上の `⌨️` ボタン）をタップして切り替えます。
5. 翻訳後は右ペインの **「📋 コピー」** ボタンでワンタップコピーできます（iOS Safari でもフォールバック処理により確実にコピーされます）。
