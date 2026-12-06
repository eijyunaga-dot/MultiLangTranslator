import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAS_CODE_PATH = path.join(__dirname, "Code.gs");
const GAS_CODE = fs.readFileSync(GAS_CODE_PATH, "utf8");

function loadGasEnvironment(options = {}) {
  const calls = [];
  const token = options.apiToken ?? "";

  const sandbox = {
    console,
    LanguageApp: {
      translate(text, sourceLang, targetLang) {
        calls.push({ text, sourceLang, targetLang });
        if (options.translateImpl) {
          return options.translateImpl(text, sourceLang, targetLang);
        }
        return `[${sourceLang || "auto"}->${targetLang}] ${text}`;
      },
    },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) {
            return key === "API_TOKEN" ? token : null;
          },
        };
      },
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput(content) {
        return {
          _content: content,
          _mimeType: null,
          setMimeType(mimeType) {
            this._mimeType = mimeType;
            return this;
          },
          getContent() {
            return this._content;
          },
          getMimeType() {
            return this._mimeType;
          },
        };
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(GAS_CODE, sandbox, { filename: "Code.gs" });
  return { sandbox, calls };
}

function parseOutput(output) {
  assert.equal(output.getMimeType(), "JSON");
  return JSON.parse(output.getContent());
}

test("doGet returns GAS health status and tokenRequired flag", () => {
  const { sandbox: noToken } = loadGasEnvironment();
  assert.deepEqual(parseOutput(noToken.doGet()), {
    status: "ok",
    runtime: "gas",
    version: "4.0.0",
    tokenRequired: false,
  });

  const { sandbox: withToken } = loadGasEnvironment({ apiToken: "secret-123" });
  assert.deepEqual(parseOutput(withToken.doGet()), {
    status: "ok",
    runtime: "gas",
    version: "4.0.0",
    tokenRequired: true,
  });
});

test("doPost translates text with auto-detect, explicit sourceLang, and same-language guard", () => {
  const { sandbox, calls } = loadGasEnvironment();

  const autoRes = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          text: "Hello",
          sourceLang: "auto",
          targetLang: "ja",
        }),
      },
    })
  );
  assert.deepEqual(autoRes, {
    text: "[auto->ja] Hello",
    detected_lang: null,
  });

  const explicitRes = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          text: "Hello",
          sourceLang: "en",
          targetLang: "ja",
        }),
      },
    })
  );
  assert.deepEqual(explicitRes, {
    text: "[en->ja] Hello",
    detected_lang: null,
  });

  const sameLangRes = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          text: "こんにちは",
          sourceLang: "ja",
          targetLang: "JA",
        }),
      },
    })
  );
  assert.deepEqual(sameLangRes, {
    text: "こんにちは",
    detected_lang: "ja",
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { text: "Hello", sourceLang: "", targetLang: "ja" });
  assert.deepEqual(calls[1], { text: "Hello", sourceLang: "en", targetLang: "ja" });
});

test("doPost validates input, malformed JSON, and LanguageApp errors", () => {
  const { sandbox } = loadGasEnvironment({
    translateImpl() {
      throw new Error("Quota exceeded");
    },
  });

  const emptyText = parseOutput(
    sandbox.doPost({
      postData: { contents: JSON.stringify({ text: "   ", targetLang: "ja" }) },
    })
  );
  assert.match(emptyText.error, /テキストを入力/);

  const tooLong = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({ text: "a".repeat(5001), targetLang: "ja" }),
      },
    })
  );
  assert.match(tooLong.error, /5000 文字以内/);

  const missingTarget = parseOutput(
    sandbox.doPost({
      postData: { contents: JSON.stringify({ text: "Hello", targetLang: "" }) },
    })
  );
  assert.match(missingTarget.error, /targetLang/);

  const badJson = parseOutput(
    sandbox.doPost({
      postData: { contents: "{broken json" },
    })
  );
  assert.match(badJson.error, /不正な JSON/);

  const translateErr = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({ text: "Hello", targetLang: "ja" }),
      },
    })
  );
  assert.match(translateErr.error, /Quota exceeded/);
});

test("doPost enforces API_TOKEN when configured", () => {
  const { sandbox } = loadGasEnvironment({ apiToken: "my-secret" });

  const missingToken = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({ text: "Hello", targetLang: "ja" }),
      },
    })
  );
  assert.match(missingToken.error, /認証トークン/);

  const wrongToken = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          text: "Hello",
          targetLang: "ja",
          token: "wrong",
        }),
      },
    })
  );
  assert.match(wrongToken.error, /認証トークン/);

  const okRes = parseOutput(
    sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          text: "Hello",
          targetLang: "ja",
          token: "my-secret",
        }),
      },
    })
  );
  assert.deepEqual(okRes, {
    text: "[auto->ja] Hello",
    detected_lang: null,
  });
});
