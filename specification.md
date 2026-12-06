# MultiLang Translator (多言語翻訳ツール) アプリケーション仕様書

本ドキュメントは、多言語入力支援（仮想キーボード・簡易 IME）、カスタマイズ可能な Google 翻訳連携、およびローカル日本語音声合成（**Underdog Woof Japanese**）を搭載した Windows 向けデスクトップアプリケーション **MultiLang Translator** の仕様書です。

---

## 1. アプリケーション概要

- **アプリケーション名**: MultiLang Translator (多言語翻訳ツール)
- **バージョン**: v4.0.0
- **開発フレームワーク**: Tauri v2 + React (TypeScript) + Vite + PyInstaller TTS Sidecar
- **ターゲットプラットフォーム**: Windows デスクトップ（13世代 Intel ノート等の CPU 環境で動作）
- **主なコンセプト**:
  - 多言語仮想キーボードと簡易 IME を搭載し、日本語や英語以外の特殊な文字体系も画面上・物理キーボードの両方からスムーズに入力可能にする。
  - API キー不要で利用できる Google 翻訳エンジンを Rust バックエンド経由で呼び出し、将来的な API アドレス変更にも設定画面から追従できるようにする。
  - 翻訳結果の日本語を、GPU 不要・約 40.5 MB の軽量日本語音声 AI **Underdog Woof Japanese** によってオフラインで高速読み上げする。

---

## 2. 技術スタック

### フロントエンド (React / TypeScript)
- **フレームワーク**: React 19 / TypeScript
- **ビルドツール**: Vite 7
- **仮想キーボード**: `react-simple-keyboard` / `simple-keyboard`
- **国旗表示**: `country-flag-emoji-polyfill`（`public/fonts/TwemojiCountryFlags.woff2` をローカルバンドルし外部 CDN 非依存）

### バックエンド / デスクトップ基盤 (Rust)
- **フレームワーク**: Tauri v2
- **主要プラグイン**:
  - `tauri-plugin-store`: JSON ファイルを利用した設定データ永続化（`settings.json`）
  - `tauri-plugin-log`: デバッグ時のログ出力
- **通信**: `reqwest`（共有 HTTP クライアント、ブラウザ相当 User-Agent、タイムアウト 15 秒、GET 送信＋長文自動分割）

### ローカル日本語音声合成ワーカー (Python / PyInstaller)
- **TTS モデル**: `ConwayResearch/Underdog-Woof-Japanese`（`woof_ja_int8.npz`, 約 40.5 MB, 24 kHz モノラル出力, 話者: `Misa` / `Mikasa`）
- **推論ランタイム**: NumPy + `pyopenjtalk-plus`（PyTorch / GPU 不要）
- **パッケージング**: `tts-worker/worker.py` を PyInstaller `--onefile` で `src-tauri/resources/woof-tts.exe` 化し、Rust バイナリへ `include_bytes!` で内蔵。初回音声合成時に `%LOCALAPPDATA%/com.multilang.translator/tts/` へ自動展開して常駐プロセスとして JSON Lines 通信を行う。

---

## 3. ディレクトリ構造と主要ファイル

```text
d:\ai\src-tauri\
├── public\
│   └── fonts\
│       └── TwemojiCountryFlags.woff2  # ローカル国旗絵文字フォント
├── src\                               # フロントエンド (React / TypeScript)
│   ├── components\
│   │   └── VirtualKeyboard.tsx        # 多言語仮想キーボード・IME 実装
│   ├── services\
│   │   ├── storeService.ts            # アプリ設定・API URL バリデーション & ストア連携
│   │   ├── translationService.ts      # Google 翻訳呼び出しサービス
│   │   └── ttsService.ts              # 日本語音声合成呼び出しサービス
│   ├── utils\
│   │   ├── hangulComposer.ts          # 韓国語 (ハングル) 入力合成ロジック
│   │   ├── pinyinDict.ts              # 中国語ピンイン変換用マッピング辞書
│   │   ├── sinhalaComposer.ts         # シンハラ語結合文字合成・Singlish 変換エンジン
│   │   └── myanmarComposer.ts         # ミャンマー語入力順序正規化・Virama 削除ヘルパー
│   ├── App.tsx                        # メイン UI、翻訳・TTS再生状態管理
│   ├── App.css                        # UI スタイリング
│   ├── index.css                      # カラートークン・システムフォント定義
│   └── main.tsx                       # エントリーポイント
├── tts-worker\
│   └── worker.py                      # Underdog Woof Japanese 常駐ワーカー
├── src-tauri\                         # バックエンド (Rust / Tauri v2)
│   ├── capabilities\
│   │   └── default.json               # 最小権限設定 (core:default, store:default)
│   ├── resources\
│   │   └── woof-tts.exe               # PyInstaller 生成の単体TTSワーカー (ビルド時生成)
│   ├── src\
│   │   ├── lib.rs                     # Rust コマンド・Google 翻訳 GET/分割・テスト
│   │   ├── tts.rs                     # 内蔵TTSバイナリ展開・常駐プロセス管理
│   │   └── main.rs                    # バックエンドエントリーポイント
│   ├── Cargo.toml
│   └── tauri.conf.json                # Tauri 設定・CSP 設定 (`media-src blob: data:`)
├── dist-standalone\
│   └── MultiLang_Translator_v4.0.0_standalone.exe
├── specification.md                   # 本仕様書
└── README.md                          # 開発・ビルド手順
```

---

## 4. 機能仕様

### 4.1 多言語仮想キーボード & IME 入力支援
（v2.9.0 からの拡張：全 13 レイアウト、連続入力保護、物理キー安全フック、ローマ字/ピンイン/ハングル合成、ベトナム語結合声調記号対応、シンハラ語結合文字・Singlish 入力対応、ミャンマー語 Myanmar3 配列・入力正規化対応）
- **シンハラ語対応 (`si` / `si-singlish`)**:
  - `sinhalaComposer.ts` により Rakaransaya（`්‍ර` = `\u0DCA\u200D\u0DBB`）、Yansaya（`්‍ය` = `\u0DCA\u200D\u0DBA`）、接触合字用 `්+ZWJ` キー、複合母音記号（`ෙ`+`ා`→`ො` 等）の自動合成、Backspace 時の孤立 ZWJ 自動除去に対応。
  - ローマ字入力タブ `Singlish (සිංහල)` を備え、`kohomada` → `කොහොමද`、`shri lankaa` → `ශ්‍රී ලංකා` 等のリアルタイム変換に対応。
- **ミャンマー語対応 (`my`)**:
  - Myanmar3 標準 Unicode 配列を採用し、`myanmarComposer.ts` により視覚順（`ေ` / `ြ` 先打ち）と論理順（子音 → Medial → `ေ`）を自動正規化、Backspace 時の孤立 Virama（`\u1039`）自動除去に対応。

### 4.2 翻訳エンジン & 429 対策・API URL カスタマイズ
- **HTTP 429 回避策**:
  - 共有 `reqwest::Client` にブラウザ相当の `User-Agent` を付与し、GET リクエスト（`client=gtx`）で送信する。
  - 1,200 文字を超える長文は文・改行境界で自動分割し、200ms 間隔で順次翻訳して結合する。
- **API エンドポイント設定モーダル（⚙️）**:
  - ユーザーが任意の互換エンドポイント URL を入力・保存でき、「デフォルトに戻す」ボタンで初期 URL に復元可能。

### 4.3 日本語音声読み上げ機能 (Underdog Woof Japanese)
- **表示条件**: 翻訳先言語が日本語（`ja`）かつ翻訳結果テキストが存在する場合、出力コントロールに話者選択（`Misa` / `Mikasa`）と「🔊 読み上げ / ⏹️ 停止」ボタンを表示する。
- **動作フロー**:
  1. フロントエンドから `synthesizeJapaneseSpeech(outputText, ttsVoice)` を呼び出す。
  2. Rust の `TtsManager` が初回時に内蔵 `woof-tts.exe` を展開してバックグラウンドプロセス（`CREATE_NO_WINDOW`）を起動し、標準入力に JSON を渡して Base64 WAV を受け取る（2回目以降は常駐プロセスを再利用）。
  3. フロントエンドは WAV を Blob URL 化し `HTMLAudioElement` で再生、停止/終了/再翻訳時に解放する。
- **ライセンス遵守**:
  - Underdog Woof Japanese は *Underdog Non-Commercial License 1.0* で提供されているため、アプリ内に **「Voice by Underdog Woof (Conway Research) — Non-Commercial License 1.0」** を明記する（商用利用時は別途ライセンス取得が必要）。

---

## 5. セキュリティ設計

- **最小権限の原則**: `capabilities/default.json` には `core:default` と `store:default` のみを許可。
- **Content Security Policy (CSP)**: `tauri.conf.json` にて外部スクリプト・外部フォント読み込みを禁止し、ローカル Blob 音声再生のため `media-src 'self' blob: data:` を許可。

---

## 6. 変更履歴

| バージョン | 対応日 | 内容 |
| :--- | :--- | :--- |
| v4.0.0 | 2026-12-05 | 配布形態を単体スタンドアロン `.exe` のみに統一。1366x768 等でのタスクバー隠れを修正（起動時 `work_area()` 自動クランプ＆中央配置＋低身長 CSS 最適化）。ミャンマー語（Myanmar3 配列・視覚順正規化）対応、仮想キーボードのタブ1行化・Shift ハイライト・`{` 記号入力・未確定文字翻訳＆消失防止・TTS バイナリ原子展開を改善。 |
| v3.0.0 | 2026-11-22 | Underdog Woof Japanese（Misa/Mikasa）による日本語音声読み上げ機能を追加（単体 `.exe` 内蔵常駐ワーカー構成）。Google 翻訳の HTTP 429 エラーを GET + User-Agent + 長文自動分割で修正。単体スタンドアロン `.exe` と NSIS インストーラーをビルド。 |
| v2.9.0 | 2026-11-22 | DeepL 削除、Google 翻訳 API URL カスタマイズ機能追加、仮想キーボード・IME バグ・Lint 修正。 |
