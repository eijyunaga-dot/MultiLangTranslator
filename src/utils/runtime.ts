/**
 * 実行環境（Tauri デスクトップ vs Web/PWA ブラウザ）とタッチ端末・GAS URL の判定ユーティリティ
 */

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  const hasCoarsePointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  const maxTouchPoints =
    typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0;
  return hasCoarsePointer || maxTouchPoints > 0;
}

const GAS_WEBAPP_PATH_RE =
  /^\/(?:a\/macros\/[^/]+|macros)\/s\/[^/]+\/(?:exec|dev)\/?$/;

/**
 * Google Apps Script (GAS) ウェブアプリ URL かどうかを判定する
 */
export function isGasWebAppUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (parsed.hostname.toLowerCase() !== "script.google.com") {
      return false;
    }
    return GAS_WEBAPP_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function getDefaultWebApiBaseUrl(): string {
  return (import.meta.env.VITE_WEB_API_BASE_URL || "").trim().replace(/\/+$/, "");
}

export function getDefaultGasApiToken(): string {
  return (import.meta.env.VITE_GAS_API_TOKEN || "").trim();
}
