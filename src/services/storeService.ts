import { Store } from "@tauri-apps/plugin-store";
import { isTauriRuntime } from "../utils/runtime";
import type { CloudTtsVoice, TtsVoice, WebTtsMode } from "./ttsService";

export const DEFAULT_GOOGLE_TRANSLATE_URL =
  "https://translate.googleapis.com/translate_a/single";

export interface AppSettings {
  googleApiUrl: string;
  targetLang: string;
  sourceLang: string;
  keyboardLayout: string;
  showKeyboard: boolean;
  ttsVoice: TtsVoice;
  webApiBaseUrl: string;
  gasApiToken: string;
  webTtsMode: WebTtsMode;
  cloudTtsVoice: CloudTtsVoice;
}

export const DEFAULT_SETTINGS: AppSettings = {
  googleApiUrl: DEFAULT_GOOGLE_TRANSLATE_URL,
  targetLang: "ja",
  sourceLang: "",
  keyboardLayout: "en",
  showKeyboard: true,
  ttsVoice: "misa",
  webApiBaseUrl: "",
  gasApiToken: "",
  webTtsMode: "browser",
  cloudTtsVoice: "ja-JP-Neural2-B",
};

const SETTINGS_STORE_FILE = "settings.json";
const LOCAL_STORAGE_KEY = "multilang_translator_settings_v1";

const KEYS = {
  googleApiUrl: "google_api_url",
  targetLang: "target_lang",
  sourceLang: "source_lang",
  keyboardLayout: "keyboard_layout",
  showKeyboard: "show_keyboard",
  ttsVoice: "tts_voice",
  webApiBaseUrl: "web_api_base_url",
  gasApiToken: "gas_api_token",
  webTtsMode: "web_tts_mode",
  cloudTtsVoice: "cloud_tts_voice",
} as const;

let storeInstance: Store | null = null;

async function getStore(): Promise<Store> {
  if (!storeInstance) {
    storeInstance = await Store.load(SETTINGS_STORE_FILE);
  }
  return storeInstance;
}

/**
 * APIエンドポイント / ベースURLの形式を検証する
 * 空文字は「デフォルト（Tauriは既定URL、Web/PWAは同一オリジン）を使用」として許可する
 */
export function validateApiUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "URL は http:// または https:// で始まる形式で指定してください。";
    }
    if (!parsed.hostname) {
      return "URL にホスト名が含まれていません。";
    }
    return null;
  } catch {
    return "有効な URL 形式で入力してください（例: https://example.com）。";
  }
}

function sanitizeSettings(raw: Partial<Record<string, unknown>>): AppSettings {
  return {
    googleApiUrl:
      typeof raw.googleApiUrl === "string" && raw.googleApiUrl.trim()
        ? raw.googleApiUrl.trim()
        : DEFAULT_SETTINGS.googleApiUrl,
    targetLang:
      typeof raw.targetLang === "string" && raw.targetLang
        ? raw.targetLang
        : DEFAULT_SETTINGS.targetLang,
    sourceLang:
      typeof raw.sourceLang === "string"
        ? raw.sourceLang
        : DEFAULT_SETTINGS.sourceLang,
    keyboardLayout:
      typeof raw.keyboardLayout === "string" && raw.keyboardLayout
        ? raw.keyboardLayout
        : DEFAULT_SETTINGS.keyboardLayout,
    showKeyboard:
      typeof raw.showKeyboard === "boolean"
        ? raw.showKeyboard
        : DEFAULT_SETTINGS.showKeyboard,
    ttsVoice:
      raw.ttsVoice === "misa" || raw.ttsVoice === "mikasa"
        ? raw.ttsVoice
        : DEFAULT_SETTINGS.ttsVoice,
    webApiBaseUrl:
      typeof raw.webApiBaseUrl === "string"
        ? raw.webApiBaseUrl.trim()
        : DEFAULT_SETTINGS.webApiBaseUrl,
    gasApiToken:
      typeof raw.gasApiToken === "string"
        ? raw.gasApiToken.trim()
        : DEFAULT_SETTINGS.gasApiToken,
    webTtsMode:
      raw.webTtsMode === "browser" || raw.webTtsMode === "cloud"
        ? raw.webTtsMode
        : DEFAULT_SETTINGS.webTtsMode,
    cloudTtsVoice:
      raw.cloudTtsVoice === "ja-JP-Neural2-B" ||
      raw.cloudTtsVoice === "ja-JP-Neural2-C"
        ? raw.cloudTtsVoice
        : DEFAULT_SETTINGS.cloudTtsVoice,
  };
}

function loadSettingsFromLocalStorage(): AppSettings {
  try {
    const rawJson = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!rawJson) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(rawJson) as Partial<Record<string, unknown>>;
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettingsToLocalStorage(partial: Partial<AppSettings>): void {
  try {
    const current = loadSettingsFromLocalStorage();
    const merged = sanitizeSettings({ ...current, ...partial });
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // iOS Safari プライベートモード等で容量制限がある場合は無視
  }
}

/**
 * アプリ設定を読み込む（未保存・読み込み失敗時はデフォルト値を返す）
 */
export async function loadSettings(): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    return loadSettingsFromLocalStorage();
  }

  try {
    const store = await getStore();
    return sanitizeSettings({
      googleApiUrl: await store.get<string>(KEYS.googleApiUrl),
      targetLang: await store.get<string>(KEYS.targetLang),
      sourceLang: await store.get<string>(KEYS.sourceLang),
      keyboardLayout: await store.get<string>(KEYS.keyboardLayout),
      showKeyboard: await store.get<boolean>(KEYS.showKeyboard),
      ttsVoice: await store.get<string>(KEYS.ttsVoice),
      webApiBaseUrl: await store.get<string>(KEYS.webApiBaseUrl),
      gasApiToken: await store.get<string>(KEYS.gasApiToken),
      webTtsMode: await store.get<string>(KEYS.webTtsMode),
      cloudTtsVoice: await store.get<string>(KEYS.cloudTtsVoice),
    });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * アプリ設定を部分更新して永続化する
 */
export async function saveSettings(
  partial: Partial<AppSettings>
): Promise<void> {
  if (!isTauriRuntime()) {
    saveSettingsToLocalStorage(partial);
    return;
  }

  const store = await getStore();

  if (partial.googleApiUrl !== undefined) {
    const normalized =
      partial.googleApiUrl.trim() || DEFAULT_GOOGLE_TRANSLATE_URL;
    await store.set(KEYS.googleApiUrl, normalized);
  }
  if (partial.targetLang !== undefined) {
    await store.set(KEYS.targetLang, partial.targetLang);
  }
  if (partial.sourceLang !== undefined) {
    await store.set(KEYS.sourceLang, partial.sourceLang);
  }
  if (partial.keyboardLayout !== undefined) {
    await store.set(KEYS.keyboardLayout, partial.keyboardLayout);
  }
  if (partial.showKeyboard !== undefined) {
    await store.set(KEYS.showKeyboard, partial.showKeyboard);
  }
  if (partial.ttsVoice !== undefined) {
    await store.set(KEYS.ttsVoice, partial.ttsVoice);
  }
  if (partial.webApiBaseUrl !== undefined) {
    await store.set(KEYS.webApiBaseUrl, partial.webApiBaseUrl.trim());
  }
  if (partial.gasApiToken !== undefined) {
    await store.set(KEYS.gasApiToken, partial.gasApiToken.trim());
  }
  if (partial.webTtsMode !== undefined) {
    await store.set(KEYS.webTtsMode, partial.webTtsMode);
  }
  if (partial.cloudTtsVoice !== undefined) {
    await store.set(KEYS.cloudTtsVoice, partial.cloudTtsVoice);
  }

  await store.save();
}
