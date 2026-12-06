import { useState, useRef, useEffect, useCallback, useImperativeHandle } from "react";
import Keyboard from "react-simple-keyboard";
import "simple-keyboard/build/css/index.css";
import { HangulComposer } from "../utils/hangulComposer";
import { PINYIN_DICT } from "../utils/pinyinDict";
import {
    CONJUNCT_JOIN,
    RAKARANSAYA,
    YANSAYA,
    convertSinglish,
} from "../utils/sinhalaComposer";

export interface VirtualKeyboardHandle {
    flush: () => string;
    clear: () => void;
}

interface VirtualKeyboardProps {
    ref?: React.Ref<VirtualKeyboardHandle>;
    inputRef: React.RefObject<HTMLTextAreaElement | null>;
    initialLayout?: string;
    onInput: (text: string) => void;
    onBackspace: () => void;
    onEnter: () => void;
    onLanguageChange?: (langCode: string, layoutKey: string) => void;
    onPendingChange?: (hasPending: boolean) => void;
}

// レイアウト→翻訳言語コードのマッピング
const LAYOUT_TO_LANG: Record<string, string> = {
    en: "en",
    ne: "ne",
    hi: "hi",
    vi: "vi",
    id: "id",
    ko: "ko",
    tl: "tl",
    ta: "ta",
    si: "si",
    "si-singlish": "si",
    my: "my",
    "zh-pinyin": "zh-CN",
    "ja-romaji": "ja",
};

const QWERTY_DEFAULT = [
    "` 1 2 3 4 5 6 7 8 9 0 - = {bksp}",
    "{tab} q w e r t y u i o p [ ] \\",
    "a s d f g h j k l ; ' {enter}",
    "{shift} z x c v b n m , . / {shift}",
    "{space}",
];

const QWERTY_SHIFT = [
    "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
    "{tab} Q W E R T Y U I O P { } |",
    'A S D F G H J K L : " {enter}',
    "{shift} Z X C V B N M < > ? {shift}",
    "{space}",
];

const PINYIN_KEYS = Object.keys(PINYIN_DICT);

// キーボード上の表示ラベル（実体キー文字列と表示を分けたいもの）
const KEY_DISPLAY: Record<string, string> = {
    "\u0300": "◌̀",
    "\u0309": "◌̉",
    "\u0303": "◌̃",
    "\u0301": "◌́",
    "\u0323": "◌̣",
    "{si_rak}": "්‍ර",
    "{si_yan}": "්‍ය",
    "{si_zwj}": "්+ZWJ",
    "\u1031": "◌ေ",
    "\u103B": "◌ျ",
    "\u103C": "◌ြ",
    "\u103D": "◌ွ",
    "\u103E": "◌ှ",
    "\u102D": "◌ိ",
    "\u102E": "◌ီ",
    "\u102F": "◌ု",
    "\u1030": "◌ူ",
    "\u102B": "◌ါ",
    "\u102C": "◌ာ",
    "\u1032": "◌ဲ",
    "\u1036": "◌ံ",
    "\u1037": "◌့",
    "\u1038": "◌း",
    "\u103A": "◌်",
    "\u1039": "◌္",
    "\u1035": "◌ဵ",
    "{bksp}": "⌫",
    "{enter}": "↵",
    "{shift}": "⇧",
    "{tab}": "⇥",
    "{space}": "Space",
};

// キーボードレイアウト定義（全レイアウトで5行構成・{shift}位置を統一）
const LAYOUTS: Record<string, { name: string; layout: Record<string, string[]> }> = {
    en: {
        name: "English",
        layout: {
            default: QWERTY_DEFAULT,
            shift: QWERTY_SHIFT,
        },
    },
    ne: {
        name: "नेपाली",
        layout: {
            default: [
                "। १ २ ३ ४ ५ ६ ७ ८ ९ ० - = {bksp}",
                "{tab} ट ड म ो े क त ा ि स र च \\",
                "अ ब ह ग द ज ल ् न प व {enter}",
                "{shift} ष य उ इ ए ं छ ु , . / {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
                "{tab} ठ ढ ँ ौ ै ख थ आ ई श ऋ ओ |",
                "औ भ ऊ घ ध झ ळ ू ण फ ः {enter}",
                "{shift} क्ष त्र ज्ञ ृ ऐ < > ? ऽ ॐ {shift}",
                "{space}",
            ],
        },
    },
    hi: {
        name: "हिन्दी",
        layout: {
            default: [
                "। १ २ ३ ४ ५ ६ ७ ८ ९ ० - = {bksp}",
                "{tab} ौ ै ा ी ू ब ह ग द ज ड ड़ \\",
                "ो े ् ि ु प र क त च ट {enter}",
                "{shift} ं म न व ल स य श , . / {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
                "{tab} औ ऐ आ ई ऊ भ ङ घ ध झ ढ ढ़ |",
                "ओ ए अ इ उ फ ख थ छ ठ ः {enter}",
                "{shift} ँ ण ष ज्ञ क्ष त्र श्र ऋ ? ृ ऑ {shift}",
                "{space}",
            ],
        },
    },
    vi: {
        name: "Tiếng Việt",
        layout: {
            default: [
                "` 1 2 3 4 5 6 7 8 9 0 - = {bksp}",
                "{tab} q w e r t y u i o p ư ơ đ",
                "a s d f g h j k l ă â {enter}",
                "{shift} z x c v b n m ê ô . {shift}",
                "{space}",
            ],
            shift: [
                "~ \u0300 \u0309 \u0303 \u0301 \u0323 ^ & * ( ) _ + {bksp}",
                "{tab} Q W E R T Y U I O P Ư Ơ Đ",
                "A S D F G H J K L Ă Â {enter}",
                "{shift} Z X C V B N M Ê Ô ? {shift}",
                "{space}",
            ],
        },
    },
    id: {
        name: "Indonesia",
        layout: {
            default: QWERTY_DEFAULT,
            shift: QWERTY_SHIFT,
        },
    },
    ko: {
        name: "한국어",
        layout: {
            default: [
                "` 1 2 3 4 5 6 7 8 9 0 - = {bksp}",
                "{tab} ㅂ ㅈ ㄷ ㄱ ㅅ ㅛ ㅕ ㅑ ㅐ ㅔ [ ] \\",
                "ㅁ ㄴ ㅇ ㄹ ㅎ ㅗ ㅓ ㅏ ㅣ ; ' {enter}",
                "{shift} ㅋ ㅌ ㅊ ㅍ ㅠ ㅜ ㅡ , . / {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
                "{tab} ㅃ ㅉ ㄸ ㄲ ㅆ ㅛ ㅕ ㅑ ㅒ ㅖ { } |",
                'ㅁ ㄴ ㅇ ㄹ ㅎ ㅗ ㅓ ㅏ ㅣ : " {enter}',
                "{shift} ㅋ ㅌ ㅊ ㅍ ㅠ ㅜ ㅡ < > ? {shift}",
                "{space}",
            ],
        },
    },
    "zh-pinyin": {
        name: "中文拼音",
        layout: {
            default: QWERTY_DEFAULT,
            shift: QWERTY_SHIFT,
        },
    },
    tl: {
        name: "Filipino",
        layout: {
            default: [
                "` 1 2 3 4 5 6 7 8 9 0 - = {bksp}",
                "{tab} q w e r t y u i o p ñ [ ] \\",
                "a s d f g h j k l ; ' {enter}",
                "{shift} z x c v b n m , . / {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
                "{tab} Q W E R T Y U I O P Ñ { } |",
                'A S D F G H J K L : " {enter}',
                "{shift} Z X C V B N M < > ? {shift}",
                "{space}",
            ],
        },
    },
    ta: {
        name: "தமிழ்",
        layout: {
            default: [
                "` 1 2 3 4 5 6 7 8 9 0 - = {bksp}",
                "{tab} அ ஆ இ ஈ உ ஊ எ ஏ ஐ ஒ ஓ ஔ ஃ",
                "க ங ச ஞ ட ண த ந ப ம ய {enter}",
                "{shift} ர ல வ ழ ள ற ன ஜ ஷ ஸ {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) _ + {bksp}",
                "{tab} ா ி ீ ு ூ ெ ே ை ொ ோ ௌ ் ஹ",
                "க் ங் ச் ஞ் ட் ண் த் ந் ப் ம் ய் {enter}",
                "{shift} ர் ல் வ் ழ் ள் ற் ன் ஶ க்ஷ , {shift}",
                "{space}",
            ],
        },
    },
    si: {
        name: "සිංහල",
        layout: {
            default: [
                "` 1 2 3 4 5 6 7 8 9 0 {si_rak} {si_yan} {bksp}",
                "{tab} ු ් ා ැ ි ෙ ො ෘ ී ූ ත ප ර",
                "අ ද ග හ ජ ක ල ස ය ට ඩ {enter}",
                "{shift} ං ච ව බ න ම ණ ෂ ෟ , {shift}",
                "{space}",
            ],
            shift: [
                "~ ! @ # $ % ^ & * ( ) {si_zwj} + {bksp}",
                "{tab} ඌ ඊ ආ ඇ ඉ ේ ෝ ෞ ෑ ඎ ථ ඵ ළ",
                "උ ධ ඝ ශ ඣ ඛ ඤ ඔ එ ඨ ඪ {enter}",
                "{shift} ඃ ඡ ෆ භ ඬ ඳ ඹ ඟ ඥ ෛ {shift}",
                "{space}",
            ],
        },
    },
    "si-singlish": {
        name: "Singlish (සිංහල)",
        layout: {
            default: QWERTY_DEFAULT,
            shift: QWERTY_SHIFT,
        },
    },
    my: {
        name: "မြန်မာ",
        layout: {
            default: [
                "ၐ ၁ ၂ ၃ ၄ ၅ ၆ ၇ ၈ ၉ ၀ - = {bksp}",
                "{tab} ဆ တ န မ အ ပ က င သ စ ဟ ဩ ၏",
                "ေ ျ ိ ် ါ ့ ြ ု ူ း ' {enter}",
                "{shift} ဖ ထ ခ လ ဘ ည ာ ၊ ။ / {shift}",
                "{space}",
            ],
            shift: [
                "ဎ ဍ ၒ ဋ ၓ ၔ ၕ ရ ဂ ( ) ဵ + {bksp}",
                "{tab} ဈ ဿ ဣ ၎ ဤ ၌ ဥ ၍ ဝ ဏ ဧ ဪ ၑ",
                'ဗ ှ ီ ္ ွ ံ ဲ ဒ ဓ : " {enter}',
                "{shift} ဇ ဌ ဃ ဠ ယ ဉ ဦ < > ? {shift}",
                "{space}",
            ],
        },
    },
    "ja-romaji": {
        name: "日本語ローマ字",
        layout: {
            default: QWERTY_DEFAULT,
            shift: QWERTY_SHIFT,
        },
    },
};

// ローマ字→ひらがな変換マッピング
const ROMAJI_TO_HIRAGANA: Record<string, string> = {
    a: "あ", i: "い", u: "う", e: "え", o: "お",
    xa: "ぁ", xi: "ぃ", xu: "ぅ", xe: "ぇ", xo: "ぉ",
    la: "ぁ", li: "ぃ", lu: "ぅ", le: "ぇ", lo: "ぉ",
    ka: "か", ki: "き", ku: "く", ke: "け", ko: "こ",
    sa: "さ", si: "し", shi: "し", su: "す", se: "せ", so: "そ",
    ta: "た", ti: "ち", chi: "ち", tu: "つ", tsu: "つ", te: "て", to: "と",
    xtu: "っ", xtsu: "っ", ltu: "っ", ltsu: "っ",
    na: "な", ni: "に", nu: "ぬ", ne: "ね", no: "の",
    ha: "は", hi: "ひ", hu: "ふ", fu: "ふ", he: "へ", ho: "ほ",
    ma: "ま", mi: "み", mu: "む", me: "め", mo: "も",
    ya: "や", yu: "ゆ", yo: "よ",
    xya: "ゃ", xyu: "ゅ", xyo: "ょ",
    lya: "ゃ", lyu: "ゅ", lyo: "ょ",
    ra: "ら", ri: "り", ru: "る", re: "れ", ro: "ろ",
    wa: "わ", wi: "うぃ", we: "うぇ", wo: "を", nn: "ん",
    xwa: "ゎ", lwa: "ゎ",
    ga: "が", gi: "ぎ", gu: "ぐ", ge: "げ", go: "ご",
    za: "ざ", zi: "じ", ji: "じ", zu: "ず", ze: "ぜ", zo: "ぞ",
    da: "だ", di: "ぢ", du: "づ", de: "で", do: "ど",
    ba: "ば", bi: "び", bu: "ぶ", be: "べ", bo: "ぼ",
    pa: "ぱ", pi: "ぴ", pu: "ぷ", pe: "ぺ", po: "ぽ",
    kya: "きゃ", kyu: "きゅ", kyo: "きょ",
    sya: "しゃ", syu: "しゅ", syo: "しょ",
    sha: "しゃ", she: "しぇ", shu: "しゅ", sho: "しょ",
    tya: "ちゃ", tyu: "ちゅ", tyo: "ちょ",
    cya: "ちゃ", cyu: "ちゅ", cyo: "ちょ",
    cha: "ちゃ", che: "ちぇ", chu: "ちゅ", cho: "ちょ",
    nya: "にゃ", nyu: "にゅ", nyo: "にょ",
    hya: "ひゃ", hyu: "ひゅ", hyo: "ひょ",
    mya: "みゃ", myu: "みゅ", myo: "みょ",
    rya: "りゃ", ryu: "りゅ", ryo: "りょ",
    gya: "ぎゃ", gyu: "ぎゅ", gyo: "ぎょ",
    zya: "じゃ", zyu: "じゅ", zyo: "じょ",
    jya: "じゃ", jyu: "じゅ", jyo: "じょ",
    ja: "じゃ", je: "じぇ", ju: "じゅ", jo: "じょ",
    bya: "びゃ", byu: "びゅ", byo: "びょ",
    pya: "ぴゃ", pyu: "ぴゅ", pyo: "ぴょ",
    fa: "ふぁ", fi: "ふぃ", fe: "ふぇ", fo: "ふぉ",
    va: "ゔぁ", vi: "ゔぃ", vu: "ゔ", ve: "ゔぇ", vo: "ゔぉ",
    tsa: "つぁ", tsi: "つぃ", tse: "つぇ", tso: "つぉ",
    thi: "てぃ", dhi: "でぃ",
};

function VirtualKeyboard({
    ref,
    inputRef,
    initialLayout = "en",
    onInput,
    onBackspace,
    onEnter,
    onLanguageChange,
    onPendingChange,
}: VirtualKeyboardProps) {
    const [currentLayout, setCurrentLayout] = useState(() =>
        LAYOUTS[initialLayout] ? initialLayout : "en"
    );
    const [layoutName, setLayoutName] = useState("default");
    const [romajiBuffer, setRomajiBuffer] = useState("");
    const [candidates, setCandidates] = useState<string[]>([]);
    const hangulRef = useRef(new HangulComposer());
    const [hangulComposing, setHangulComposing] = useState("");

    const isIMELayout =
        currentLayout === "ja-romaji" ||
        currentLayout === "zh-pinyin" ||
        currentLayout === "si-singlish";
    const isHangulLayout = currentLayout === "ko";

    // 未確定バッファを取り出してクリアする共通ヘルパー
    const consumePendingBuffer = useCallback((): string => {
        if (currentLayout === "ja-romaji" && romajiBuffer) {
            const flushed = romajiBuffer === "n" ? "ん" : romajiBuffer;
            setRomajiBuffer("");
            return flushed;
        }
        if (currentLayout === "zh-pinyin" && romajiBuffer) {
            const flushed = candidates.length > 0
                ? candidates[0]
                : PINYIN_DICT[romajiBuffer]?.[0] || romajiBuffer;
            setRomajiBuffer("");
            setCandidates([]);
            return flushed;
        }
        if (currentLayout === "si-singlish" && romajiBuffer) {
            const flushed = convertSinglish(romajiBuffer);
            setRomajiBuffer("");
            setCandidates([]);
            return flushed;
        }
        if (currentLayout === "ko") {
            const flushed = hangulRef.current.flush();
            setHangulComposing("");
            return flushed;
        }
        return "";
    }, [currentLayout, romajiBuffer, candidates]);

    useImperativeHandle(
        ref,
        () => ({
            flush: () => consumePendingBuffer(),
            clear: () => {
                setRomajiBuffer("");
                setCandidates([]);
                hangulRef.current.reset();
                setHangulComposing("");
            },
        }),
        [consumePendingBuffer]
    );

    // レイアウト変更時にバッファをフラッシュしてリセット
    const handleLayoutChange = useCallback((layout: string) => {
        const flushed = consumePendingBuffer();
        if (flushed) {
            onInput(flushed);
        }

        setRomajiBuffer("");
        setCandidates([]);
        setCurrentLayout(layout);
        setLayoutName("default");

        // 言語連動
        const langCode = LAYOUT_TO_LANG[layout];
        if (langCode && onLanguageChange) {
            onLanguageChange(langCode, layout);
        }

        // 入力欄にフォーカスを戻す
        if (inputRef?.current) {
            inputRef.current.focus();
        }
    }, [consumePendingBuffer, onInput, onLanguageChange, inputRef]);

    // 物理キーから現在のレイアウトの文字を取得
    const getMappedKey = useCallback((physicalKey: string): string => {
        // IMEレイアウトおよびQWERTYレイアウトは物理キーそのまま処理する
        if (
            currentLayout === "ja-romaji" ||
            currentLayout === "zh-pinyin" ||
            currentLayout === "si-singlish" ||
            currentLayout === "en" ||
            currentLayout === "id"
        ) {
            return physicalKey;
        }

        let targetLayoutMatrix = LAYOUTS[currentLayout].layout.default;
        let rowIndex = -1;
        let colIndex = -1;

        for (let r = 0; r < QWERTY_DEFAULT.length; r++) {
            const keysDefault = QWERTY_DEFAULT[r].split(" ");
            const keysShift = QWERTY_SHIFT[r].split(" ");

            const idxDefault = keysDefault.indexOf(physicalKey);
            if (idxDefault !== -1) {
                rowIndex = r;
                colIndex = idxDefault;
                targetLayoutMatrix = LAYOUTS[currentLayout].layout.default;
                break;
            }

            const idxShift = keysShift.indexOf(physicalKey);
            if (idxShift !== -1) {
                rowIndex = r;
                colIndex = idxShift;
                targetLayoutMatrix = LAYOUTS[currentLayout].layout.shift;
                break;
            }
        }

        if (rowIndex !== -1 && colIndex !== -1) {
            const targetKeys = targetLayoutMatrix[rowIndex]?.split(" ") || [];
            if (targetKeys[colIndex] && !targetKeys[colIndex].startsWith("{")) {
                return targetKeys[colIndex];
            }
        }

        return physicalKey;
    }, [currentLayout]);

    // --- 日本語ローマ字処理 ---
    const handleJapaneseKey = useCallback((rawKey: string) => {
        const lowerKey = rawKey.toLowerCase();

        // アルファベット以外（数字・記号等）はバッファをフラッシュして即出力
        if (!/^[a-z]$/.test(lowerKey)) {
            const prefix = romajiBuffer
                ? romajiBuffer === "n"
                    ? "ん"
                    : romajiBuffer
                : "";
            if (romajiBuffer) {
                setRomajiBuffer("");
            }
            onInput(prefix + rawKey);
            return;
        }

        const newBuffer = romajiBuffer + lowerKey;

        // 促音処理（同じ子音が連続、ただし n 除く）
        if (
            newBuffer.length >= 2 &&
            lowerKey !== "n" &&
            !"aiueo".includes(lowerKey) &&
            newBuffer[newBuffer.length - 2] === lowerKey
        ) {
            onInput("っ");
            setRomajiBuffer(lowerKey);
            return;
        }

        // n の特殊処理（後ろに母音・n・y以外が来たら「ん」確定）
        if (
            newBuffer.length >= 2 &&
            newBuffer[newBuffer.length - 2] === "n" &&
            !"aiueony".includes(lowerKey)
        ) {
            const prefix = newBuffer.slice(0, -2);
            if (ROMAJI_TO_HIRAGANA[lowerKey]) {
                onInput(prefix + "ん" + ROMAJI_TO_HIRAGANA[lowerKey]);
                setRomajiBuffer("");
            } else {
                onInput(prefix + "ん");
                setRomajiBuffer(lowerKey);
            }
            return;
        }

        // 4文字〜1文字で変換を試行（xtsu / ltsu 等に対応）
        for (let len = Math.min(newBuffer.length, 4); len >= 1; len--) {
            const sub = newBuffer.slice(-len);
            if (ROMAJI_TO_HIRAGANA[sub]) {
                const remaining = newBuffer.slice(0, -len);
                const prefix = remaining === "n" ? "ん" : remaining;
                onInput(prefix + ROMAJI_TO_HIRAGANA[sub]);
                setRomajiBuffer("");
                return;
            }
        }

        // 変換できない場合、バッファが長すぎたら先頭をフラッシュ
        if (newBuffer.length > 4) {
            onInput(newBuffer.slice(0, -1));
            setRomajiBuffer(lowerKey);
            return;
        }

        setRomajiBuffer(newBuffer);
    }, [romajiBuffer, onInput]);

    // --- 中国語ピンイン処理 ---
    const handleChineseKey = useCallback((rawKey: string) => {
        const lowerKey = rawKey.toLowerCase();

        // 候補表示中に数字キー 1〜9 が押されたら該当候補を確定
        if (candidates.length > 0 && /^[1-9]$/.test(lowerKey)) {
            const index = parseInt(lowerKey, 10) - 1;
            if (index < candidates.length) {
                onInput(candidates[index]);
                setRomajiBuffer("");
                setCandidates([]);
                return;
            }
        }

        if (!/^[a-z]$/.test(lowerKey)) {
            // アルファベットでなければバッファをフラッシュして結合出力
            let prefix = "";
            if (romajiBuffer) {
                const matches = PINYIN_DICT[romajiBuffer];
                prefix = matches && matches.length > 0 ? matches[0] : romajiBuffer;
                setRomajiBuffer("");
                setCandidates([]);
            }
            onInput(prefix + rawKey);
            return;
        }

        const newBuffer = romajiBuffer + lowerKey;
        const matches = PINYIN_DICT[newBuffer];

        if (matches) {
            setRomajiBuffer(newBuffer);
            setCandidates(matches);
        } else {
            // 部分一致があるか確認
            const hasPartialMatch = PINYIN_KEYS.some((p) => p.startsWith(newBuffer));
            if (hasPartialMatch) {
                setRomajiBuffer(newBuffer);
                setCandidates([]);
            } else if (romajiBuffer) {
                // 部分一致もない → 前のバッファで候補を確定してやり直し
                const prevMatches = PINYIN_DICT[romajiBuffer];
                const committed =
                    prevMatches && prevMatches.length > 0
                        ? prevMatches[0]
                        : romajiBuffer;
                onInput(committed);
                const restMatches = PINYIN_DICT[lowerKey];
                setRomajiBuffer(lowerKey);
                setCandidates(restMatches || []);
            } else {
                // バッファ空で候補なし → そのままバッファに追加
                setRomajiBuffer(newBuffer);
                setCandidates([]);
            }
        }
    }, [romajiBuffer, candidates, onInput]);

    // --- シンハラ語 Singlish 処理 ---
    const handleSinglishKey = useCallback((rawKey: string) => {
        if (!/^[a-zA-Z]$/.test(rawKey)) {
            const prefix = romajiBuffer ? convertSinglish(romajiBuffer) : "";
            if (romajiBuffer) {
                setRomajiBuffer("");
                setCandidates([]);
            }
            onInput(prefix + rawKey);
            return;
        }

        const newBuffer = romajiBuffer + rawKey;
        const preview = convertSinglish(newBuffer);
        setRomajiBuffer(newBuffer);
        setCandidates(preview ? [preview] : []);
    }, [romajiBuffer, onInput]);

    // --- 韓国語ジャモ処理 ---
    const handleKoreanKey = useCallback((jamo: string) => {
        const result = hangulRef.current.input(jamo);
        if (result.committed) {
            onInput(result.committed);
        }
        setHangulComposing(result.composing);
    }, [onInput]);

    // --- メインキーハンドラ ---
    const handleKeyPress = useCallback((key: string) => {
        if (key === "{shift}" || key === "{lock}") {
            setLayoutName((prev) => (prev === "default" ? "shift" : "default"));
            return;
        }

        if (key === "{tab}") {
            const flushed = consumePendingBuffer();
            onInput(flushed + "\t");
            return;
        }

        // --- Space ---
        if (key === "{space}") {
            if (currentLayout === "zh-pinyin" && romajiBuffer && candidates.length > 0) {
                onInput(candidates[0]);
                setRomajiBuffer("");
                setCandidates([]);
            } else {
                const flushed = consumePendingBuffer();
                onInput(flushed + " ");
            }
            return;
        }

        // --- Enter ---
        if (key === "{enter}") {
            const flushed = consumePendingBuffer();
            if (flushed) {
                onInput(flushed + "\n");
            } else {
                onEnter();
            }
            return;
        }

        // --- シンハラ語結合専用キー ---
        if (key === "{si_rak}") {
            onInput(RAKARANSAYA);
            return;
        }
        if (key === "{si_yan}") {
            onInput(YANSAYA);
            return;
        }
        if (key === "{si_zwj}") {
            onInput(CONJUNCT_JOIN);
            return;
        }

        // --- Backspace ---
        if (key === "{bksp}") {
            if (currentLayout === "ja-romaji" && romajiBuffer) {
                setRomajiBuffer(romajiBuffer.slice(0, -1));
                return;
            }
            if (currentLayout === "zh-pinyin" && romajiBuffer) {
                const newBuffer = romajiBuffer.slice(0, -1);
                setRomajiBuffer(newBuffer);
                setCandidates(newBuffer ? PINYIN_DICT[newBuffer] || [] : []);
                return;
            }
            if (currentLayout === "si-singlish" && romajiBuffer) {
                const newBuffer = romajiBuffer.slice(0, -1);
                setRomajiBuffer(newBuffer);
                if (newBuffer) {
                    const preview = convertSinglish(newBuffer);
                    setCandidates(preview ? [preview] : []);
                } else {
                    setCandidates([]);
                }
                return;
            }
            if (currentLayout === "ko" && hangulComposing) {
                const result = hangulRef.current.backspace();
                if (result.committed === "\b") {
                    onBackspace();
                } else if (result.committed) {
                    onInput(result.committed);
                }
                setHangulComposing(result.composing);
                return;
            }
            onBackspace();
            return;
        }

        // --- 通常のキー（{shift}等の機能キーのみ除外し、記号の "{" は通す） ---
        const isSpecialKey =
            key.startsWith("{") && key.endsWith("}") && key.length > 2;
        if (!isSpecialKey) {
            if (currentLayout === "ja-romaji") {
                handleJapaneseKey(key);
            } else if (currentLayout === "zh-pinyin") {
                handleChineseKey(key);
            } else if (currentLayout === "si-singlish") {
                handleSinglishKey(key);
            } else if (currentLayout === "ko") {
                handleKoreanKey(key);
            } else {
                onInput(key);
            }
        }
    }, [
        currentLayout,
        romajiBuffer,
        candidates,
        hangulComposing,
        consumePendingBuffer,
        handleJapaneseKey,
        handleChineseKey,
        handleSinglishKey,
        handleKoreanKey,
        onInput,
        onBackspace,
        onEnter,
    ]);

    // --- 物理キーボードのフック ---
    // 標準QWERTYレイアウト(en/id)はブラウザ標準の入力・Undoに任せる
    useEffect(() => {
        const handlePhysicalKeyDown = (e: KeyboardEvent) => {
            if (document.activeElement !== inputRef.current) return;
            if (e.isComposing || e.keyCode === 229) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (currentLayout === "en" || currentLayout === "id") return;

            const key = e.key;
            if (key === "Backspace") {
                e.preventDefault();
                handleKeyPress("{bksp}");
            } else if (key === "Enter") {
                e.preventDefault();
                handleKeyPress("{enter}");
            } else if (key === " ") {
                e.preventDefault();
                handleKeyPress("{space}");
            } else if (key === "Tab") {
                e.preventDefault();
                handleKeyPress("{tab}");
            } else if (key.length === 1) {
                e.preventDefault();
                const mapped = getMappedKey(key);
                handleKeyPress(mapped);
            }
        };

        window.addEventListener("keydown", handlePhysicalKeyDown);
        return () => window.removeEventListener("keydown", handlePhysicalKeyDown);
    }, [inputRef, currentLayout, handleKeyPress, getMappedKey]);

    const handleCandidateSelect = useCallback((char: string) => {
        onInput(char);
        setRomajiBuffer("");
        setCandidates([]);
    }, [onInput]);

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        if (e.target instanceof HTMLElement && (
            e.target.classList.contains("candidate-btn") ||
            e.target.classList.contains("hg-button") ||
            e.target.closest(".hg-button") ||
            e.target.closest(".candidate-btn") ||
            e.target.classList.contains("keyboard-lang-tab")
        )) {
            e.preventDefault();
        }
    }, []);

    // 表示用のバッファ
    const displayBuffer = currentLayout === "ko" ? hangulComposing : romajiBuffer;
    const hasPending = Boolean(romajiBuffer || hangulComposing);
    const showCandidatesBar = (isIMELayout && (Boolean(romajiBuffer) || candidates.length > 0)) ||
        (isHangulLayout && Boolean(hangulComposing));

    useEffect(() => {
        onPendingChange?.(hasPending);
    }, [hasPending, onPendingChange]);

    return (
        <div
            className={`keyboard-container${layoutName === "shift" ? " shift-active" : ""}`}
            onMouseDown={handleMouseDown}
        >
            <div className="keyboard-header">
                <div className="keyboard-lang-tabs">
                    {Object.entries(LAYOUTS).map(([key, val]) => (
                        <button
                            key={key}
                            type="button"
                            className={`keyboard-lang-tab ${currentLayout === key ? "active" : ""}`}
                            onClick={() => handleLayoutChange(key)}
                        >
                            {val.name}
                        </button>
                    ))}
                </div>
            </div>

            {/* 変換バッファ & 候補 */}
            {showCandidatesBar && (
                <div className="candidates-bar">
                    {displayBuffer && (
                        <span className="romaji-buffer">
                            {displayBuffer}
                        </span>
                    )}
                    {candidates.map((c, i) => (
                        <button
                            key={`${c}-${i}`}
                            type="button"
                            className="candidate-btn"
                            onClick={() => handleCandidateSelect(c)}
                        >
                            {currentLayout === "zh-pinyin" && i < 9 && (
                                <span className="candidate-index">{i + 1}.</span>
                            )}
                            {c}
                        </button>
                    ))}
                </div>
            )}

            <Keyboard
                layoutName={layoutName}
                layout={LAYOUTS[currentLayout].layout}
                display={KEY_DISPLAY}
                onKeyPress={handleKeyPress}
                theme="hg-theme-default"
                physicalKeyboardHighlight
                physicalKeyboardHighlightBgColor="rgba(99, 135, 255, 0.15)"
            />
        </div>
    );
}

export default VirtualKeyboard;
