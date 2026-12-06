import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_MAX_TEXT_LENGTH = 5000;
const ALLOWED_CLOUD_TTS_VOICES = new Set([
  "ja-JP-Neural2-B",
  "ja-JP-Neural2-C",
  "ja-JP-Wavenet-A",
  "ja-JP-Wavenet-B",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function applySecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
}

function sendJson(res, statusCode, payload) {
  applySecurityHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(Object.assign(new Error("リクエストサイズが大きすぎます。"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("不正な JSON 形式です。"), { statusCode: 400 }));
      }
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function extractIapEmail(headers) {
  const raw = headers["x-goog-authenticated-user-email"];
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(":");
  const email = (parts[parts.length - 1] || "").trim();
  return email || null;
}

function getTranslationMode(env) {
  if (env.GOOGLE_CLOUD_PROJECT) return "cloud-v3";
  if (env.GOOGLE_TRANSLATE_API_KEY) return "cloud-v2";
  if (env.LOCAL_FALLBACK_TRANSLATE === "true") return "local-fallback";
  return "unconfigured";
}

export function createAppServer(options = {}) {
  const env = options.env || process.env;
  const fetchFn = options.fetchFn || globalThis.fetch;
  const staticDir = path.resolve(
    options.staticDir || env.STATIC_DIR || path.join(__dirname, "..", "dist")
  );
  const maxTextLength = Number(env.MAX_TEXT_LENGTH) || DEFAULT_MAX_TEXT_LENGTH;
  const allowedDomain = (env.ALLOWED_DOMAIN || "").trim().toLowerCase();
  const corsOrigin = (env.CORS_ORIGIN || "").trim();

  let cachedToken = null;
  let cachedTokenExpiry = 0;

  async function getAccessToken() {
    if (env.GOOGLE_ACCESS_TOKEN) {
      return env.GOOGLE_ACCESS_TOKEN;
    }

    const now = Date.now();
    if (cachedToken && now < cachedTokenExpiry - 60_000) {
      return cachedToken;
    }

    const res = await fetchFn(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      { headers: { "Metadata-Flavor": "Google" } }
    );
    if (!res.ok) {
      throw new Error(`メタデータサーバーからトークンを取得できませんでした (HTTP ${res.status})`);
    }
    const data = await res.json();
    cachedToken = data.access_token;
    cachedTokenExpiry = now + (Number(data.expires_in) || 3600) * 1000;
    return cachedToken;
  }

  async function translateWithCloudV3(text, sourceLang, targetLang) {
    const project = env.GOOGLE_CLOUD_PROJECT;
    const location = env.GOOGLE_CLOUD_LOCATION || "global";
    const token = await getAccessToken();

    const body = {
      contents: [text],
      targetLanguageCode: targetLang,
      mimeType: "text/plain",
    };
    if (sourceLang) {
      body.sourceLanguageCode = sourceLang;
    }

    const endpoint = `https://translation.googleapis.com/v3/projects/${encodeURIComponent(
      project
    )}/locations/${encodeURIComponent(location)}:translateText`;

    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Cloud Translation v3 エラー (HTTP ${res.status})`;
      throw Object.assign(new Error(msg), { statusCode: res.status });
    }

    const item = data?.translations?.[0];
    if (!item?.translatedText) {
      throw new Error("翻訳結果が空です。");
    }

    return {
      text: item.translatedText,
      detected_lang: item.detectedLanguageCode || null,
    };
  }

  async function translateWithCloudV2(text, sourceLang, targetLang) {
    const apiKey = env.GOOGLE_TRANSLATE_API_KEY;
    const body = {
      q: text,
      target: targetLang,
      format: "text",
    };
    if (sourceLang) {
      body.source = sourceLang;
    }

    const endpoint = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(
      apiKey
    )}`;

    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Cloud Translation v2 エラー (HTTP ${res.status})`;
      throw Object.assign(new Error(msg), { statusCode: res.status });
    }

    const item = data?.data?.translations?.[0];
    if (!item?.translatedText) {
      throw new Error("翻訳結果が空です。");
    }

    return {
      text: item.translatedText,
      detected_lang: item.detectedSourceLanguage || null,
    };
  }

  async function translateWithLocalFallback(text, sourceLang, targetLang) {
    const params = new URLSearchParams({
      client: "gtx",
      sl: sourceLang || "auto",
      tl: targetLang,
      dt: "t",
      q: text,
    });
    const res = await fetchFn(
      `https://translate.googleapis.com/translate_a/single?${params.toString()}`,
      {
        method: "GET",
        headers: { "User-Agent": BROWSER_USER_AGENT },
      }
    );
    if (!res.ok) {
      throw Object.assign(new Error(`翻訳エラー (HTTP ${res.status})`), {
        statusCode: res.status,
      });
    }
    const parsed = await res.json();
    const sentences = Array.isArray(parsed?.[0]) ? parsed[0] : null;
    if (!sentences) {
      throw new Error("翻訳結果のパースに失敗しました。");
    }
    const translated = sentences
      .map((s) => (Array.isArray(s) && typeof s[0] === "string" ? s[0] : ""))
      .join("");
    if (!translated) {
      throw new Error("翻訳結果が空です。");
    }
    return {
      text: translated,
      detected_lang: typeof parsed[2] === "string" ? parsed[2] : null,
    };
  }

  async function synthesizeWithCloudTts(text, voice) {
    const body = {
      input: { text },
      voice: {
        languageCode: "ja-JP",
        name: voice,
      },
      audioConfig: {
        audioEncoding: "MP3",
      },
    };

    const headers = { "Content-Type": "application/json" };
    let endpoint = "https://texttospeech.googleapis.com/v1/text:synthesize";

    if (env.GOOGLE_TTS_API_KEY) {
      endpoint += `?key=${encodeURIComponent(env.GOOGLE_TTS_API_KEY)}`;
    } else {
      const token = await getAccessToken();
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetchFn(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Cloud TTS エラー (HTTP ${res.status})`;
      throw Object.assign(new Error(msg), { statusCode: res.status });
    }

    if (!data?.audioContent) {
      throw new Error("音声データが返されませんでした。");
    }

    return {
      audioBase64: data.audioContent,
      mimeType: "audio/mpeg",
    };
  }

  function serveStaticFile(reqPath, res) {
    if (reqPath.includes("\0")) {
      sendJson(res, 400, { error: "不正なパスです。" });
      return;
    }

    const decoded = decodeURIComponent(reqPath);
    const normalizedRel = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
    const targetPath = path.resolve(staticDir, normalizedRel);

    if (targetPath !== staticDir && !targetPath.startsWith(staticDir + path.sep)) {
      sendJson(res, 403, { error: "アクセスが拒否されました。" });
      return;
    }

    let filePath = targetPath;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      const fallback = path.join(staticDir, "index.html");
      if (!fs.existsSync(fallback)) {
        sendJson(res, 404, { error: "Not Found" });
        return;
      }
      filePath = fallback;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    applySecurityHeaders(res);
    if (decoded === "/sw.js") {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    } else if (decoded.startsWith("/assets/") || decoded.startsWith("/fonts/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else if (ext === ".html") {
      res.setHeader("Cache-Control", "no-cache");
    }

    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": content.length,
    });
    res.end(content);
  }

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    const pathname = reqUrl.pathname;

    if (corsOrigin) {
      res.setHeader("Access-Control-Allow-Origin", corsOrigin);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
    }

    if (pathname === "/api/health" && req.method === "GET") {
      sendJson(res, 200, { status: "ok", version: "4.0.0" });
      return;
    }

    const userEmail = extractIapEmail(req.headers);

    if (pathname.startsWith("/api/") && allowedDomain) {
      if (!userEmail || !userEmail.toLowerCase().endsWith(`@${allowedDomain}`)) {
        sendJson(res, 403, {
          error: "アクセス権限がありません（許可された企業ドメインのみ利用可能です）。",
        });
        return;
      }
    }

    if (pathname === "/api/config" && req.method === "GET") {
      const translationMode = getTranslationMode(env);
      const cloudTtsEnabled =
        env.ENABLE_CLOUD_TTS === "true" &&
        Boolean(env.GOOGLE_TTS_API_KEY || env.GOOGLE_CLOUD_PROJECT || env.GOOGLE_ACCESS_TOKEN);

      sendJson(res, 200, {
        runtime: "cloud-run",
        cloudTtsEnabled,
        translationMode,
        userEmail,
      });
      return;
    }

    if (pathname === "/api/translate" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const text = typeof body.text === "string" ? body.text : "";
        const sourceLang = typeof body.sourceLang === "string" ? body.sourceLang.trim() : "";
        const targetLang = typeof body.targetLang === "string" ? body.targetLang.trim() : "";

        if (!text.trim()) {
          sendJson(res, 400, { error: "翻訳するテキストを入力してください。" });
          return;
        }
        if (Array.from(text).length > maxTextLength) {
          sendJson(res, 400, {
            error: `1回の翻訳は ${maxTextLength} 文字以内にしてください。`,
          });
          return;
        }
        if (!targetLang) {
          sendJson(res, 400, { error: "翻訳先言語 (targetLang) を指定してください。" });
          return;
        }

        const mode = getTranslationMode(env);
        let result;
        if (mode === "cloud-v3") {
          result = await translateWithCloudV3(text, sourceLang, targetLang);
        } else if (mode === "cloud-v2") {
          result = await translateWithCloudV2(text, sourceLang, targetLang);
        } else if (mode === "local-fallback") {
          result = await translateWithLocalFallback(text, sourceLang, targetLang);
        } else {
          sendJson(res, 503, {
            error:
              "翻訳バックエンドが未設定です。GOOGLE_CLOUD_PROJECT または GOOGLE_TRANSLATE_API_KEY を設定してください。",
          });
          return;
        }

        sendJson(res, 200, result);
      } catch (err) {
        const status = Number(err?.statusCode) || 500;
        sendJson(res, status, { error: err?.message || "翻訳処理に失敗しました。" });
      }
      return;
    }

    if (pathname === "/api/tts" && req.method === "POST") {
      try {
        if (env.ENABLE_CLOUD_TTS !== "true") {
          sendJson(res, 503, {
            error: "Cloud Text-to-Speech はサーバー側で有効化されていません。",
          });
          return;
        }

        const body = await readJsonBody(req);
        const text = typeof body.text === "string" ? body.text.trim() : "";
        const voice = typeof body.voice === "string" ? body.voice.trim() : "ja-JP-Neural2-B";

        if (!text) {
          sendJson(res, 400, { error: "読み上げるテキストが空です。" });
          return;
        }
        if (Array.from(text).length > maxTextLength) {
          sendJson(res, 400, {
            error: `音声合成は ${maxTextLength} 文字以内にしてください。`,
          });
          return;
        }
        if (!ALLOWED_CLOUD_TTS_VOICES.has(voice)) {
          sendJson(res, 400, { error: `未対応の音声モデルです: ${voice}` });
          return;
        }

        const result = await synthesizeWithCloudTts(text, voice);
        sendJson(res, 200, result);
      } catch (err) {
        const status = Number(err?.statusCode) || 500;
        sendJson(res, status, { error: err?.message || "音声合成に失敗しました。" });
      }
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: "API エンドポイントが見つかりません。" });
      return;
    }

    if (req.method === "GET" || req.method === "HEAD") {
      try {
        serveStaticFile(pathname, res);
      } catch {
        sendJson(res, 500, { error: "ファイル配信中にエラーが発生しました。" });
      }
      return;
    }

    sendJson(res, 405, { error: "Method Not Allowed" });
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  const port = Number(process.env.PORT) || 8080;
  const server = createAppServer();
  server.listen(port, "0.0.0.0", () => {
    console.log(`MultiLang Translator API listening on port ${port}`);
  });
}
