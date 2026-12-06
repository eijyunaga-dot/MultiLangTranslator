/**
 * シンハラ語 文字結合ヘルパー & Singlish（ローマ字）変換エンジン
 * Unicode Sinhala (U+0D80〜U+0DFF)
 */

export const ZWJ = "\u200D";
export const AL_LAKUNA = "\u0DCA";
export const RAKARANSAYA = "\u0DCA\u200D\u0DBB"; // ්‍ර
export const YANSAYA = "\u0DCA\u200D\u0DBA"; // ්‍ය
export const CONJUNCT_JOIN = "\u0DCA\u200D"; // 接触合字用

// 複合母音記号の合成ルール (直前1文字 + 新規入力 → 合成後の1文字)
const SINHALA_VOWEL_COMBINATIONS: Record<string, string> = {
    "\u0DD9\u0DCF": "\u0DDC", // ෙ + ා → ො
    "\u0DD9\u0DCA": "\u0DDA", // ෙ + ් → ේ
    "\u0DD9\u0DDF": "\u0DDE", // ෙ + ෟ → ෞ
    "\u0DD9\u0DD9": "\u0DDB", // ෙ + ෙ → ෛ
    "\u0DDC\u0DCA": "\u0DDD", // ො + ් → ෝ
    "\u0DD0\u0DD0": "\u0DD1", // ැ + ැ → ෑ
    "\u0DD2\u0DD2": "\u0DD3", // ි + ි → ී
    "\u0DD4\u0DD4": "\u0DD6", // ු + ු → ූ
    "\u0DD8\u0DD8": "\u0DF2", // ෘ + ෘ → ෲ
};

export interface SinhalaKeyResult {
    replaceCount: number;
    text: string;
}

/**
 * 仮想キーボード等からの入力時に、直前のシンハラ母音記号との複合合成を判定する
 */
export function applySinhalaKey(
    prevBeforeCursor: string,
    input: string
): SinhalaKeyResult {
    if (!prevBeforeCursor || input.length !== 1) {
        return { replaceCount: 0, text: input };
    }
    const prevLast = prevBeforeCursor.slice(-1);
    const combined = SINHALA_VOWEL_COMBINATIONS[prevLast + input];
    if (combined) {
        return { replaceCount: 1, text: combined };
    }
    return { replaceCount: 0, text: input };
}

/**
 * Backspace 時に削除すべき UTF-16 コード単位数を返す。
 * 末尾1文字の削除により孤立した ZWJ (U+200D) や ්+ZWJ が残る場合は同時に削除する。
 */
export function calcSinhalaBackspaceLength(beforeCursor: string): number {
    if (!beforeCursor) return 0;

    const codePoints = Array.from(beforeCursor);
    const lastCp = codePoints.pop() || "";
    const remaining = beforeCursor.slice(0, beforeCursor.length - lastCp.length);

    if (remaining.endsWith(CONJUNCT_JOIN)) {
        return lastCp.length + CONJUNCT_JOIN.length;
    }
    if (remaining.endsWith(ZWJ)) {
        return lastCp.length + ZWJ.length;
    }

    return lastCp.length;
}

// --- Singlish 変換ルール ---

// 子音マッピング（長いキー優先で探索）
const CONSONANTS: Array<[string, string]> = [
    ["nndh", "ඳ"],
    ["nnd", "ඬ"],
    ["nng", "ඟ"],
    ["chh", "ඡ"],
    ["jny", "ඥ"],
    ["kh", "ඛ"],
    ["gh", "ඝ"],
    ["ch", "ච"],
    ["jh", "ඣ"],
    ["th", "ත"],
    ["Th", "ථ"],
    ["dh", "ද"],
    ["Dh", "ධ"],
    ["ph", "ඵ"],
    ["bh", "භ"],
    ["sh", "ශ"],
    ["Sh", "ෂ"],
    ["nd", "ඳ"],
    ["ng", "ඟ"],
    ["mb", "ඹ"],
    ["gn", "ඥ"],
    ["kn", "ඤ"],
    ["k", "ක"],
    ["K", "ඛ"],
    ["g", "ග"],
    ["G", "ඝ"],
    ["c", "ච"],
    ["C", "ඡ"],
    ["j", "ජ"],
    ["J", "ඣ"],
    ["t", "ට"],
    ["T", "ඨ"],
    ["d", "ද"],
    ["D", "ඩ"],
    ["N", "ණ"],
    ["n", "න"],
    ["p", "ප"],
    ["P", "ඵ"],
    ["b", "බ"],
    ["B", "භ"],
    ["m", "ම"],
    ["y", "ය"],
    ["r", "ර"],
    ["l", "ල"],
    ["L", "ළ"],
    ["v", "ව"],
    ["w", "ව"],
    ["S", "ෂ"],
    ["s", "ස"],
    ["h", "හ"],
    ["f", "ෆ"],
];

// 母音マッピング: [キー, 独立母音, 子音接続母音記号]
const VOWELS: Array<[string, string, string]> = [
    ["aae", "ඈ", "ෑ"],
    ["aa", "ආ", "ා"],
    ["ae", "ඇ", "ැ"],
    ["ii", "ඊ", "ී"],
    ["ee", "ඊ", "ී"],
    ["uu", "ඌ", "ූ"],
    ["ea", "ඒ", "ේ"],
    ["oo", "ඕ", "ෝ"],
    ["ai", "ඓ", "ෛ"],
    ["au", "ඖ", "ෞ"],
    ["a", "අ", ""],
    ["A", "ආ", "ා"],
    ["q", "ඇ", "ැ"],
    ["Q", "ඈ", "ෑ"],
    ["i", "ඉ", "ි"],
    ["I", "ඊ", "ී"],
    ["u", "උ", "ු"],
    ["U", "ඌ", "ූ"],
    ["e", "එ", "ෙ"],
    ["E", "ඒ", "ේ"],
    ["o", "ඔ", "ො"],
    ["O", "ඕ", "ෝ"],
];

const VOWEL_START_CHARS = new Set([
    "a", "A", "e", "E", "i", "I", "o", "O", "u", "U", "q", "Q",
]);

const ANUSVARA_FOLLOWERS = new Set(["h", "k", "K", "g", "G", "s", "S", "c", "C", "j", "J"]);

const SPECIAL_WORDS: Array<[string, string]> = [
    ["shrii", "ශ්‍රී"],
    ["shri", "ශ්‍රී"],
    ["srii", "ශ්‍රී"],
    ["sri", "ශ්‍රී"],
];

function matchConsonant(text: string, pos: number): [string, string] | null {
    for (const [key, ch] of CONSONANTS) {
        if (text.startsWith(key, pos)) {
            return [key, ch];
        }
    }
    return null;
}

function matchVowel(text: string, pos: number): [string, string, string] | null {
    for (const [key, indep, sign] of VOWELS) {
        if (text.startsWith(key, pos)) {
            return [key, indep, sign];
        }
    }
    return null;
}

/**
 * Singlish（ローマ字）文字列をシンハラ文字の Unicode 列（ZWJ 結合含む）へ変換する
 */
export function convertSinglish(input: string): string {
    let out = "";
    let i = 0;
    let prevWasVowel = false;

    while (i < input.length) {
        // 特殊語（shri / sri 等）
        let matchedSpecial = false;
        for (const [key, glyph] of SPECIAL_WORDS) {
            if (input.startsWith(key, i)) {
                const nextChar = input[i + key.length];
                if (!nextChar || !VOWEL_START_CHARS.has(nextChar)) {
                    out += glyph;
                    i += key.length;
                    prevWasVowel = true;
                    matchedSpecial = true;
                    break;
                }
            }
        }
        if (matchedSpecial) continue;

        // 鼻音・気音記号
        if (input[i] === "x") {
            out += "ං";
            i += 1;
            prevWasVowel = false;
            continue;
        }
        if (input[i] === "H") {
            out += "ඃ";
            i += 1;
            prevWasVowel = false;
            continue;
        }

        // 母音後の "n" + 子音(h/k/g/s等) → Anusvaraya (ං)
        if (
            prevWasVowel &&
            input[i] === "n" &&
            !input.startsWith("nnd", i) &&
            !input.startsWith("nng", i) &&
            !input.startsWith("nd", i) &&
            !input.startsWith("ng", i) &&
            i + 1 < input.length &&
            ANUSVARA_FOLLOWERS.has(input[i + 1])
        ) {
            out += "ං";
            i += 1;
            prevWasVowel = false;
            continue;
        }

        // 1. 子音マッチ
        const cons = matchConsonant(input, i);
        if (cons) {
            const [cKey, cChar] = cons;
            let pos = i + cKey.length;
            let cluster = cChar;

            // Rakaransaya (子音 + r + 母音) または Yansaya (子音 + y + 母音)
            if (
                pos < input.length &&
                (input[pos] === "r" || input[pos] === "y") &&
                pos + 1 < input.length &&
                VOWEL_START_CHARS.has(input[pos + 1])
            ) {
                cluster += input[pos] === "r" ? RAKARANSAYA : YANSAYA;
                pos += 1;
            }

            const vowel = matchVowel(input, pos);
            if (vowel) {
                const [vKey, , vSign] = vowel;
                out += cluster + vSign;
                i = pos + vKey.length;
                prevWasVowel = true;
            } else {
                out += cluster + AL_LAKUNA;
                i = pos;
                prevWasVowel = false;
            }
            continue;
        }

        // 2. 独立母音マッチ
        const vowel = matchVowel(input, i);
        if (vowel) {
            const [vKey, vIndep] = vowel;
            out += vIndep;
            i += vKey.length;
            prevWasVowel = true;
            continue;
        }

        // 3. 非該当文字はそのまま出力
        out += input[i];
        i += 1;
        prevWasVowel = false;
    }

    return out;
}
