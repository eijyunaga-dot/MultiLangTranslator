import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "./server.mjs";

function startTestServer(options = {}) {
  const server = createAppServer(options);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

test("GET /api/health and /api/config return expected defaults", async () => {
  const { server, baseUrl } = await startTestServer({ env: {} });
  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: "ok", version: "4.0.0" });

    const configRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(configRes.status, 200);
    assert.deepEqual(await configRes.json(), {
      runtime: "cloud-run",
      cloudTtsEnabled: false,
      translationMode: "unconfigured",
      userEmail: null,
    });
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("POST /api/translate validates input and returns 503 when unconfigured", async () => {
  const { server, baseUrl } = await startTestServer({
    env: { MAX_TEXT_LENGTH: "10" },
  });
  try {
    const emptyRes = await fetch(`${baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   ", targetLang: "ja" }),
    });
    assert.equal(emptyRes.status, 400);

    const tooLongRes = await fetch(`${baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "12345678901", targetLang: "ja" }),
    });
    assert.equal(tooLongRes.status, 400);

    const unconfRes = await fetch(`${baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hello", targetLang: "ja" }),
    });
    assert.equal(unconfRes.status, 503);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("POST /api/translate works with Cloud Translation v3 and v2 mocks", async () => {
  const v3MockFetch = async (url, init) => {
    assert.match(url, /translation\.googleapis\.com\/v3\/projects\/my-proj\/locations\/global:translateText/);
    const reqBody = JSON.parse(init.body);
    assert.deepEqual(reqBody.contents, ["Hello"]);
    assert.equal(reqBody.targetLanguageCode, "ja");
    return new Response(
      JSON.stringify({
        translations: [{ translatedText: "こんにちは", detectedLanguageCode: "en" }],
      }),
      { status: 200 }
    );
  };

  const v3 = await startTestServer({
    env: { GOOGLE_CLOUD_PROJECT: "my-proj", GOOGLE_ACCESS_TOKEN: "tok-123" },
    fetchFn: v3MockFetch,
  });
  try {
    const res = await fetch(`${v3.baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello", sourceLang: "", targetLang: "ja" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: "こんにちは", detected_lang: "en" });
  } finally {
    await new Promise((r) => v3.server.close(r));
  }

  const v2MockFetch = async (url) => {
    assert.match(url, /translation\.googleapis\.com\/language\/translate\/v2\?key=api-key-123/);
    return new Response(
      JSON.stringify({
        data: {
          translations: [{ translatedText: "おはよう", detectedSourceLanguage: "en" }],
        },
      }),
      { status: 200 }
    );
  };

  const v2 = await startTestServer({
    env: { GOOGLE_TRANSLATE_API_KEY: "api-key-123" },
    fetchFn: v2MockFetch,
  });
  try {
    const res = await fetch(`${v2.baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Good morning", targetLang: "ja" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: "おはよう", detected_lang: "en" });
  } finally {
    await new Promise((r) => v2.server.close(r));
  }
});

test("POST /api/tts enforces enable flag, voice allowlist, and returns mocked audio", async () => {
  const disabled = await startTestServer({ env: {} });
  try {
    const res = await fetch(`${disabled.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "こんにちは", voice: "ja-JP-Neural2-B" }),
    });
    assert.equal(res.status, 503);
  } finally {
    await new Promise((r) => disabled.server.close(r));
  }

  const enabled = await startTestServer({
    env: { ENABLE_CLOUD_TTS: "true", GOOGLE_TTS_API_KEY: "tts-key" },
    fetchFn: async (url) => {
      assert.match(url, /texttospeech\.googleapis\.com\/v1\/text:synthesize\?key=tts-key/);
      return new Response(JSON.stringify({ audioContent: "SUQzAw==" }), { status: 200 });
    },
  });
  try {
    const badVoice = await fetch(`${enabled.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "こんにちは", voice: "invalid-voice" }),
    });
    assert.equal(badVoice.status, 400);

    const okRes = await fetch(`${enabled.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "こんにちは", voice: "ja-JP-Neural2-B" }),
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), {
      audioBase64: "SUQzAw==",
      mimeType: "audio/mpeg",
    });
  } finally {
    await new Promise((r) => enabled.server.close(r));
  }
});

test("ALLOWED_DOMAIN enforces IAP user email header", async () => {
  const { server, baseUrl } = await startTestServer({
    env: { ALLOWED_DOMAIN: "example.co.jp" },
  });
  try {
    const noHeader = await fetch(`${baseUrl}/api/config`);
    assert.equal(noHeader.status, 403);

    const wrongDomain = await fetch(`${baseUrl}/api/config`, {
      headers: { "x-goog-authenticated-user-email": "accounts.google.com:user@gmail.com" },
    });
    assert.equal(wrongDomain.status, 403);

    const okRes = await fetch(`${baseUrl}/api/config`, {
      headers: { "x-goog-authenticated-user-email": "accounts.google.com:tanaka@example.co.jp" },
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.userEmail, "tanaka@example.co.jp");
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("Static file serving handles SPA fallback, sw.js no-cache, and rejects traversal", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ml-pwa-test-"));
  fs.writeFileSync(path.join(tmpDir, "index.html"), "<html><body>OK</body></html>");
  fs.writeFileSync(path.join(tmpDir, "sw.js"), "// sw");

  const { server, baseUrl } = await startTestServer({
    env: {},
    staticDir: tmpDir,
  });
  try {
    const swRes = await fetch(`${baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.equal(swRes.headers.get("cache-control"), "no-cache, no-store, must-revalidate");

    const spaRes = await fetch(`${baseUrl}/unknown/route`);
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /OK/);

    // 生のHTTPリクエストでパス正規化されないトラバーサルも拒否されること
    const travRes = await fetch(`${baseUrl}/..%2fpackage.json`);
    assert.equal(travRes.status, 403);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
