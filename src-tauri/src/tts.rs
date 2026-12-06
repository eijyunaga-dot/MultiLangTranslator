use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static EMBEDDED_WOOF_TTS: &[u8] = include_bytes!("../resources/woof-tts.exe");

#[derive(Serialize)]
struct WorkerRequest<'a> {
    text: &'a str,
    voice: &'a str,
    seed: u32,
}

#[derive(Deserialize)]
struct WorkerResponse {
    ok: bool,
    wav_base64: Option<String>,
    error: Option<String>,
}

struct TtsProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl TtsProcess {
    fn spawn(exe_path: &PathBuf) -> Result<Self, String> {
        let mut cmd = Command::new(exe_path);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("音声合成ワーカーの起動に失敗しました: {}", e))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "音声合成ワーカーの標準入力を取得できませんでした。".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "音声合成ワーカーの標準出力を取得できませんでした。".to_string())?;

        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
        })
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn request(&mut self, text: &str, voice: &str) -> Result<String, String> {
        let payload = serde_json::to_string(&WorkerRequest {
            text,
            voice,
            seed: 42,
        })
        .map_err(|e| format!("TTSリクエストの生成に失敗しました: {}", e))?;

        self.stdin
            .write_all(payload.as_bytes())
            .and_then(|_| self.stdin.write_all(b"\n"))
            .and_then(|_| self.stdin.flush())
            .map_err(|e| format!("音声合成ワーカーへの送信に失敗しました: {}", e))?;

        let mut line = String::new();
        let bytes_read = self
            .stdout
            .read_line(&mut line)
            .map_err(|e| format!("音声合成ワーカーからの応答読み取りに失敗しました: {}", e))?;

        if bytes_read == 0 {
            return Err("音声合成ワーカーが予期せず終了しました。".to_string());
        }

        let resp: WorkerResponse = serde_json::from_str(line.trim())
            .map_err(|e| format!("音声合成ワーカーの応答解析に失敗しました: {}", e))?;

        if resp.ok {
            resp.wav_base64
                .ok_or_else(|| "音声データが返されませんでした。".to_string())
        } else {
            Err(resp
                .error
                .unwrap_or_else(|| "音声合成で不明なエラーが発生しました。".to_string()))
        }
    }

    fn kill(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct TtsManager {
    process: Mutex<Option<TtsProcess>>,
}

impl Default for TtsManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TtsManager {
    pub fn new() -> Self {
        Self {
            process: Mutex::new(None),
        }
    }

    /// 内蔵された woof-tts.exe をアプリデータフォルダへ展開する
    fn ensure_worker_binary(app: &AppHandle) -> Result<PathBuf, String> {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("アプリデータディレクトリの取得に失敗しました: {}", e))?;
        let tts_dir = data_dir.join("tts");
        fs::create_dir_all(&tts_dir)
            .map_err(|e| format!("TTSディレクトリの作成に失敗しました: {}", e))?;

        let exe_path = tts_dir.join(format!("woof-tts-{}.exe", env!("CARGO_PKG_VERSION")));
        let expected_len = EMBEDDED_WOOF_TTS.len() as u64;

        let needs_write = match fs::metadata(&exe_path) {
            Ok(meta) => meta.len() != expected_len,
            Err(_) => true,
        };

        if needs_write {
            let tmp_path = tts_dir.join(format!("woof-tts-{}.exe.tmp", env!("CARGO_PKG_VERSION")));
            fs::write(&tmp_path, EMBEDDED_WOOF_TTS)
                .map_err(|e| format!("音声合成バイナリの一時展開に失敗しました: {}", e))?;
            if exe_path.exists() {
                let _ = fs::remove_file(&exe_path);
            }
            if let Err(e) = fs::rename(&tmp_path, &exe_path) {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("音声合成バイナリの配置に失敗しました: {}", e));
            }
        }

        Ok(exe_path)
    }

    /// 日本語テキストを音声合成し、Base64エンコード済みWAVデータを返す
    pub fn synthesize(
        &self,
        app: &AppHandle,
        text: &str,
        voice: &str,
    ) -> Result<String, String> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err("読み上げるテキストが空です。".to_string());
        }

        let exe_path = Self::ensure_worker_binary(app)?;
        let mut guard = self
            .process
            .lock()
            .map_err(|_| "音声合成マネージャのロック取得に失敗しました。".to_string())?;

        // 既存プロセスが死んでいたら破棄
        if let Some(proc) = guard.as_mut() {
            if !proc.is_alive() {
                proc.kill();
                *guard = None;
            }
        }

        if guard.is_none() {
            *guard = Some(TtsProcess::spawn(&exe_path)?);
        }

        if let Some(proc) = guard.as_mut() {
            match proc.request(trimmed, voice) {
                Ok(wav) => return Ok(wav),
                Err(_) => {
                    // 1回だけ再起動リトライ
                    proc.kill();
                    *guard = None;
                }
            }
        }

        let mut fresh_proc = TtsProcess::spawn(&exe_path)?;
        let result = fresh_proc.request(trimmed, voice);
        match result {
            Ok(wav) => {
                *guard = Some(fresh_proc);
                Ok(wav)
            }
            Err(err) => {
                fresh_proc.kill();
                Err(err)
            }
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.process.lock() {
            if let Some(mut proc) = guard.take() {
                proc.kill();
            }
        }
    }
}

impl Drop for TtsManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}
