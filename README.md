# MultiLang Translator (v4.0.0)

多言語仮想キーボード・簡易 IME、Google 翻訳連携、そして軽量ローカル音声 AI **Underdog Woof Japanese** による日本語音声読み上げ機能を備えた Windows 向けデスクトップ翻訳アプリケーション（Tauri v2 + React + TypeScript）です。

## 主な機能

- **多言語仮想キーボード & 簡易 IME**:
  - 英語、ネパール語、ヒンディー語、ベトナム語（声調記号対応）、インドネシア語、韓国語（ハングル合成）、中国語（ピンイン入力）、フィリピン語、タミル語、シンハラ語（結合キー `්‍ර` / `්‍ය` / `ZWJ`・複合母音合成対応）、シンハラ語 Singlish ローマ字入力、ミャンマー語（Myanmar3 標準 Unicode 配列・視覚順/論理順自動正規化）、日本語ローマ字入力の 13 レイアウトを搭載。
  - 物理キーボードとオンスクリーンキーボードの両方に対応。
- **Google 翻訳連携（429対策・API URL設定対応）**:
  - Rust バックエンド（`reqwest`）経由でブラウザ相当 User-Agent 付き GET リクエストを実行。1,200 文字超の長文は自然な区切りで自動分割して翻訳します。
  - 翻訳元言語の自動検出（`Auto`）および言語指定、検出言語の表示に対応。
  - 設定モーダル（⚙️）から API エンドポイント URL を変更・保存可能。
- **日本語音声読み上げ（Underdog Woof Japanese）**:
  - 翻訳先が日本語（`ja`）のとき、翻訳結果をローカル CPU 上で高速に音声合成して再生可能（話者：`Misa` / `Mikasa`）。
  - 単体実行ファイル内へ TTS ワーカー（`woof-tts.exe`）を内蔵しているため、Python 未導入の Windows PC でも単体 `.exe` だけで完結動作します。
  - **ライセンス表記**: Voice by Underdog Woof (Conway Research) — *Underdog Non-Commercial License 1.0*（個人・研究・非営利利用のみ無料、商用利用は別途有償ライセンスが必要）。

## 開発・ビルド手順

### デスクトップ版 (Windows / Tauri)
```bash
# 1. フロントエンド依存インストール（必要時）
npm install

# 2. TTS ワーカー用 Python 環境構築・モデル取得・PyInstaller ビルド
.venv\Scripts\pip.exe install numpy pyopenjtalk-plus huggingface_hub pyinstaller
.venv\Scripts\python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('ConwayResearch/Underdog-Woof-Japanese', local_dir='tts-worker/underdog-woof-ja')"
# tts-worker/worker.py を PyInstaller --onefile で src-tauri/resources/woof-tts.exe へ出力

# 3. 検証
npm run lint
npx tsc -b --noEmit
cargo test --manifest-path src-tauri/Cargo.toml

# 4. リリースビルド（スタンドアロン単体 .exe のみ生成）
npm run tauri:build
```

### GitHub Pages + GAS 向け PWA 版（無料・サーバー不要）
GitHub Pages（HTTPS）と Google Apps Script (GAS) 翻訳プロキシを使った PWA 環境に対応しています。詳細は [GITHUB_PAGES_DEPLOY.md](./GITHUB_PAGES_DEPLOY.md) を参照してください。

```bash
# GitHub Pages 向けビルド
npm run build:gh-pages

# GAS 翻訳プロキシ単体テスト
npm run test:gas
```

### Windows スタンドアロン / iOS・iPadOS ネイティブ環境（保留中・仕様書）
macOS 移行環境における Windows 単体 `.exe`（GitHub Actions）および iOS / iPadOS ネイティブ（Tauri v2 Mobile）の設計・構築仕様は [WINDOWS_IOS_SPEC.md](./WINDOWS_IOS_SPEC.md) にまとめています。

### 企業版 Google (Firebase Hosting / Cloud Run) 向け PWA 版
iPad / iPhone 対応 PWA ビルドおよび Cloud Run API サーバーも同梱しています。詳細は [PWA_DEPLOY.md](./PWA_DEPLOY.md) を参照してください。

```bash
# PWA ビルド
npm run build:pwa

# Cloud Run バックエンド API ユニットテスト
npm run test:api

# ローカル動作確認 (http://localhost:8080)
LOCAL_FALLBACK_TRANSLATE=true npm run dev:api
```

### ビルド成果物（Ver 4.0.0〜 スタンドアロン版のみ）
- **単体スタンドアロン版**: `dist-standalone/MultiLang_Translator_v4.0.0_standalone.exe`（`src-tauri/target/release/app.exe` の複製・1ファイル単体動作可能）
