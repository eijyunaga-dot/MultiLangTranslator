# MultiLang Translator (v4.0.0) Windows スタンドアロン & iOS / iPadOS ネイティブ環境 設計・構築仕様書

本仕様書は、Windows PC から MacBook（Apple Silicon / macOS 27.2.1）へ移行した **MultiLang Translator** について、今回実装を保留した **Windows スタンドアロンアプリ** と **iOS / iPadOS ネイティブアプリ** の環境構築およびコード改修仕様を定義します。

> **関連ドキュメント**
> - GitHub Pages + GAS PWA 環境の公開手順: [GITHUB_PAGES_DEPLOY.md](./GITHUB_PAGES_DEPLOY.md)
> - 企業版 Google (Firebase Hosting / Cloud Run + IAP) PWA 手順: [PWA_DEPLOY.md](./PWA_DEPLOY.md)
> - macOS デスクトップ移行手順書: [MACOS_MIGRATION_GUIDE.md](./MACOS_MIGRATION_GUIDE.md)

---

## 1. 全ターゲット環境アーキテクチャ対比

| 項目 | Windows スタンドアロン (`.exe`) | macOS ローカル開発版 | iOS / iPadOS ネイティブアプリ | Web / PWA（GitHub Pages + GAS） |
| :--- | :--- | :--- | :--- | :--- |
| **実行基盤** | Tauri v2 Desktop (`x86_64-pc-windows-msvc`) | Tauri v2 Desktop (`aarch64-apple-darwin`) | Tauri v2 Mobile (`aarch64-apple-ios`) | 静的サイト + Service Worker |
| **ビルド実行環境** | **GitHub Actions (`windows-latest`)**<br>※Mac 上での PyInstaller クロスビルド不可のため | MacBook ローカル | MacBook ローカル (Xcode 27.2) | GitHub Actions (`ubuntu-latest`) |
| **翻訳通信経路** | Rust (`reqwest`) → Google 翻訳 GET | Rust (`reqwest`) → Google 翻訳 GET | Rust (`reqwest`) → Google 翻訳 GET（単体完結） | ブラウザ `fetch` → GAS `doPost` → `LanguageApp.translate` |
| **日本語音声合成 (TTS)** | Underdog Woof 内蔵 (`woof-tts.exe`) | Underdog Woof 内蔵 (`woof-tts`) | **端末標準音声 (`speechSynthesis`)** | 端末標準音声 (`speechSynthesis`) ※Cloud Run時は Cloud TTS 可 |
| **設定永続化** | `tauri-plugin-store` (`settings.json`) | `tauri-plugin-store` (`settings.json`) | `tauri-plugin-store` (`settings.json`) | `window.localStorage` |

---

## 2. MacBook 開発基盤の前提ツール（実施時に導入）

現時点の MacBook 環境調査結果と、ネイティブ環境構築時に追加導入が必要なツール一覧です。

| ツール | 現状（調査時） | 実施時の導入コマンド / 要件 | 用途 |
| :--- | :--- | :--- | :--- |
| **Xcode / CLT** | 導入済み (`Xcode 27.2`, iOS 27.2 SDK) | 初回は Xcode を起動しライセンス同意・iOS Simulator ランタイムを導入 | iOS / iPadOS ビルド |
| **Node.js / npm** | 導入済み (`v24.23.0` / `11.21.3`) | `npm ci` で復元済み | Vite / Tauri CLI |
| **CMake / uv** | 導入済み (`cmake 4.5.1`, `uv`) | — | `pyopenjtalk-plus` ビルド / Python 管理 |
| **Rust / Cargo** | **未導入** | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` | Tauri v2 バックエンド |
| **Rust iOS ターゲット** | **未導入** | `rustup target add aarch64-apple-ios aarch64-apple-ios-sim` | iOS 実機・シミュレータ |
| **CocoaPods** | **未導入** | `brew install cocoapods` | Tauri iOS 依存解決 |
| **Python 3.12〜3.13** | システム `3.9.6` のみ | `uv python install 3.13 && uv venv .venv --python 3.13` | macOS ローカル TTS ビルド |

---

## 3. Windows スタンドアロンアプリ環境仕様

### 3.1 MacBook 上で Windows `.exe` を直接作らない理由
- Tauri 本体のクロスコンパイル（`cargo-xwin` / `nsis`）だけでは、同梱の Python TTS ワーカー `woof-tts.exe` を生成できません。
- **PyInstaller は実行 OS 向けバイナリしか生成できない**ため、Windows 用 `woof-tts.exe`（`numpy` + `pyopenjtalk-plus` + OpenJTalk 辞書 + `woof_ja_int8.npz` を内蔵）を Mac 上でビルドすることはできません。
- したがって、**普段の開発・動作確認は Mac ローカルの Tauri デスクトップ版で行い、Windows 単体 `.exe` の生成は GitHub Actions (`windows-latest`) に委譲する**構成を採ります。

### 3.2 GitHub Actions ワークフロー設計（`.github/workflows/build-windows.yml` 新規作成）
- **トリガー**: `workflow_dispatch`（手動実行）および `v*` タグ push
- **ランナー**: `runs-on: windows-latest`
- **ビルド手順**:
  1. `actions/checkout@v4`
  2. `actions/setup-node@v4`（Node 22 + `cache: npm`）→ `npm ci`
  3. `dtolnay/rust-toolchain@stable` + `Swatinem/rust-cache@v2`（`workspaces: src-tauri`）
  4. `actions/setup-python@v5`（Python `"3.13"`）→ `pip install numpy pyopenjtalk-plus huggingface_hub pyinstaller`
  5. Hugging Face モデル取得:
     ```powershell
     python -c "from huggingface_hub import snapshot_download; snapshot_download('ConwayResearch/Underdog-Woof-Japanese', local_dir='tts-worker/underdog-woof-ja')"
     ```
  6. Windows 版 `woof-tts.exe` ビルド（`--add-data` の区切り文字は `;`）:
     ```powershell
     New-Item -ItemType Directory -Force -Path src-tauri/resources | Out-Null
     pyinstaller `
       --onefile `
       --name woof-tts `
       --distpath src-tauri/resources `
       --workpath tts-worker/build `
       --specpath tts-worker `
       --paths tts-worker/underdog-woof-ja `
       --add-data "tts-worker/underdog-woof-ja/underdog_woof_ja;underdog-woof-ja/underdog_woof_ja" `
       --add-data "tts-worker/underdog-woof-ja/woof_ja_int8.npz;underdog-woof-ja" `
       --add-data "tts-worker/underdog-woof-ja/LICENSE;underdog-woof-ja" `
       --add-data "tts-worker/underdog-woof-ja/NOTICE;underdog-woof-ja" `
       --collect-all pyopenjtalk `
       tts-worker/worker.py
     ```
  7. 単体スモークテスト（UTF-8 標準入力で `{"text":"こんにちは","voice":"misa","seed":42}` を渡し `"ok": true` を確認）
  8. `npm run lint` / `npx tsc -b --noEmit` / `cargo test --manifest-path src-tauri/Cargo.toml`
  9. `npm run tauri:build`（`tauri build --no-bundle`）
  10. `src-tauri/target/release/app.exe` を `dist-standalone/MultiLang_Translator_v4.0.0_standalone.exe` に複製し、`actions/upload-artifact@v4` でアップロード

### 3.3 既存コードの OS 分岐仕様（Windows / macOS デスクトップ両対応）
[MACOS_MIGRATION_GUIDE.md](./MACOS_MIGRATION_GUIDE.md) の §5 に従い、`src-tauri/src/tts.rs` を Windows / macOS 両対応にします。

1. **内蔵バイナリの分岐（`src-tauri/src/tts.rs`）**:
   ```rust
   #[cfg(all(desktop, target_os = "windows"))]
   static EMBEDDED_WOOF_TTS: &[u8] = include_bytes!("../resources/woof-tts.exe");

   #[cfg(all(desktop, not(target_os = "windows")))]
   static EMBEDDED_WOOF_TTS: &[u8] = include_bytes!("../resources/woof-tts");
   ```
2. **展開ファイル名と実行権限付与（`ensure_worker_binary`）**:
   - Windows: `woof-tts-{version}.exe` / `.exe.tmp`
   - macOS / Unix: `woof-tts-{version}` / `.tmp`
   - `#[cfg(unix)]` ブロックで `PermissionsExt::from_mode(0o755)` を展開時・再利用時の双方で確実に設定。
3. **macOS バンドルビルド時の注意**:
   - `src-tauri/tauri.conf.json` は現在 `"bundle": { "active": false, "targets": "nsis" }` のため、Windows 単体 `.exe` (`tauri build --no-bundle`) には影響しません。macOS `.app` / `.dmg` を出力する際は `npx tauri build --bundles app,dmg` または `tauri.conf.json` の設定調整で対応します。

---

## 4. iOS / iPadOS ネイティブアプリ環境仕様（Tauri v2 Mobile）

### 4.1 設計方針
- iOS / iPadOS はセキュリティ制約（App Sandbox）により外部バイナリ（`woof-tts`）の展開・子プロセス実行が禁止されています。
- そのため iOS / iPadOS ネイティブアプリでは以下のハイブリッド構成をとります：
  - **翻訳エンジン**: Rust (`reqwest`) の `call_google_translate` を直接呼び出し（GAS や Cloud Run 等のバックエンドサーバー不要で単体完結）。
  - **設定保存**: `tauri-plugin-store` でネイティブ永続化。
  - **日本語音声読み上げ**: iOS / iPadOS 内蔵の Web Speech API (`window.speechSynthesis`) を使用。

### 4.2 必須コード改修仕様

#### (1) `src-tauri/src/tts.rs` のモバイル分離
- 175MB 超の Python バイナリ埋め込み (`include_bytes!`) と `std::process::Command` を `#[cfg(desktop)]` 配下に隔離します。
- `#[cfg(mobile)]`（`target_os = "ios"` / `"android"`）では `TtsManager` を空のスタブ実装とし、`synthesize()` 呼び出し時はエラーメッセージ（フロント側が自動で端末音声へフォールバックするため通常呼ばれない）を返す設計にします。

#### (2) `src-tauri/src/lib.rs` のデスクトップ限定ガードと機能判別コマンド
- `setup` 内のウィンドウサイズ・モニター座標調整（`current_monitor()`, `work_area()`, `outer_size()`, `inner_size()`, `set_size()`, `set_position()`, `compute_window_rect`）はモバイルに存在しない/不要なため、`#[cfg(desktop)]` で囲みます。
- 終了時の `app_handle.state::<tts::TtsManager>().shutdown()` も `#[cfg(desktop)]` ガードを付けます。
- フロントエンドへローカル TTS 可否を伝える軽量コマンドを追加します：
  ```rust
  #[tauri::command]
  fn supports_local_tts() -> bool {
      cfg!(desktop)
  }
  ```

#### (3) `src-tauri/Cargo.toml` の TLS 設定確認
- 現在の `reqwest = { version = "0.12", features = ["json"] }` はデフォルトでプラットフォームの `native-tls` を使用しますが、iOS (`aarch64-apple-ios`) ビルドで OpenSSL 等のリンクエラーが出た場合は `default-features = false, features = ["json", "rustls-tls"]` への切り替えを検討します。

#### (4) フロントエンド 3 ランタイム分岐（`src/utils/runtime.ts`, `src/App.tsx`）
- 現在の `isTauri` 二値判定を、以下の 3 状態に整理します：
  1. **Tauri Desktop**（`isTauri && localTtsSupported`）: 翻訳＝Rust、TTS＝Underdog Woof（Misa / Mikasa）
  2. **Tauri Mobile (iOS / iPadOS)**（`isTauri && !localTtsSupported`）: 翻訳＝Rust、TTS＝端末標準音声（`speakWithBrowserTts`）、設定モーダルは Google 翻訳 URL 設定のみ表示
  3. **Web / PWA**（`!isTauri`）: 翻訳＝GAS / Cloud Run API、TTS＝端末標準音声または Cloud TTS
- 初回起動時に `invoke<boolean>("supports_local_tts")` を呼び出し、`localTtsSupported` 状態（初期値 `false` または desktop 判定）を確定させます。

#### (5) `vite.config.ts` の実機ライブリロード対応
- `npx tauri ios dev` で実機 iPhone / iPad から Mac の Vite Dev Server へ接続できるよう、`TAURI_DEV_HOST` を反映します：
  ```ts
  const host = process.env.TAURI_DEV_HOST;
  // server: { port: 5173, strictPort: true, host: host || false, hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined }
  ```

### 4.3 Xcode プロジェクト初期化とビルド手順（実施時）
1. **iOS 初期化**:
   ```bash
   npx tauri ios init
   ```
   - `src-tauri/gen/apple/` 配下に Xcode プロジェクトと `Podfile` が生成されます（`.gitignore` 対象にするか、署名設定のみ管理するかは運用方針に応じて決定）。
2. **iPad / iPhone 両対応と Safe Area 確認**:
   - Xcode ターゲット設定で `Targeted Device Families` が `iPhone, iPad` (`1, 2`) になっていること、向き設定（Portrait / Landscape）が意図通りであることを確認。
   - 画面下部の仮想キーボードと iOS ホームバー（`env(safe-area-inset-bottom)` は `App.css` で既対応）の干渉を確認。
   - `src/App.tsx` の `isTouchDevice()` 判定が Tauri WKWebView 上の iPad / iPhone でも `true` となり、「📱 OS入力へ切替」および `inputMode="none"` が正しく機能することを確認。
3. **署名（Code Signing）方針**:
   - **検証・個人利用**: Xcode の `Signing & Capabilities` で個人の無料 Apple ID Team を設定し、USB 接続した実機 iPhone / iPad へ転送（7日間有効）。シミュレータ利用のみなら署名設定は最小限で動作。
   - **社内・TestFlight 配布**: Apple Developer Program（年額 \$99）の Team ID を設定し、`npx tauri ios build` で `.ipa` をアーカイブして TestFlight または Ad-Hoc / Enterprise 配布。

---

## 5. 共通の注意点・ライセンス事項
1. **Underdog Woof Japanese ライセンス**:
   - `ConwayResearch/Underdog-Woof-Japanese` は *Underdog Non-Commercial License 1.0* です。個人・研究・非営利利用に限り無料であり、商用配布を行う場合は別途ライセンス取得、または該当プラットフォームでの TTS 無効化・別エンジン切替が必要です。
2. **`package-lock.json` のマルチ OS 運用**:
   - Windows 環境のみで生成された `package-lock.json` は Apple Silicon 用 optionalDependencies が欠落する場合があるため、Mac 側で再生成した後は GitHub Actions (`windows-latest` / `ubuntu-latest`) 双方で `npm ci` が通ることを必ず確認してください。
3. **検証チェックリスト（ネイティブ環境着手時）**:
   - `cargo test --manifest-path src-tauri/Cargo.toml` が通ること
   - Mac で `npm run tauri:dev` が起動し、翻訳＋日本語読み上げ（Misa / Mikasa）が動作すること
   - GitHub Actions (`windows-latest`) で `MultiLang_Translator_v4.0.0_standalone.exe` が生成・起動できること
   - `npx tauri ios dev` で iOS / iPadOS シミュレータが起動し、翻訳・仮想キーボード・OS入力切替・端末音声読み上げが動作すること
