import { invoke } from "@tauri-apps/api/core";
import { isGasWebAppUrl, isTauriRuntime } from "../utils/runtime";

export interface TranslateResult {
  text: string;
  detected_lang?: string | null;
}

export interface TranslateOptions {
  gasToken?: string;
}

export interface EndpointTestResult {
  ok: boolean;
  mode: "gas" | "api";
  message: string;
}

const GOOGLE_LANG_MAP: Record<string, string> = {
  ja: "ja",
  en: "en",
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  ne: "ne",
  id: "id",
  hi: "hi",
  vi: "vi",
  ko: "ko",
  tl: "tl",
  ta: "ta",
  si: "si",
  my: "my",
};

/**
 * Google翻訳を実行（Tauri時はRustコマンド、Web/PWA時はGASプロキシまたはCloud Run API経由）
 */
export async function translateWithGoogle(
  text: string,
  sourceLang: string,
  targetLang: string,
  apiUrlOrBase?: string,
  options?: TranslateOptions
): Promise<TranslateResult> {
  const mappedSource = sourceLang
    ? GOOGLE_LANG_MAP[sourceLang] || sourceLang
    : "";
  const mappedTarget = GOOGLE_LANG_MAP[targetLang] || targetLang;

  if (isTauriRuntime()) {
    const normalizedUrl = apiUrlOrBase?.trim();
    return invoke<TranslateResult>("call_google_translate", {
      text,
      sourceLang: mappedSource,
      targetLang: mappedTarget,
      apiUrl: normalizedUrl || undefined,
    });
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error(
      "オフラインのため翻訳できません。ネットワーク接続を確認してください。"
    );
  }

  const trimmedBase = (apiUrlOrBase || "").trim();
  const isGas = isGasWebAppUrl(trimmedBase);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);

  try {
    if (isGas) {
      const gasBody: Record<string, string> = {
        text,
        sourceLang: mappedSource,
        targetLang: mappedTarget,
      };
      const token = options?.gasToken?.trim();
      if (token) {
        gasBody.token = token;
      }

      // GAS は CORS プリフライト (OPTIONS) や複数ログイン時の認証リダイレクトを避けるため
      // text/plain + credentials: "omit" + redirect: "follow" で送信する
      const res = await fetch(trimmedBase, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        credentials: "omit",
        redirect: "follow",
        body: JSON.stringify(gasBody),
        signal: controller.signal,
      });

      const rawText = await res.text();
      let payload: Partial<TranslateResult & { error?: string }> | null = null;
      try {
        payload = JSON.parse(rawText) as Partial<
          TranslateResult & { error?: string }
        >;
      } catch {
        payload = null;
      }

      if (!payload) {
        throw new Error(
          "GAS ウェブアプリに接続できませんでした。デプロイ設定（アクセスできるユーザー: 全員）と URL（末尾 /exec）をご確認ください。"
        );
      }

      if (payload.error) {
        throw new Error(payload.error);
      }

      if (!res.ok) {
        throw new Error(`GAS 翻訳エラー (HTTP ${res.status})`);
      }

      if (typeof payload.text !== "string" || !payload.text) {
        throw new Error("翻訳結果が空です。");
      }

      return {
        text: payload.text,
        detected_lang: payload.detected_lang ?? null,
      };
    }

    const base = trimmedBase.replace(/\/+$/, "");
    const res = await fetch(`${base}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        text,
        sourceLang: mappedSource,
        targetLang: mappedTarget,
      }),
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "社内 Google アカウントでの認証が必要です。ページを再読み込みしてください。"
      );
    }

    const payload = (await res.json().catch(() => ({}))) as Partial<
      TranslateResult & { error?: string }
    >;

    if (!res.ok) {
      if (!base && res.status === 404) {
        throw new Error(
          "翻訳バックエンドが未設定です。右上の ⚙️ 設定から GAS ウェブアプリ URL（またはバックエンド API URL）を入力してください。"
        );
      }
      throw new Error(
        payload.error || `翻訳APIエラー (HTTP ${res.status})`
      );
    }

    if (typeof payload.text !== "string" || !payload.text) {
      throw new Error("翻訳結果が空です。");
    }

    return {
      text: payload.text,
      detected_lang: payload.detected_lang ?? null,
    };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        "翻訳APIへの接続がタイムアウトしました。しばらく待ってから再度お試しください。"
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Web/PWA版: 設定された GAS ウェブアプリまたはバックエンド API への疎通テストを行う
 */
export async function testWebTranslationEndpoint(
  apiUrlOrBase?: string
): Promise<EndpointTestResult> {
  const trimmed = (apiUrlOrBase || "").trim();
  const isGas = isGasWebAppUrl(trimmed);
  const mode: "gas" | "api" = isGas ? "gas" : "api";

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      ok: false,
      mode,
      message: "オフラインのため接続テストを実行できません。",
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);

  try {
    if (isGas) {
      const res = await fetch(trimmed, {
        method: "GET",
        credentials: "omit",
        redirect: "follow",
        signal: controller.signal,
      });
      const rawText = await res.text();
      let data: {
        status?: string;
        runtime?: string;
        version?: string;
        tokenRequired?: boolean;
        error?: string;
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!res.ok || !data || data.status !== "ok") {
        return {
          ok: false,
          mode: "gas",
          message:
            data?.error ||
            "GAS ウェブアプリから正常な JSON が返りませんでした。デプロイ設定（全員）と末尾 /exec を確認してください。",
        };
      }

      const tokenNote = data.tokenRequired ? " / トークン認証: 有効" : "";
      return {
        ok: true,
        mode: "gas",
        message: `GAS 翻訳プロキシに接続できました (v${data.version || "?"}${tokenNote})`,
      };
    }

    const base = trimmed.replace(/\/+$/, "");
    const res = await fetch(`${base}/api/health`, {
      method: "GET",
      credentials: "same-origin",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as {
      status?: string;
      version?: string;
    } | null;

    if (!res.ok || data?.status !== "ok") {
      return {
        ok: false,
        mode: "api",
        message: !base
          ? "同一オリジンに /api/health が見つかりません（GitHub Pages 等では GAS URL を入力してください）。"
          : `API 接続エラー (HTTP ${res.status})`,
      };
    }

    return {
      ok: true,
      mode: "api",
      message: `バックエンド API に接続できました (v${data.version || "?"})`,
    };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        mode,
        message: "接続テストがタイムアウトしました。",
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      mode,
      message: `接続テストに失敗しました: ${msg}`,
    };
  } finally {
    window.clearTimeout(timer);
  }
}
