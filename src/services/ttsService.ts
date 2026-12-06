import { invoke } from "@tauri-apps/api/core";
import { isGasWebAppUrl } from "../utils/runtime";

export type TtsVoice = "misa" | "mikasa";
export type WebTtsMode = "browser" | "cloud";
export type CloudTtsVoice = "ja-JP-Neural2-B" | "ja-JP-Neural2-C";

export interface ServerConfig {
  cloudTtsEnabled: boolean;
  userEmail?: string | null;
  translationMode?: string;
}

function normalizeBaseUrl(apiBaseUrl?: string): string {
  return (apiBaseUrl || "").trim().replace(/\/+$/, "");
}

/**
 * Tauri デスクトップ版: Underdog Woof Japanese で日本語テキストを音声合成
 */
export async function synthesizeJapaneseSpeech(
  text: string,
  voice: TtsVoice
): Promise<string> {
  return invoke<string>("synthesize_japanese_speech", {
    text,
    voice,
  });
}

/**
 * Web/PWA版: バックエンドの設定・認証ユーザー・Cloud TTS利用可否を取得
 */
export async function fetchServerConfig(
  apiBaseUrl?: string
): Promise<ServerConfig> {
  const base = normalizeBaseUrl(apiBaseUrl);
  if (isGasWebAppUrl(base)) {
    return { cloudTtsEnabled: false, translationMode: "gas" };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${base}/api/config`, {
      method: "GET",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { cloudTtsEnabled: false };
    }
    const data = (await res.json()) as Partial<ServerConfig>;
    return {
      cloudTtsEnabled: Boolean(data.cloudTtsEnabled),
      userEmail: typeof data.userEmail === "string" ? data.userEmail : null,
      translationMode:
        typeof data.translationMode === "string"
          ? data.translationMode
          : undefined,
    };
  } catch {
    return { cloudTtsEnabled: false };
  } finally {
    window.clearTimeout(timer);
  }
}

export function isBrowserSpeechSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

/**
 * Web/PWA版: ブラウザ / OS 標準音声（Web Speech API）で同期読み上げ開始
 */
export function speakWithBrowserTts(
  text: string,
  callbacks: { onEnd: () => void; onError: (msg: string) => void }
): void {
  if (!isBrowserSpeechSupported()) {
    callbacks.onError("このブラウザは標準音声読み上げに対応していません。");
    return;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ja-JP";
    utterance.rate = 1.0;

    const voices = synth.getVoices();
    const jaVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith("ja")) || null;
    if (jaVoice) {
      utterance.voice = jaVoice;
    }

    utterance.onend = () => callbacks.onEnd();
    utterance.onerror = () =>
      callbacks.onError("端末の音声読み上げに失敗しました。");

    synth.speak(utterance);
  } catch {
    callbacks.onError("端末の音声読み上げを開始できませんでした。");
  }
}

export function stopBrowserTts(): void {
  if (isBrowserSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Web/PWA版: Cloud Run バックエンド経由で Google Cloud Text-to-Speech API を呼び出す
 */
export async function synthesizeWithCloudTts(
  text: string,
  voice: CloudTtsVoice,
  apiBaseUrl?: string
): Promise<{ audioBase64: string; mimeType: string }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error(
      "オフラインのため Cloud 音声合成を利用できません。「端末音声」に切り替えるかネットワーク接続を確認してください。"
    );
  }

  const base = normalizeBaseUrl(apiBaseUrl);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(`${base}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ text, voice }),
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "社内 Google アカウントでの認証が必要です。ページを再読み込みしてください。"
      );
    }

    const payload = (await res.json().catch(() => ({}))) as {
      audioBase64?: string;
      mimeType?: string;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(
        payload.error || `音声合成APIエラー (HTTP ${res.status})`
      );
    }

    if (!payload.audioBase64) {
      throw new Error("音声データが返されませんでした。");
    }

    return {
      audioBase64: payload.audioBase64,
      mimeType: payload.mimeType || "audio/mpeg",
    };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("音声合成APIへの接続がタイムアウトしました。");
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}
