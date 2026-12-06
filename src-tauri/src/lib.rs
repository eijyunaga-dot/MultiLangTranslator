mod tts;

use serde::Serialize;
use std::time::Duration;
use tauri::{Manager, PhysicalPosition, PhysicalSize, Position, RunEvent, Size};

pub const DEFAULT_GOOGLE_TRANSLATE_URL: &str =
    "https://translate.googleapis.com/translate_a/single";

const BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_GET_CHUNK_CHARS: usize = 1200;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct TranslateResult {
    pub text: String,
    pub detected_lang: Option<String>,
}

/// APIエンドポイントURLを解決して検証する（未指定または空白時はデフォルトURL）
fn resolve_and_validate_url(api_url: Option<&str>) -> Result<reqwest::Url, String> {
    let raw = match api_url {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => DEFAULT_GOOGLE_TRANSLATE_URL,
    };

    let parsed = reqwest::Url::parse(raw)
        .map_err(|e| format!("API URL の形式が正しくありません: {}", e))?;

    match parsed.scheme() {
        "http" | "https" => {}
        scheme => {
            return Err(format!(
                "API URL は http または https で指定してください（現在: {}）",
                scheme
            ));
        }
    }

    if parsed.host_str().is_none_or(|h| h.is_empty()) {
        return Err("API URL にホスト名が含まれていません。".to_string());
    }

    Ok(parsed)
}

/// GETリクエストのURI長制限と429回避のため、長文を自然な区切りで分割する
fn split_text_for_translate(text: &str, max_chars: usize) -> Vec<String> {
    if text.chars().count() <= max_chars || max_chars == 0 {
        return vec![text.to_string()];
    }

    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut current_len = 0usize;

    // 行単位・句読点・空白など自然な境界を探してセグメント化
    let mut segment = String::new();
    let mut seg_len = 0usize;

    for ch in text.chars() {
        segment.push(ch);
        seg_len += 1;

        let is_boundary = matches!(ch, '\n' | '。' | '！' | '？' | '.' | '!' | '?');
        if is_boundary || seg_len >= max_chars {
            if current_len + seg_len > max_chars && !current.is_empty() {
                chunks.push(current);
                current = String::new();
                current_len = 0;
            }
            current.push_str(&segment);
            current_len += seg_len;
            segment.clear();
            seg_len = 0;
        }
    }

    if !segment.is_empty() {
        if current_len + seg_len > max_chars && !current.is_empty() {
            chunks.push(current);
            chunks.push(segment);
        } else {
            current.push_str(&segment);
            chunks.push(current);
        }
    } else if !current.is_empty() {
        chunks.push(current);
    }

    chunks
}

/// Google翻訳APIのJSON配列レスポンスをパースする
fn parse_google_response(body: &str) -> Result<TranslateResult, String> {
    // Google翻訳のレスポンスはネストされたJSON配列形式:
    // [[[翻訳文, 原文, ...], ...], null, "検出言語", ...]
    let parsed: serde_json::Value =
        serde_json::from_str(body).map_err(|e| format!("JSONパースエラー: {}", e))?;

    let root = parsed
        .as_array()
        .ok_or_else(|| "翻訳結果のパースに失敗しました。".to_string())?;

    let sentences = root
        .first()
        .and_then(|v| v.as_array())
        .ok_or_else(|| "翻訳結果のパースに失敗しました。".to_string())?;

    let translated: String = sentences
        .iter()
        .filter_map(|sentence| {
            sentence
                .as_array()
                .and_then(|s| s.first())
                .and_then(|t| t.as_str())
        })
        .collect::<Vec<&str>>()
        .join("");

    if translated.is_empty() {
        return Err("翻訳結果が空です。".to_string());
    }

    let detected_lang = root
        .get(2)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Ok(TranslateResult {
        text: translated,
        detected_lang,
    })
}

/// Google翻訳APIを呼び出して翻訳を行う Tauri コマンド
#[tauri::command]
async fn call_google_translate(
    client: tauri::State<'_, reqwest::Client>,
    text: String,
    source_lang: String,
    target_lang: String,
    api_url: Option<String>,
) -> Result<TranslateResult, String> {
    let url = resolve_and_validate_url(api_url.as_deref())?;
    let sl = if source_lang.trim().is_empty() {
        "auto".to_string()
    } else {
        source_lang
    };

    let chunks = split_text_for_translate(&text, MAX_GET_CHUNK_CHARS);
    let mut combined_text = String::new();
    let mut detected_lang: Option<String> = None;

    for (idx, chunk) in chunks.iter().enumerate() {
        if idx > 0 {
            let _ = tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(Duration::from_millis(200));
            })
            .await;
        }

        let response = client
            .get(url.clone())
            .query(&[
                ("client", "gtx"),
                ("sl", sl.as_str()),
                ("tl", target_lang.as_str()),
                ("dt", "t"),
                ("q", chunk.as_str()),
            ])
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "翻訳APIへの接続がタイムアウトしました。ネットワーク状況またはAPI URLをご確認ください。"
                        .to_string()
                } else {
                    format!("ネットワークエラー: {}", e)
                }
            })?;

        let status = response.status();
        if !status.is_success() {
            return Err(match status.as_u16() {
                429 => "リクエストが多すぎます（HTTP 429）。しばらく待ってから再度お試しください。"
                    .to_string(),
                code => format!("Google翻訳エラー (HTTP {})", code),
            });
        }

        let body = response
            .text()
            .await
            .map_err(|e| format!("レスポンス読み取りエラー: {}", e))?;

        let res = parse_google_response(&body)?;
        if detected_lang.is_none() {
            detected_lang = res.detected_lang;
        }
        combined_text.push_str(&res.text);
    }

    Ok(TranslateResult {
        text: combined_text,
        detected_lang,
    })
}

/// Underdog Woof Japanese を使って日本語テキストを音声合成する Tauri コマンド
#[tauri::command]
async fn synthesize_japanese_speech(
    app: tauri::AppHandle,
    text: String,
    voice: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<tts::TtsManager>()
            .synthesize(&app, &text, &voice)
    })
    .await
    .map_err(|e| format!("音声合成タスクの実行に失敗しました: {}", e))?
}

/// モニターの作業領域（タスクバー除く）にウィンドウ全体が収まるよう
/// クライアント領域サイズとウィンドウ配置座標（物理ピクセル）を算出する
fn compute_window_rect(
    wa_x: i32,
    wa_y: i32,
    wa_w: u32,
    wa_h: u32,
    frame_w: u32,
    frame_h: u32,
    scale: f64,
) -> (u32, u32, i32, i32) {
    let scale = if scale > 0.0 { scale } else { 1.0 };
    let margin = (12.0 * scale).round() as u32;
    let desired_w = (1120.0 * scale).round() as u32;
    let desired_h = (680.0 * scale).round() as u32;

    let avail_inner_w = wa_w.saturating_sub(frame_w);
    let avail_inner_h = wa_h.saturating_sub(frame_h);

    let max_inner_w = avail_inner_w.saturating_sub(margin * 2);
    let max_inner_h = avail_inner_h.saturating_sub(margin * 2);

    let inner_w = if max_inner_w > 0 {
        desired_w.min(max_inner_w)
    } else {
        desired_w.min(avail_inner_w)
    };
    let inner_h = if max_inner_h > 0 {
        desired_h.min(max_inner_h)
    } else {
        desired_h.min(avail_inner_h)
    };

    let outer_w = inner_w + frame_w;
    let outer_h = inner_h + frame_h;

    let pos_x = wa_x + (wa_w.saturating_sub(outer_w) / 2) as i32;
    let pos_y = wa_y + (wa_h.saturating_sub(outer_h) / 2) as i32;

    (inner_w, inner_h, pos_x, pos_y)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(BROWSER_USER_AGENT)
        .build()
        .expect("failed to build reqwest client");

    let app = tauri::Builder::default()
        .manage(http_client)
        .manage(tts::TtsManager::new())
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            call_google_translate,
            synthesize_japanese_speech
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // 1366x768 等でもタスクバーに下部が隠れないよう作業領域内に収めて中央配置
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(Some(monitor)) = window.current_monitor() {
                    let wa = monitor.work_area();
                    let scale = monitor.scale_factor();
                    let (frame_w, frame_h) = match (window.outer_size(), window.inner_size()) {
                        (Ok(outer), Ok(inner)) => (
                            outer.width.saturating_sub(inner.width),
                            outer.height.saturating_sub(inner.height),
                        ),
                        _ => ((16.0 * scale).round() as u32, (40.0 * scale).round() as u32),
                    };

                    let (inner_w, inner_h, pos_x, pos_y) = compute_window_rect(
                        wa.position.x,
                        wa.position.y,
                        wa.size.width,
                        wa.size.height,
                        frame_w,
                        frame_h,
                        scale,
                    );

                    let _ = window.set_size(Size::Physical(PhysicalSize::new(inner_w, inner_h)));
                    let _ = window.set_position(Position::Physical(PhysicalPosition::new(pos_x, pos_y)));
                }
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle.state::<tts::TtsManager>().shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_url_defaults_when_none_or_blank() {
        let u1 = resolve_and_validate_url(None).expect("None should use default");
        assert_eq!(u1.as_str(), DEFAULT_GOOGLE_TRANSLATE_URL);

        let u2 = resolve_and_validate_url(Some("   ")).expect("Blank should use default");
        assert_eq!(u2.as_str(), DEFAULT_GOOGLE_TRANSLATE_URL);
    }

    #[test]
    fn resolve_url_accepts_valid_http_and_https() {
        let u1 = resolve_and_validate_url(Some("https://example.com/translate"))
            .expect("Valid https URL should succeed");
        assert_eq!(u1.as_str(), "https://example.com/translate");

        let u2 = resolve_and_validate_url(Some("  http://localhost:8080/api  "))
            .expect("Valid http URL with whitespace should trim and succeed");
        assert_eq!(u2.as_str(), "http://localhost:8080/api");
    }

    #[test]
    fn resolve_url_rejects_invalid_scheme_or_format() {
        assert!(resolve_and_validate_url(Some("ftp://example.com/api")).is_err());
        assert!(resolve_and_validate_url(Some("javascript:alert(1)")).is_err());
        assert!(resolve_and_validate_url(Some("not-a-url")).is_err());
        assert!(resolve_and_validate_url(Some("http://")).is_err());
    }

    #[test]
    fn parse_google_response_parses_single_and_multi_sentences_and_detected_lang() {
        let body =
            r#"[[["こんにちは","Hello",null,null,10],["世界","world",null,null,10]],null,"en"]"#;
        let res = parse_google_response(body).expect("Valid response should parse");
        assert_eq!(
            res,
            TranslateResult {
                text: "こんにちは世界".to_string(),
                detected_lang: Some("en".to_string()),
            }
        );
    }

    #[test]
    fn parse_google_response_rejects_empty_or_invalid_json() {
        assert!(parse_google_response("not json").is_err());
        assert!(parse_google_response("[]").is_err());
        assert!(parse_google_response("[[]]").is_err());
        assert!(parse_google_response(r#"[[["", "src"]]]"#).is_err());
    }

    #[test]
    fn split_text_keeps_short_text_intact_and_splits_long_text() {
        assert_eq!(split_text_for_translate("こんにちは。", 10), vec!["こんにちは。"]);

        let long_text = "一文目です。二文目です。三文目です。";
        let chunks = split_text_for_translate(long_text, 10);
        assert!(chunks.len() >= 2);
        assert_eq!(chunks.concat(), long_text);
        for chunk in chunks {
            assert!(chunk.chars().count() <= 10);
        }
    }

    #[test]
    fn compute_window_rect_fits_inside_1366x768_work_area() {
        // 1366x768、タスクバー40px → 作業領域 1366x728、ウィンドウ枠 16x39
        let (w, h, x, y) = compute_window_rect(0, 0, 1366, 728, 16, 39, 1.0);
        assert_eq!(w, 1120);
        assert!(h <= 728 - 39);
        assert!(x >= 0);
        assert!(y >= 0);
        assert!(x + (w + 16) as i32 <= 1366);
        assert!(y + (h + 39) as i32 <= 728);
    }

    #[test]
    fn compute_window_rect_handles_small_and_hidpi_and_negative_monitor() {
        // 1280x720 (作業領域 1280x680)
        let (w1, h1, x1, y1) = compute_window_rect(0, 0, 1280, 680, 16, 39, 1.0);
        assert!(x1 + (w1 + 16) as i32 <= 1280);
        assert!(y1 + (h1 + 39) as i32 <= 680);

        // 1920x1080 125% DPI (作業領域 1920x1030)
        let (w2, h2, x2, y2) = compute_window_rect(0, 0, 1920, 1030, 20, 48, 1.25);
        assert_eq!(w2, 1400);
        assert_eq!(h2, 850);
        assert!(x2 + (w2 + 20) as i32 <= 1920);
        assert!(y2 + (h2 + 48) as i32 <= 1030);

        // マルチモニター負座標（左側ディスプレイ）
        let (w3, h3, x3, y3) = compute_window_rect(-1366, 0, 1366, 728, 16, 39, 1.0);
        assert!(x3 >= -1366);
        assert!(x3 + (w3 + 16) as i32 <= 0);
        assert!(y3 >= 0);
        assert!(y3 + (h3 + 39) as i32 <= 728);
    }
}
