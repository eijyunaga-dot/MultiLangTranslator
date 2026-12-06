const APP_VERSION = "4.0.0";
const MAX_TEXT_LENGTH = 5000;
const TOKEN_PROPERTY_KEY = "API_TOKEN";

function createJsonOutput(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getConfiguredToken() {
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props ? props.getProperty(TOKEN_PROPERTY_KEY) : "";
    return token ? String(token).trim() : "";
  } catch (err) {
    return "";
  }
}

function handleTranslateRequest(body, configuredToken, translateFn) {
  const payload = body && typeof body === "object" ? body : {};

  if (configuredToken) {
    const providedToken =
      typeof payload.token === "string" ? payload.token.trim() : "";
    if (providedToken !== configuredToken) {
      return {
        error:
          "認証トークンが一致しません。設定画面の共有トークンをご確認ください。",
      };
    }
  }

  const text = typeof payload.text === "string" ? payload.text : "";
  const rawSourceLang =
    typeof payload.sourceLang === "string" ? payload.sourceLang.trim() : "";
  const sourceLang =
    rawSourceLang.toLowerCase() === "auto" ? "" : rawSourceLang;
  const targetLang =
    typeof payload.targetLang === "string" ? payload.targetLang.trim() : "";

  if (!text.trim()) {
    return { error: "翻訳するテキストを入力してください。" };
  }

  if (Array.from(text).length > MAX_TEXT_LENGTH) {
    return {
      error: "1回の翻訳は " + MAX_TEXT_LENGTH + " 文字以内にしてください。",
    };
  }

  if (!targetLang) {
    return { error: "翻訳先言語 (targetLang) を指定してください。" };
  }

  if (sourceLang && sourceLang.toLowerCase() === targetLang.toLowerCase()) {
    return {
      text: text,
      detected_lang: sourceLang,
    };
  }

  try {
    const translated = translateFn(text, sourceLang, targetLang);
    if (typeof translated !== "string" || !translated) {
      return { error: "翻訳結果が空です。" };
    }
    return {
      text: translated,
      detected_lang: null,
    };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    return { error: "翻訳処理に失敗しました: " + msg };
  }
}

function doGet() {
  const configuredToken = getConfiguredToken();
  return createJsonOutput({
    status: "ok",
    runtime: "gas",
    version: APP_VERSION,
    tokenRequired: Boolean(configuredToken),
  });
}

function doPost(e) {
  const raw =
    e && e.postData && typeof e.postData.contents === "string"
      ? e.postData.contents.trim()
      : "";

  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return createJsonOutput({ error: "不正な JSON 形式です。" });
  }

  const configuredToken = getConfiguredToken();
  const result = handleTranslateRequest(
    body,
    configuredToken,
    function (text, sourceLang, targetLang) {
      return LanguageApp.translate(text, sourceLang, targetLang);
    }
  );
  return createJsonOutput(result);
}
