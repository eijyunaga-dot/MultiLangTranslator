import { useState, useRef, useCallback, useEffect } from "react";
import "./App.css";
import { translateWithGoogle, testWebTranslationEndpoint } from "./services/translationService";
import {
  fetchServerConfig,
  isBrowserSpeechSupported,
  speakWithBrowserTts,
  stopBrowserTts,
  synthesizeJapaneseSpeech,
  synthesizeWithCloudTts,
  type CloudTtsVoice,
  type TtsVoice,
  type WebTtsMode,
} from "./services/ttsService";
import {
  DEFAULT_GOOGLE_TRANSLATE_URL,
  loadSettings,
  saveSettings,
  validateApiUrl,
} from "./services/storeService";
import VirtualKeyboard, {
  type VirtualKeyboardHandle,
} from "./components/VirtualKeyboard";
import {
  applySinhalaKey,
  calcSinhalaBackspaceLength,
} from "./utils/sinhalaComposer";
import {
  applyMyanmarKey,
  calcMyanmarBackspaceLength,
} from "./utils/myanmarComposer";
import {
  getDefaultGasApiToken,
  getDefaultWebApiBaseUrl,
  isGasWebAppUrl,
  isTauriRuntime,
  isTouchDevice,
} from "./utils/runtime";

const LANGUAGES = [
  { code: "ja", label: "🇯🇵 Japanese" },
  { code: "en", label: "🇬🇧 English" },
  { code: "ne", label: "🇳🇵 नेपाली" },
  { code: "hi", label: "🇮🇳 हिन्दी" },
  { code: "vi", label: "🇻🇳 Tiếng Việt" },
  { code: "id", label: "🇮🇩 Bahasa Indonesia" },
  { code: "ko", label: "🇰🇷 한국어" },
  { code: "zh-CN", label: "🇨🇳 简体中文" },
  { code: "zh-TW", label: "🇹🇼 繁體中文" },
  { code: "tl", label: "🇵🇭 Filipino" },
  { code: "ta", label: "🇱🇰 தமிழ்" },
  { code: "si", label: "🇱🇰 සිංහල" },
  { code: "my", label: "🇲🇲 မြန်မာ" },
];

function formatLanguageLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  const normalized = code.toLowerCase();
  const matched = LANGUAGES.find(
    (l) => l.code.toLowerCase() === normalized
  );
  return matched ? matched.label : code;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function fallbackCopyText(text: string): boolean {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.top = "0";
  textArea.style.left = "-9999px";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  textArea.setSelectionRange(0, text.length);

  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(textArea);
  return ok;
}

function App() {
  const isTauri = isTauriRuntime();
  const isTouch = isTouchDevice();

  // --- 状態管理 ---
  const [inputText, setInputText] = useState("");
  const [outputText, setOutputText] = useState("");
  const [sourceLang, setSourceLang] = useState("");
  const [targetLang, setTargetLang] = useState("ja");
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [googleApiUrl, setGoogleApiUrl] = useState(
    DEFAULT_GOOGLE_TRANSLATE_URL
  );
  const [webApiBaseUrl, setWebApiBaseUrl] = useState("");
  const [gasApiToken, setGasApiToken] = useState("");
  const [showKeyboard, setShowKeyboard] = useState(true);
  const [keyboardLayout, setKeyboardLayout] = useState("en");
  const [kbInitKey, setKbInitKey] = useState(0);
  const [ttsVoice, setTtsVoice] = useState<TtsVoice>("misa");
  const [webTtsMode, setWebTtsMode] = useState<WebTtsMode>("browser");
  const [cloudTtsVoice, setCloudTtsVoice] =
    useState<CloudTtsVoice>("ja-JP-Neural2-B");
  const [cloudTtsEnabled, setCloudTtsEnabled] = useState(false);
  const [serverUserEmail, setServerUserEmail] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => !isTauri && typeof navigator !== "undefined" && !navigator.onLine
  );

  const [isTranslating, setIsTranslating] = useState(false);
  const [hasPendingInput, setHasPendingInput] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // API設定モーダル
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [apiUrlInput, setApiUrlInput] = useState("");
  const [gasApiTokenDraft, setGasApiTokenDraft] = useState("");
  const [apiUrlError, setApiUrlError] = useState<string | null>(null);
  const [isTestingEndpoint, setIsTestingEndpoint] = useState(false);
  const [endpointTestResult, setEndpointTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [webTtsModeDraft, setWebTtsModeDraft] = useState<WebTtsMode>("browser");
  const [cloudTtsVoiceDraft, setCloudTtsVoiceDraft] =
    useState<CloudTtsVoice>("ja-JP-Neural2-B");

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const virtualKbRef = useRef<VirtualKeyboardHandle>(null);
  const inputTextRef = useRef("");
  const cursorPosRef = useRef({ start: 0, end: 0 });
  const requestIdRef = useRef(0);
  const ttsRequestIdRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // --- 音声再生停止・解放 ---
  const stopSpeech = useCallback(() => {
    ttsRequestIdRef.current += 1;
    if (!isTauri) {
      stopBrowserTts();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsSynthesizing(false);
    setIsSpeaking(false);
  }, [isTauri]);

  // --- 初期化 ---
  useEffect(() => {
    let active = true;
    loadSettings().then((settings) => {
      if (!active) return;
      setGoogleApiUrl(settings.googleApiUrl);
      setWebApiBaseUrl(settings.webApiBaseUrl);
      setGasApiToken(settings.gasApiToken);
      setTargetLang(settings.targetLang);
      setSourceLang(settings.sourceLang);
      setKeyboardLayout(settings.keyboardLayout);
      setShowKeyboard(settings.showKeyboard);
      setTtsVoice(settings.ttsVoice);
      setWebTtsMode(settings.webTtsMode);
      setCloudTtsVoice(settings.cloudTtsVoice);
      setKbInitKey((v) => v + 1);

      if (!isTauri) {
        const effectiveBase =
          settings.webApiBaseUrl || getDefaultWebApiBaseUrl();
        fetchServerConfig(effectiveBase).then((cfg) => {
          if (!active) return;
          setCloudTtsEnabled(cfg.cloudTtsEnabled);
          setServerUserEmail(cfg.userEmail ?? null);
        });
      }
    });

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    if (!isTauri) {
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      active = false;
      if (!isTauri) {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      stopSpeech();
    };
  }, [isTauri, stopSpeech]);

  // --- 入力テキストの同期更新 ---
  const updateInputState = useCallback(
    (newText: string, newCursorPos?: number) => {
      inputTextRef.current = newText;
      if (newCursorPos !== undefined) {
        cursorPosRef.current = { start: newCursorPos, end: newCursorPos };
      }
      setInputText(newText);

      if (newCursorPos !== undefined) {
        window.setTimeout(() => {
          const textarea = inputRef.current;
          if (textarea) {
            textarea.focus();
            textarea.setSelectionRange(newCursorPos, newCursorPos);
          }
        }, 0);
      }
    },
    []
  );

  // --- 仮想キーボードからの入力（文字列一括挿入） ---
  const insertTextAtCursor = useCallback(
    (text: string) => {
      const textarea = inputRef.current;
      const prevText = inputTextRef.current;
      const isDomSynced = textarea ? textarea.value === prevText : false;
      const start =
        isDomSynced && textarea
          ? (textarea.selectionStart ?? prevText.length)
          : cursorPosRef.current.start;
      const end =
        isDomSynced && textarea
          ? (textarea.selectionEnd ?? prevText.length)
          : cursorPosRef.current.end;

      let before: string;
      if (/[\u0D80-\u0DFF]/.test(text)) {
        const { replaceCount, text: normalizedText } = applySinhalaKey(
          prevText.slice(0, start),
          text
        );
        before = prevText.slice(0, start - replaceCount) + normalizedText;
      } else if (/[\u1000-\u109F]/.test(text)) {
        const { replaceCount, text: normalizedText } = applyMyanmarKey(
          prevText.slice(0, start),
          text
        );
        before = prevText.slice(0, start - replaceCount) + normalizedText;
      } else {
        before = prevText.slice(0, start) + text;
        if (/[\u0300-\u036f]/.test(text)) {
          before = before.normalize("NFC");
        }
      }

      const newText = before + prevText.slice(end);
      const newCursorPos = before.length;
      updateInputState(newText, newCursorPos);
    },
    [updateInputState]
  );

  const handleKbInput = useCallback(
    (text: string) => {
      insertTextAtCursor(text);
    },
    [insertTextAtCursor]
  );

  const handleKbBackspace = useCallback(() => {
    const textarea = inputRef.current;
    const prevText = inputTextRef.current;
    const isDomSynced = textarea ? textarea.value === prevText : false;
    const start =
      isDomSynced && textarea
        ? (textarea.selectionStart ?? prevText.length)
        : cursorPosRef.current.start;
    const end =
      isDomSynced && textarea
        ? (textarea.selectionEnd ?? prevText.length)
        : cursorPosRef.current.end;

    if (start === end && start > 0) {
      const before = prevText.slice(0, start);
      const deleteLen = /[\u1000-\u109F]/.test(before.slice(-1))
        ? calcMyanmarBackspaceLength(before)
        : calcSinhalaBackspaceLength(before);
      const newStart = start - deleteLen;
      const newText = prevText.slice(0, newStart) + prevText.slice(end);
      updateInputState(newText, newStart);
    } else if (start !== end) {
      const newText = prevText.slice(0, start) + prevText.slice(end);
      updateInputState(newText, start);
    }
  }, [updateInputState]);

  const handleKbEnter = useCallback(() => {
    insertTextAtCursor("\n");
  }, [insertTextAtCursor]);

  // --- 翻訳実行 ---
  const defaultWebApiBaseUrl = getDefaultWebApiBaseUrl();
  const defaultGasApiToken = getDefaultGasApiToken();
  const effectiveWebApiBaseUrl = webApiBaseUrl || defaultWebApiBaseUrl;
  const effectiveGasApiToken = gasApiToken || defaultGasApiToken;

  const handleTranslate = useCallback(async () => {
    if (isTranslating) return;

    const flushed = virtualKbRef.current?.flush() || "";
    if (flushed) {
      insertTextAtCursor(flushed);
    }

    const textToTranslate = inputTextRef.current;
    if (!textToTranslate.trim()) return;

    stopSpeech();
    const currentReqId = ++requestIdRef.current;
    setError("");
    setIsTranslating(true);
    setOutputText("");
    setDetectedLang(null);

    try {
      const result = await translateWithGoogle(
        textToTranslate,
        sourceLang,
        targetLang,
        isTauri ? googleApiUrl : effectiveWebApiBaseUrl,
        !isTauri ? { gasToken: effectiveGasApiToken } : undefined
      );
      if (currentReqId !== requestIdRef.current) return;
      setOutputText(result.text);
      setDetectedLang(
        sourceLang === "" ? (result.detected_lang ?? null) : null
      );
    } catch (err: unknown) {
      if (currentReqId !== requestIdRef.current) return;
      const errString = err instanceof Error ? err.message : String(err);
      setError(errString);
    } finally {
      if (currentReqId === requestIdRef.current) {
        setIsTranslating(false);
      }
    }
  }, [
    isTranslating,
    insertTextAtCursor,
    stopSpeech,
    sourceLang,
    targetLang,
    isTauri,
    googleApiUrl,
    effectiveWebApiBaseUrl,
    effectiveGasApiToken,
  ]);

  // --- 日本語音声読み上げ ---
  const playAudioBase64 = useCallback(
    async (base64: string, mimeType: string, reqId: number) => {
      const blob = base64ToBlob(base64, mimeType);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);

      audioUrlRef.current = url;
      audioRef.current = audio;

      audio.onended = () => {
        if (reqId === ttsRequestIdRef.current) {
          stopSpeech();
        }
      };
      audio.onerror = () => {
        if (reqId === ttsRequestIdRef.current) {
          stopSpeech();
          setError("音声の再生に失敗しました。");
        }
      };

      setIsSynthesizing(false);
      setIsSpeaking(true);
      await audio.play();
    },
    [stopSpeech]
  );

  const handleSpeak = useCallback(async () => {
    if (isSpeaking || isSynthesizing) {
      stopSpeech();
      return;
    }
    if (targetLang !== "ja" || !outputText.trim()) return;

    stopSpeech();
    const reqId = ++ttsRequestIdRef.current;
    setError("");

    // Web/PWA で端末標準音声を使う場合は iOS Safari のジェスチャ制約のため同期呼び出し
    const useBrowserTts =
      !isTauri && (!cloudTtsEnabled || webTtsMode === "browser");
    if (useBrowserTts) {
      setIsSpeaking(true);
      speakWithBrowserTts(outputText, {
        onEnd: () => {
          if (reqId === ttsRequestIdRef.current) {
            stopSpeech();
          }
        },
        onError: (msg) => {
          if (reqId === ttsRequestIdRef.current) {
            stopSpeech();
            setError(msg);
          }
        },
      });
      return;
    }

    setIsSynthesizing(true);
    try {
      if (isTauri) {
        const wavBase64 = await synthesizeJapaneseSpeech(outputText, ttsVoice);
        if (reqId !== ttsRequestIdRef.current) return;
        await playAudioBase64(wavBase64, "audio/wav", reqId);
      } else {
        const { audioBase64, mimeType } = await synthesizeWithCloudTts(
          outputText,
          cloudTtsVoice,
          effectiveWebApiBaseUrl
        );
        if (reqId !== ttsRequestIdRef.current) return;
        await playAudioBase64(audioBase64, mimeType, reqId);
      }
    } catch (err: unknown) {
      if (reqId !== ttsRequestIdRef.current) return;
      stopSpeech();
      const errString = err instanceof Error ? err.message : String(err);
      setError(errString);
    }
  }, [
    isSpeaking,
    isSynthesizing,
    targetLang,
    outputText,
    stopSpeech,
    isTauri,
    cloudTtsEnabled,
    webTtsMode,
    ttsVoice,
    cloudTtsVoice,
    effectiveWebApiBaseUrl,
    playAudioBase64,
  ]);

  // --- 言語設定・キーボード連動 ---
  const handleSourceLangChange = useCallback((langCode: string) => {
    setSourceLang(langCode);
    setDetectedLang(null);
    saveSettings({ sourceLang: langCode }).catch(() => {});
  }, []);

  const handleTargetLangChange = useCallback(
    (langCode: string) => {
      stopSpeech();
      setTargetLang(langCode);
      saveSettings({ targetLang: langCode }).catch(() => {});
    },
    [stopSpeech]
  );

  const handleTtsVoiceChange = useCallback(
    (voice: TtsVoice) => {
      stopSpeech();
      setTtsVoice(voice);
      saveSettings({ ttsVoice: voice }).catch(() => {});
    },
    [stopSpeech]
  );

  const handleCloudTtsVoiceChange = useCallback(
    (voice: CloudTtsVoice) => {
      stopSpeech();
      setCloudTtsVoice(voice);
      saveSettings({ cloudTtsVoice: voice }).catch(() => {});
    },
    [stopSpeech]
  );

  const handleKbLanguageChange = useCallback(
    (langCode: string, layoutKey: string) => {
      setSourceLang(langCode);
      setKeyboardLayout(layoutKey);
      setDetectedLang(null);
      saveSettings({ sourceLang: langCode, keyboardLayout: layoutKey }).catch(
        () => {}
      );
    },
    []
  );

  const handleToggleKeyboard = useCallback(() => {
    if (showKeyboard) {
      const flushed = virtualKbRef.current?.flush() || "";
      if (flushed) {
        insertTextAtCursor(flushed);
      }
      setHasPendingInput(false);
    }
    const next = !showKeyboard;
    setShowKeyboard(next);
    saveSettings({ showKeyboard: next }).catch(() => {});
  }, [showKeyboard, insertTextAtCursor]);

  // --- 入力クリア ---
  const handleClear = useCallback(() => {
    stopSpeech();
    virtualKbRef.current?.clear();
    setHasPendingInput(false);
    inputTextRef.current = "";
    cursorPosRef.current = { start: 0, end: 0 };
    setInputText("");
    setOutputText("");
    setDetectedLang(null);
    setError("");
    inputRef.current?.focus();
  }, [stopSpeech]);

  // --- API設定モーダル ---
  const handleOpenSettings = useCallback(() => {
    setApiUrlInput(isTauri ? googleApiUrl : webApiBaseUrl);
    setGasApiTokenDraft(gasApiToken);
    setWebTtsModeDraft(webTtsMode);
    setCloudTtsVoiceDraft(cloudTtsVoice);
    setApiUrlError(null);
    setEndpointTestResult(null);
    setIsTestingEndpoint(false);
    setShowSettingsModal(true);
  }, [
    isTauri,
    googleApiUrl,
    webApiBaseUrl,
    gasApiToken,
    webTtsMode,
    cloudTtsVoice,
  ]);

  const handleTestEndpoint = useCallback(async () => {
    const validationError = validateApiUrl(apiUrlInput);
    if (validationError) {
      setApiUrlError(validationError);
      setEndpointTestResult(null);
      return;
    }

    const targetUrl = apiUrlInput.trim() || defaultWebApiBaseUrl;
    setApiUrlError(null);
    setIsTestingEndpoint(true);
    setEndpointTestResult(null);

    try {
      const result = await testWebTranslationEndpoint(targetUrl);
      setEndpointTestResult({ ok: result.ok, message: result.message });
    } finally {
      setIsTestingEndpoint(false);
    }
  }, [apiUrlInput, defaultWebApiBaseUrl]);

  const handleSaveSettings = useCallback(async () => {
    const validationError = validateApiUrl(apiUrlInput);
    if (validationError) {
      setApiUrlError(validationError);
      return;
    }

    if (isTauri) {
      const normalized =
        apiUrlInput.trim() || DEFAULT_GOOGLE_TRANSLATE_URL;
      try {
        await saveSettings({ googleApiUrl: normalized });
        setGoogleApiUrl(normalized);
        setApiUrlError(null);
        setShowSettingsModal(false);
      } catch {
        setApiUrlError("設定の保存に失敗しました。");
      }
      return;
    }

    const normalizedBase = apiUrlInput.trim().replace(/\/+$/, "");
    const normalizedToken = gasApiTokenDraft.trim();
    try {
      await saveSettings({
        webApiBaseUrl: normalizedBase,
        gasApiToken: normalizedToken,
        webTtsMode: webTtsModeDraft,
        cloudTtsVoice: cloudTtsVoiceDraft,
      });
      setWebApiBaseUrl(normalizedBase);
      setGasApiToken(normalizedToken);
      setWebTtsMode(webTtsModeDraft);
      setCloudTtsVoice(cloudTtsVoiceDraft);
      setApiUrlError(null);
      setShowSettingsModal(false);

      const cfg = await fetchServerConfig(
        normalizedBase || defaultWebApiBaseUrl
      );
      setCloudTtsEnabled(cfg.cloudTtsEnabled);
      setServerUserEmail(cfg.userEmail ?? null);
    } catch {
      setApiUrlError("設定の保存に失敗しました。");
    }
  }, [
    apiUrlInput,
    gasApiTokenDraft,
    isTauri,
    webTtsModeDraft,
    cloudTtsVoiceDraft,
    defaultWebApiBaseUrl,
  ]);

  // --- コピー（iOS Safari フォールバック付き） ---
  const handleCopy = useCallback(async () => {
    if (!outputText) return;
    let success = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(outputText);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success) {
      success = fallbackCopyText(outputText);
    }

    if (success) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } else {
      setError("クリップボードへのコピーに失敗しました。出力欄から手動で選択コピーしてください。");
    }
  }, [outputText]);

  // --- Ctrl+Enter で翻訳 ---
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleTranslate();
      }
    },
    [handleTranslate]
  );

  const detectedLabel = formatLanguageLabel(detectedLang);
  const canUseWebBrowserTts = isBrowserSpeechSupported();
  const showWebSpeechControls =
    !isTauri && (cloudTtsEnabled || canUseWebBrowserTts);
  const draftEffectiveWebUrl = apiUrlInput.trim() || defaultWebApiBaseUrl;
  const isDraftGasMode = isGasWebAppUrl(draftEffectiveWebUrl);

  return (
    <div className="fade-in app-wrapper">
      {/* ===== ヘッダー ===== */}
      <header className="app-header">
        <div className="app-logo">
          <span className="app-logo-icon">🌐</span>
          <span>MultiLang Translator</span>
          <span className="app-version">v4.0.0</span>
        </div>

        <div className="header-controls">
          {/* 言語設定 */}
          <div className="lang-group">
            <select
              className="lang-select"
              title="翻訳元言語"
              value={sourceLang}
              onChange={(e) => handleSourceLangChange(e.target.value)}
            >
              <option value="">🔍 自動検出 (Auto)</option>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <span className="lang-arrow">→</span>
            <select
              className="lang-select"
              title="翻訳先言語"
              value={targetLang}
              onChange={(e) => handleTargetLangChange(e.target.value)}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          {/* 仮想キーボード表示切替 */}
          <button
            type="button"
            className={`settings-btn ${showKeyboard ? "active" : ""}`}
            onClick={handleToggleKeyboard}
            title={
              showKeyboard
                ? isTouch
                  ? "画面キーボードを閉じてOSキーボード/音声入力を使う"
                  : "仮想キーボードを隠す"
                : "仮想キーボードを表示"
            }
          >
            ⌨️
          </button>

          {/* 翻訳API設定 */}
          <button
            type="button"
            className="settings-btn"
            onClick={handleOpenSettings}
            title="翻訳 API・音声設定"
          >
            ⚙️
          </button>
        </div>
      </header>

      {!isTauri && isOffline && (
        <div className="offline-banner">
          📡 オフライン状態です。仮想キーボードでの入力や翻訳結果のコピーは利用できますが、翻訳実行にはネットワーク接続が必要です。
        </div>
      )}

      {/* ===== メインコンテンツ ===== */}
      <main className="app-main">
        {/* 入力ペイン */}
        <div className="pane pane-input">
          <div className="pane-header">
            <div className="pane-label">入力テキスト</div>
            <button
              type="button"
              className="translate-btn"
              onClick={handleTranslate}
              disabled={(!inputText.trim() && !hasPendingInput) || isTranslating}
            >
              {isTranslating ? "翻訳中..." : "翻訳する"}
            </button>
          </div>
          <textarea
            ref={inputRef}
            className="text-area"
            inputMode={showKeyboard && isTouch ? "none" : "text"}
            value={inputText}
            onChange={(e) => {
              inputTextRef.current = e.target.value;
              cursorPosRef.current = {
                start: e.target.selectionStart ?? e.target.value.length,
                end: e.target.selectionEnd ?? e.target.value.length,
              };
              setInputText(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isTouch
                ? "下の画面キーボードで多言語入力、または右上の⌨️ボタンでiPad/iPhone標準キーボード・音声入力に切り替えられます。"
                : "Type here or use the virtual keyboard below ⌨️\n🇬🇧 Physical keyboard and on-screen keyboard are both supported\n――――――――――――――――――――――――――\n🇮🇳 भौतिक कीबोर्ड और स्क्रीन कीबोर्ड दोनों समर्थित हैं\n🇳🇵 भौतिक किबोर्ड र स्क्रिन किबोर्ड दुवै समर्थित छन्\n🇻🇳 Hỗ trợ cả bàn phím vật lý và bàn phím ảo trên màn hình\n🇮🇩 Keyboard fisik dan keyboard layar keduanya didukung\n🇰🇷 물리 키보드와 화면 키보드 모두 지원됩니다\n🇨🇳 支持物理键盘和屏幕键盘\n🇵🇭 Suportado ang pisikal na keyboard at on-screen keyboard\n🇱🇰 இயற்பியல் விசைப்பலகை மற்றும் திரை விசைப்பலகை இரண்டும் ஆதரிக்கப்படுகின்றன\n🇱🇰 භෞතික යතුරුපුවරුව සහ තිර යතුරුපුවරුව දෙකම සහාය දක්වයි\n🇲🇲 ရုပ်ပိုင်းဆိုင်ရာကီးဘုတ်နှင့် မျက်နှာပြင်ကီးဘုတ် နှစ်မျိုးလုံးကို ပံ့ပိုးထားပါသည်\n🇯🇵 物理キーボード・スクリーンキーボード両方に対応 (Ctrl+Enter で翻訳)"
            }
          />
          <div className="input-controls">
            {inputText && (
              <button
                type="button"
                className="control-btn clear-btn"
                onClick={handleClear}
              >
                🗑️ クリア
              </button>
            )}
            {isTouch && (
              <button
                type="button"
                className={`control-btn ${!showKeyboard ? "active" : ""}`}
                onClick={handleToggleKeyboard}
              >
                {showKeyboard ? "📱 OS入力へ切替" : "⌨️ 画面キーボード表示"}
              </button>
            )}
            <span className="char-count">
              {inputText.length > 0 && `${inputText.length} 文字`}
            </span>
          </div>
          {(targetLang === "si" || sourceLang === "si") && (
            <div className="sinhala-info">
              <span>
                💡 シンハラ語は結合文字（්‍ර / ්‍ය / 複合母音）およびローマ字入力「Singlish」に対応しています（例: kohomada → කොහොමද, shri lankaa → ශ්‍රී ලංකා）。
              </span>
              {(!showKeyboard || keyboardLayout !== "si-singlish") && (
                <button
                  type="button"
                  className="sinhala-info-btn"
                  onClick={() => {
                    const flushed = virtualKbRef.current?.flush() || "";
                    if (flushed) {
                      insertTextAtCursor(flushed);
                    }
                    setHasPendingInput(false);
                    setShowKeyboard(true);
                    setKeyboardLayout("si-singlish");
                    setSourceLang("si");
                    setKbInitKey((v) => v + 1);
                    saveSettings({
                      showKeyboard: true,
                      keyboardLayout: "si-singlish",
                      sourceLang: "si",
                    }).catch(() => {});
                    inputRef.current?.focus();
                  }}
                >
                  Singlish で入力
                </button>
              )}
            </div>
          )}
        </div>

        {/* 出力ペイン */}
        <div className="pane">
          <div className="pane-header">
            <div className="pane-label">
              翻訳結果（
              {LANGUAGES.find((l) => l.code === targetLang)?.label || "Japanese"}
              ）
            </div>
            {detectedLabel && (
              <span className="detected-lang-badge">
                検出: {detectedLabel}
              </span>
            )}
          </div>
          <div className="pane-output-wrapper">
            <textarea
              className="text-area output"
              value={outputText}
              readOnly
              placeholder={
                "翻訳結果がここに表示されます\nThe translation result will appear here."
              }
            />
            {isTranslating && (
              <div className="spinner-overlay">
                <div className="spinner" />
                <span className="spinner-text">
                  Google翻訳に問い合わせ中...
                </span>
              </div>
            )}
          </div>
          {error && (
            <div className="error-message">
              <span className="error-icon">⚠️</span>
              <span>{error}</span>
            </div>
          )}
          <div className="output-controls">
            {outputText && (
              <>
                <button
                  type="button"
                  className="control-btn"
                  onClick={handleCopy}
                >
                  {copied ? "✅ コピー済み" : "📋 コピー"}
                </button>
                {targetLang === "ja" && isTauri && (
                  <div className="tts-controls">
                    <select
                      className="tts-voice-select"
                      title="日本語音声の話者を選択"
                      value={ttsVoice}
                      disabled={isSynthesizing || isSpeaking}
                      onChange={(e) =>
                        handleTtsVoiceChange(e.target.value as TtsVoice)
                      }
                    >
                      <option value="misa">Misa</option>
                      <option value="mikasa">Mikasa</option>
                    </select>
                    <button
                      type="button"
                      className={`control-btn tts-btn ${
                        isSpeaking || isSynthesizing ? "active" : ""
                      }`}
                      onClick={handleSpeak}
                      title="Voice by Underdog Woof (非商用利用限定)"
                    >
                      {isSynthesizing
                        ? "⏳ 音声生成中..."
                        : isSpeaking
                          ? "⏹️ 停止"
                          : "🔊 読み上げ"}
                    </button>
                  </div>
                )}
                {targetLang === "ja" && !isTauri && showWebSpeechControls && (
                  <div className="tts-controls">
                    {cloudTtsEnabled && webTtsMode === "cloud" && (
                      <select
                        className="tts-voice-select"
                        title="Cloud TTS 話者を選択"
                        value={cloudTtsVoice}
                        disabled={isSynthesizing || isSpeaking}
                        onChange={(e) =>
                          handleCloudTtsVoiceChange(
                            e.target.value as CloudTtsVoice
                          )
                        }
                      >
                        <option value="ja-JP-Neural2-B">Neural2 女性</option>
                        <option value="ja-JP-Neural2-C">Neural2 男性</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className={`control-btn tts-btn ${
                        isSpeaking || isSynthesizing ? "active" : ""
                      }`}
                      onClick={handleSpeak}
                    >
                      {isSynthesizing
                        ? "⏳ 音声生成中..."
                        : isSpeaking
                          ? "⏹️ 停止"
                          : "🔊 読み上げ"}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="control-btn clear-btn"
                  onClick={() => {
                    stopSpeech();
                    setOutputText("");
                    setDetectedLang(null);
                    setError("");
                  }}
                >
                  🗑️ クリア
                </button>
              </>
            )}
            <span className="char-count">
              {outputText.length > 0 && `${outputText.length} 文字`}
            </span>
          </div>
          {isTauri && targetLang === "ja" && (
            <div className="tts-credit">
              Voice by Underdog Woof (Conway Research) — Non-Commercial License 1.0
            </div>
          )}
        </div>
      </main>

      {/* ===== 仮想キーボード ===== */}
      {showKeyboard && (
        <VirtualKeyboard
          key={kbInitKey}
          ref={virtualKbRef}
          inputRef={inputRef}
          initialLayout={keyboardLayout}
          onInput={handleKbInput}
          onBackspace={handleKbBackspace}
          onEnter={handleKbEnter}
          onLanguageChange={handleKbLanguageChange}
          onPendingChange={setHasPendingInput}
        />
      )}

      {/* ===== API・音声設定モーダル ===== */}
      {showSettingsModal && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSettingsModal(false);
          }}
        >
          <div
            className="modal"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setShowSettingsModal(false);
              }
            }}
          >
            {isTauri ? (
              <>
                <h3>⚙️ Google翻訳 API 設定</h3>
                <label className="modal-label" htmlFor="google-api-url-input">
                  API エンドポイント URL
                </label>
                <input
                  id="google-api-url-input"
                  className="modal-input"
                  type="url"
                  autoFocus
                  value={apiUrlInput}
                  onChange={(e) => {
                    setApiUrlInput(e.target.value);
                    if (apiUrlError) setApiUrlError(null);
                  }}
                  placeholder={DEFAULT_GOOGLE_TRANSLATE_URL}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveSettings();
                  }}
                />
                {apiUrlError && (
                  <div className="modal-error">⚠️ {apiUrlError}</div>
                )}
                <p className="modal-hint">
                  将来 Google 翻訳のエンドポイントが変更された場合やプロキシ経由で利用する場合に変更できます。空欄で保存するとデフォルトに戻ります。
                  <br />
                  デフォルト: <code>{DEFAULT_GOOGLE_TRANSLATE_URL}</code>
                </p>
                <p className="modal-hint">
                  日本語音声読み上げ: Voice by Underdog Woof (Conway Research) — Non-Commercial License 1.0（個人・研究・非営利利用のみ無料、商用利用は別途ライセンス要）
                </p>
              </>
            ) : (
              <>
                <h3>⚙️ PWA・翻訳バックエンド設定</h3>
                {serverUserEmail && (
                  <p className="modal-user-badge">
                    🔐 ログイン中: <strong>{serverUserEmail}</strong>
                  </p>
                )}
                <label className="modal-label" htmlFor="web-api-base-input">
                  翻訳バックエンド / GAS ウェブアプリ URL
                </label>
                <div className="modal-input-row">
                  <input
                    id="web-api-base-input"
                    className="modal-input"
                    type="url"
                    autoFocus
                    value={apiUrlInput}
                    onChange={(e) => {
                      setApiUrlInput(e.target.value);
                      if (apiUrlError) setApiUrlError(null);
                      if (endpointTestResult) setEndpointTestResult(null);
                    }}
                    placeholder={
                      defaultWebApiBaseUrl ||
                      "https://script.google.com/macros/s/.../exec（空欄時は同一オリジン /api）"
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveSettings();
                    }}
                  />
                  <button
                    type="button"
                    className="modal-btn modal-btn-test"
                    onClick={handleTestEndpoint}
                    disabled={isTestingEndpoint}
                  >
                    {isTestingEndpoint ? "確認中..." : "🔍 接続テスト"}
                  </button>
                </div>
                {apiUrlError && (
                  <div className="modal-error">⚠️ {apiUrlError}</div>
                )}
                {endpointTestResult && (
                  <div
                    className={`modal-test-result ${
                      endpointTestResult.ok ? "ok" : "err"
                    }`}
                  >
                    {endpointTestResult.ok ? "✅" : "⚠️"}{" "}
                    {endpointTestResult.message}
                  </div>
                )}
                {defaultWebApiBaseUrl && !apiUrlInput.trim() && (
                  <p className="modal-hint">
                    ビルド時の既定バックエンド URL を使用中:{" "}
                    <code>{defaultWebApiBaseUrl}</code>
                  </p>
                )}
                {isDraftGasMode ? (
                  <div className="modal-section">
                    <div className="modal-mode-badge">
                      ⚡ GAS 翻訳プロキシモードとして動作します
                    </div>
                    <label className="modal-label" htmlFor="gas-token-input">
                      共有トークン（GAS 側で API_TOKEN を設定した場合のみ）
                    </label>
                    <input
                      id="gas-token-input"
                      className="modal-input"
                      type="password"
                      value={gasApiTokenDraft}
                      onChange={(e) => setGasApiTokenDraft(e.target.value)}
                      placeholder={
                        defaultGasApiToken
                          ? "ビルド時トークンを使用中（上書きする場合のみ入力）"
                          : "未設定の場合は空欄"
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveSettings();
                      }}
                    />
                  </div>
                ) : (
                  <p className="modal-hint">
                    GitHub Pages で利用する場合は GAS ウェブアプリの URL（
                    <code>https://script.google.com/macros/s/.../exec</code>
                    ）を入力してください。Cloud Run / Firebase 構成では空欄のまま同一オリジン（
                    <code>/api</code>）を使用します。
                  </p>
                )}

                <div className="modal-section">
                  <span className="modal-label">日本語音声読み上げ方式</span>
                  <div className="modal-radio-group">
                    <label className="modal-radio">
                      <input
                        type="radio"
                        name="web-tts-mode"
                        checked={webTtsModeDraft === "browser"}
                        onChange={() => setWebTtsModeDraft("browser")}
                      />
                      <span>端末標準音声（無料・iPad/iPhone内蔵）</span>
                    </label>
                    <label
                      className={`modal-radio ${
                        !cloudTtsEnabled ? "disabled" : ""
                      }`}
                    >
                      <input
                        type="radio"
                        name="web-tts-mode"
                        disabled={!cloudTtsEnabled}
                        checked={webTtsModeDraft === "cloud"}
                        onChange={() => setWebTtsModeDraft("cloud")}
                      />
                      <span>
                        Google Cloud Text-to-Speech
                        {!cloudTtsEnabled && "（サーバー側未有効）"}
                      </span>
                    </label>
                  </div>

                  {cloudTtsEnabled && webTtsModeDraft === "cloud" && (
                    <div className="modal-sub-field">
                      <label
                        className="modal-label"
                        htmlFor="cloud-tts-voice-select"
                      >
                        Cloud TTS 話者
                      </label>
                      <select
                        id="cloud-tts-voice-select"
                        className="lang-select"
                        value={cloudTtsVoiceDraft}
                        onChange={(e) =>
                          setCloudTtsVoiceDraft(
                            e.target.value as CloudTtsVoice
                          )
                        }
                      >
                        <option value="ja-JP-Neural2-B">
                          ja-JP-Neural2-B（女性）
                        </option>
                        <option value="ja-JP-Neural2-C">
                          ja-JP-Neural2-C（男性）
                        </option>
                      </select>
                    </div>
                  )}
                </div>

                <p className="modal-hint">
                  📱 <strong>iPad / iPhone にアプリ追加:</strong> Safari の「共有」ボタン →「ホーム画面に追加」を選ぶと全画面アプリとして起動できます。
                </p>
              </>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn modal-btn-reset"
                onClick={() => {
                  setApiUrlInput(isTauri ? DEFAULT_GOOGLE_TRANSLATE_URL : "");
                  if (!isTauri) {
                    setGasApiTokenDraft("");
                    setWebTtsModeDraft("browser");
                    setCloudTtsVoiceDraft("ja-JP-Neural2-B");
                  }
                  setApiUrlError(null);
                  setEndpointTestResult(null);
                }}
              >
                {isTauri ? "デフォルトに戻す" : "既定に戻す"}
              </button>
              <button
                type="button"
                className="modal-btn modal-btn-cancel"
                onClick={() => setShowSettingsModal(false)}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="modal-btn modal-btn-save"
                onClick={handleSaveSettings}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
