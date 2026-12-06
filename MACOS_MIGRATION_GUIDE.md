# MultiLang Translator (v4.0.0) macOS 移行・環境構築指示書

本ドキュメントは、Windows で開発していた **MultiLang Translator (v4.0.0)**（Tauri v2 + React + TypeScript + Python/PyInstaller TTS ワーカー + PWA/Cloud Run API）を **MacBook（macOS）** へ移行するためのセットアップ指示書です。

> **MacBook 側の Gemini（AI エージェント）への指示**
> このアーカイブにはソースコード・設定ファイル・ロックファイル・ローカルアセットのみを含め、パッケージ実体・仮想環境・ビルド成果物・AI モデル・Windows 専用バイナリは除外しています。
> 本指示書の手順に従い、macOS 版の環境構築、依存パッケージ・AI モデルのダウンロード、macOS 向けコード修正（`src-tauri/src/tts.rs` 等）、TTS ワーカーの macOS ビルド、および動作確認を実施してください。

---

## 1. 移行元（Windows）の環境情報（参考）

| ツール / ランタイム | Windows 移行元バージョン | 備考 |
| :--- | :--- | :--- |
| Node.js | `v24.22.1` | `Dockerfile` では `node:22-slim`（Node.js 22 LTS 以上推奨） |
| npm | `11.19.1` | |
| Rust (`rustc` / `cargo`) | `1.93.0` | `src-tauri/Cargo.toml` の最小要件は `rust-version = "1.77.2"` |
| Python | `3.13.14` | `pyopenjtalk-plus` の wheel 対応状況により 3.11〜3.13 を推奨 |
| Tauri CLI | `@tauri-apps/cli ^2.11.4` | `package.json` 経由で導入 |

---

## 2. zip から除外したもの（Mac 側で再取得・再ビルドする一覧）

| 除外パス | 種別 | Mac 側での復元方法 |
| :--- | :--- | :--- |
| `node_modules/` | npm パッケージ一式 | `npm ci`（または `npm install`） |
| `.venv/` | Windows 用 Python 仮想環境 | `python3 -m venv .venv` + `pip install` |
| `src-tauri/target/` | Rust ビルドキャッシュ＆成果物 | `cargo test` / `npm run tauri:dev` 等で自動取得・ビルド |
| `src-tauri/gen/` | Tauri 自動生成スキーマ | Tauri ビルド時に自動生成 |
| `src-tauri/resources/woof-tts.exe` | Windows 用 TTS 単体バイナリ（約 175 MB） | Mac 上で PyInstaller により `src-tauri/resources/woof-tts` を再ビルド |
| `tts-worker/underdog-woof-ja/` | Hugging Face 音声モデル（約 40.5 MB） | `huggingface_hub` で `ConwayResearch/Underdog-Woof-Japanese` を再取得 |
| `tts-worker/build/`, `tts-worker/*.spec` | PyInstaller 中間生成物（Windows 絶対パス記載） | PyInstaller 実行時に再生成 |
| `dist/` | Vite フロントエンドビルド成果物 | `npm run build` / `npm run build:pwa` で再生成 |
| `dist-standalone/` | Windows 単体 `.exe` 配布物 | macOS 向けビルド成果物に置き換え |
| `.idea/` | IDE ローカル設定 | 不要 |

---

## 3. macOS 基盤ツール・システムパッケージの導入

MacBook に未導入のツールがある場合、以下をインストールしてください。

1. **Xcode Command Line Tools**（Tauri / Rust / Python C 拡張のコンパイルに必須）
   ```bash
   xcode-select --install
   ```
2. **Homebrew**（未導入の場合: https://brew.sh/）
3. **Node.js / Python / CMake**
   - `pyopenjtalk-plus` をソースからビルドする場合に `cmake` が必要になることがあります。
   ```bash
   brew install node python@3.13 cmake
   ```
   ※ すでに `nvm` / `fnm` / `mise` / `pyenv` / `uv` 等で管理している場合はそちらを使用してください（Node 22+、Python 3.11〜3.13 推奨）。
4. **Rust & Cargo (`rustup`)**
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   source "$HOME/.cargo/env"
   rustc --version
   cargo --version
   ```
5. **（任意）PWA / Cloud Run / Firebase デプロイ用ツール**
   - デスクトップアプリ開発のみなら不要です。`PWA_DEPLOY.md` に従ってデプロイする場合のみ導入してください。
   ```bash
   brew install --cask google-cloud-sdk
   npm install -g firebase-tools
   ```

---

## 4. プロジェクト依存関係の復元

解凍したプロジェクトディレクトリへ移動してから実行してください。

### 4.1 フロントエンド (npm パッケージ)

```bash
npm ci
```

> **macOS (Apple Silicon) での注意点**:
> 同梱の `package-lock.json` は Windows 環境で生成されているため、Rollup 等の一部ネイティブ optionalDependencies（例: `@rollup/rollup-darwin-arm64`）でエラーが出る場合があります。その場合はロックファイルを再生成してください：
> ```bash
> rm -rf node_modules package-lock.json
> npm install
> ```

**主な npm パッケージ一覧 (`package.json`)**:
- **dependencies**: `@tauri-apps/api`, `@tauri-apps/plugin-store`, `country-flag-emoji-polyfill`, `react`, `react-dom`, `react-simple-keyboard`, `simple-keyboard`
- **devDependencies**: `@eslint/js`, `@tauri-apps/cli`, `@types/node`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`, `typescript`, `typescript-eslint`, `vite`

---

### 4.2 Rust / Cargo 依存クレート

`src-tauri/Cargo.toml` と `src-tauri/Cargo.lock` が同梱されています。後述の macOS 向けコード修正と TTS バイナリ生成が完了したあと、`cargo test` または `npm run tauri:dev` を実行すると自動的に crates.io からダウンロード・コンパイルされます。

**主な Cargo クレート一覧 (`src-tauri/Cargo.toml`)**:
- `tauri` (v2), `tauri-build` (v2)
- `tauri-plugin-log` (v2), `tauri-plugin-store` (v2)
- `reqwest` (v0.12, `features = ["json"]`)
- `serde` (v1.0, `features = ["derive"]`), `serde_json` (v1.0), `log` (v0.4)

---

### 4.3 Python 仮想環境・パッケージ & 日本語 TTS モデルのダウンロード

```bash
# 1. Python 仮想環境の作成と有効化
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip

# 2. 必須パッケージのインストール
pip install numpy pyopenjtalk-plus huggingface_hub pyinstaller

# 3. Hugging Face から Underdog Woof Japanese モデルを取得（約 40.5 MB）
python -c "from huggingface_hub import snapshot_download; snapshot_download('ConwayResearch/Underdog-Woof-Japanese', local_dir='tts-worker/underdog-woof-ja')"
```

**Python パッケージ補足**:
- **必須 4 パッケージ**（Windows `.venv` で使用していたバージョン参考）:
  - `numpy` (2.5.5) — 推論ランタイム
  - `pyopenjtalk-plus` (0.4.1.post10) — 日本語音素解析（macOS で wheel がない Python バージョンの場合は `cmake` によるソースビルドまたは Python 3.12 等の利用を検討）
  - `huggingface_hub` (2.4.0) — モデル取得用
  - `pyinstaller` (6.22.3) — TTS ワーカーの単体バイナリ化用
- **任意パッケージ**:
  - `python-docx` (1.2.0) — `MultiLang_Translator_仕様書.docx` をスクリプト生成・編集したい場合のみインストール
- **macOS では不要（Windows 専用）**:
  - `pywin32-ctypes`, `pefile`（PyInstaller の Windows 向け依存）
- **モデルライセンス注意**:
  - `ConwayResearch/Underdog-Woof-Japanese` は *Underdog Non-Commercial License 1.0* です（個人・研究・非営利利用のみ無料、商用利用は別途有償ライセンスが必要）。

---

### 4.4 macOS 版 TTS ワーカーバイナリのビルド（PyInstaller）

`tts-worker/worker.py` を PyInstaller `--onefile` で macOS 用バイナリ `src-tauri/resources/woof-tts` としてビルドします。
（※ macOS / Unix では `--add-data` の区切り文字が Windows の `;` ではなく `:` です）

```bash
source .venv/bin/activate
mkdir -p src-tauri/resources

pyinstaller \
  --onefile \
  --name woof-tts \
  --distpath src-tauri/resources \
  --workpath tts-worker/build \
  --specpath tts-worker \
  --paths tts-worker/underdog-woof-ja \
  --add-data "tts-worker/underdog-woof-ja/underdog_woof_ja:underdog-woof-ja/underdog_woof_ja" \
  --add-data "tts-worker/underdog-woof-ja/woof_ja_int8.npz:underdog-woof-ja" \
  --add-data "tts-worker/underdog-woof-ja/LICENSE:underdog-woof-ja" \
  --add-data "tts-worker/underdog-woof-ja/NOTICE:underdog-woof-ja" \
  --collect-all pyopenjtalk \
  tts-worker/worker.py
```

**単体動作確認**（JSON で `"ok": true` と `wav_base64` が返れば成功）:
```bash
printf '{"text":"こんにちは","voice":"misa","seed":42}\n' | ./src-tauri/resources/woof-tts | head -c 200
```

> **注意**: Rust 側の `include_bytes!` はコンパイル時に `src-tauri/resources/woof-tts` の存在を要求するため、`cargo test` や `npm run tauri:dev` の**前**に上記ビルドを完了させておく必要があります。

---

## 5. macOS 対応のために必要なコード修正（Mac 側 Gemini 実施項目）

元プロジェクトは Windows 向けに作られているため、macOS でビルド・動作させるために以下の修正を行ってください。

### 5.1 `src-tauri/src/tts.rs`（必須）

1. **内蔵バイナリのパスを OS ごとに分岐**（15 行目付近）:
   現在 `include_bytes!("../resources/woof-tts.exe")` がハードコードされています。
   ```rust
   #[cfg(target_os = "windows")]
   static EMBEDDED_WOOF_TTS: &[u8] = include_bytes!("../resources/woof-tts.exe");

   #[cfg(not(target_os = "windows"))]
   static EMBEDDED_WOOF_TTS: &[u8] = include_bytes!("../resources/woof-tts");
   ```
2. **展開先ファイル名の拡張子を OS ごとに分岐**（141 行目・150 行目付近）:
   - Windows: `woof-tts-{version}.exe` / `.exe.tmp`
   - macOS / Unix: `woof-tts-{version}` / `.tmp`
3. **展開したバイナリへ実行権限 (`0o755`) を付与**（156 行目 `fs::rename` 直後）:
   macOS では `fs::write` したファイルに実行権限が付かないため、起動時に `Permission denied` になります。
   ```rust
   #[cfg(unix)]
   {
       use std::os::unix::fs::PermissionsExt;
       fs::set_permissions(&exe_path, fs::Permissions::from_mode(0o755))
           .map_err(|e| format!("音声合成バイナリの実行権限設定に失敗しました: {}", e))?;
   }
   ```
   ※ 既存ファイルが再利用されるケース（`needs_write == false`）でも念のため権限確認・付与するか、書き出し時に必ず付与してください。

### 5.2 `src-tauri/tauri.conf.json`（macOS バンドル作成時）

現在 `bundle` 設定が Windows 向けになっています：
```json
"bundle": {
  "active": false,
  "targets": "nsis",
  ...
}
```
- 開発実行 (`npm run tauri:dev`) のみならそのままでも動作します。
- macOS アプリ（`.app` / `.dmg`）として配布ビルドする場合は、`"active": true`、`"targets": "all"`（または `["app", "dmg"]`）に変更するか、`npx tauri build --bundles app,dmg` 等でビルドしてください。
- `src-tauri/icons/icon.icns` はすでに同梱済みです。

### 5.3 `.gitignore`（推奨）

macOS 版の生成バイナリを Git に誤コミットしないよう、以下を `.gitignore` に追記しておくと安全です：
```gitignore
src-tauri/resources/woof-tts
```

### 5.4 その他確認ポイント（参考）

- **`src-tauri/src/lib.rs`**:
  - 起動時のウィンドウサイズ調整 (`compute_window_rect`) は `work_area()` と `scale_factor()` を使用しているため MacBook の Retina ディスプレイでも動作想定ですが、メニューバー・Dock との重なりがないか初回起動時に確認してください。
  - `BROWSER_USER_AGENT` は Windows Chrome 相当ですが Google 翻訳 API 呼び出し自体はそのまま動作します（必要なら macOS 向けに調整可能）。
- **macOS Gatekeeper / マイク・音声再生**:
  - 音声再生はフロントエンドの `HTMLAudioElement` (Blob URL) 経由なので追加権限は不要です。
  - PyInstaller ビルド直後のバイナリが macOS の署名・検疫でブロックされる場合は、`codesign --force --sign - src-tauri/resources/woof-tts`（アドホック署名）を確認してください。

---

## 6. 検証・起動・ビルドコマンド一覧

すべてのセットアップと修正が完了したら、以下で動作確認してください。

```bash
# 1. フロントエンド Lint & 型チェック
npm run lint
npx tsc -b --noEmit

# 2. Rust バックエンド ユニットテスト
cargo test --manifest-path src-tauri/Cargo.toml

# 3. Cloud Run API ユニットテスト（外部依存ゼロ）
npm run test:api

# 4. デスクトップアプリ開発起動（Tauri）
npm run tauri:dev

# 5. リリースビルド
# 単体バイナリのみ
npm run tauri:build
# または macOS .app / .dmg バンドル生成（tauri.conf.json 調整後）
npx tauri build

# 6. PWA 版ローカル動作確認 (http://localhost:8080)
npm run build:pwa
LOCAL_FALLBACK_TRANSLATE=true npm run dev:api
```
