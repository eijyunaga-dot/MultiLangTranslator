/**
 * 韓国語ハングル ジャモ合成エンジン
 * Unicode Hangul Syllables (U+AC00〜U+D7A3) を利用
 */

// 初声 (19種)
const INITIALS = [
    "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];

// 中声 (21種)
const MEDIALS = [
    "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ",
    "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
];

// 終声 (28種、0番目はなし)
const FINALS = [
    "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ",
    "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];

// 複合母音の合成ルール
const COMPOUND_VOWELS: Record<string, string> = {
    "ㅗㅏ": "ㅘ", "ㅗㅐ": "ㅙ", "ㅗㅣ": "ㅚ",
    "ㅜㅓ": "ㅝ", "ㅜㅔ": "ㅞ", "ㅜㅣ": "ㅟ",
    "ㅡㅣ": "ㅢ",
};

// 複合終声の合成ルール
const COMPOUND_FINALS: Record<string, string> = {
    "ㄱㅅ": "ㄳ", "ㄴㅈ": "ㄵ", "ㄴㅎ": "ㄶ",
    "ㄹㄱ": "ㄺ", "ㄹㅁ": "ㄻ", "ㄹㅂ": "ㄼ",
    "ㄹㅅ": "ㄽ", "ㄹㅌ": "ㄾ", "ㄹㅍ": "ㄿ",
    "ㄹㅎ": "ㅀ", "ㅂㅅ": "ㅄ",
};

// 複合終声の分解ルール（終声 → [最初の子音, 次の子音]）
const COMPOUND_FINAL_SPLIT: Record<string, [string, string]> = {
    "ㄳ": ["ㄱ", "ㅅ"], "ㄵ": ["ㄴ", "ㅈ"], "ㄶ": ["ㄴ", "ㅎ"],
    "ㄺ": ["ㄹ", "ㄱ"], "ㄻ": ["ㄹ", "ㅁ"], "ㄼ": ["ㄹ", "ㅂ"],
    "ㄽ": ["ㄹ", "ㅅ"], "ㄾ": ["ㄹ", "ㅌ"], "ㄿ": ["ㄹ", "ㅍ"],
    "ㅀ": ["ㄹ", "ㅎ"], "ㅄ": ["ㅂ", "ㅅ"],
};

function isInitial(ch: string): boolean {
    return INITIALS.includes(ch);
}

function isMedial(ch: string): boolean {
    return MEDIALS.includes(ch);
}

function isFinal(ch: string): boolean {
    return FINALS.includes(ch) && ch !== "";
}

function isConsonant(ch: string): boolean {
    return isInitial(ch);
}

function isVowel(ch: string): boolean {
    return isMedial(ch);
}

/** 初声+中声(+終声) → ハングル合成文字 */
function compose(initial: string, medial: string, final = ""): string {
    const i = INITIALS.indexOf(initial);
    const m = MEDIALS.indexOf(medial);
    const f = FINALS.indexOf(final);
    if (i < 0 || m < 0 || f < 0) return "";
    return String.fromCharCode(0xAC00 + (i * 21 + m) * 28 + f);
}

// 合成状態
type HangulPhase = "empty" | "initial" | "medial" | "final";

export interface HangulResult {
    committed: string;  // 確定された文字列
    composing: string;  // 現在合成中の文字（表示用）
}

export class HangulComposer {
    private phase: HangulPhase = "empty";
    private initial = "";
    private medial = "";
    private final = "";

    /** 現在の合成中文字を取得 */
    getComposing(): string {
        switch (this.phase) {
            case "empty": return "";
            case "initial": return this.initial;
            case "medial": return compose(this.initial, this.medial);
            case "final": return compose(this.initial, this.medial, this.final);
        }
    }

    /** 状態をリセット */
    reset(): void {
        this.phase = "empty";
        this.initial = "";
        this.medial = "";
        this.final = "";
    }

    /** 確定して合成中文字を返す */
    flush(): string {
        const result = this.getComposing();
        this.reset();
        return result;
    }

    /** キー入力を処理（ジャモ1文字） */
    input(jamo: string): HangulResult {
        if (isConsonant(jamo)) {
            return this.inputConsonant(jamo);
        } else if (isVowel(jamo)) {
            return this.inputVowel(jamo);
        }
        // ジャモでなければそのまま出力
        const committed = this.flush() + jamo;
        return { committed, composing: "" };
    }

    private inputConsonant(ch: string): HangulResult {
        switch (this.phase) {
            case "empty":
                this.phase = "initial";
                this.initial = ch;
                return { committed: "", composing: this.getComposing() };

            case "initial": {
                // 既に初声がある → 前の初声を確定して新しい初声に
                const prevInitial = this.initial;
                this.initial = ch;
                return { committed: prevInitial, composing: this.getComposing() };
            }

            case "medial": {
                // 初声+中声の後に子音 → 終声として追加
                if (isFinal(ch)) {
                    this.phase = "final";
                    this.final = ch;
                    return { committed: "", composing: this.getComposing() };
                }
                // 終声にできない子音 → 合成文字を確定して新しい初声に
                const committed = this.getComposing();
                this.reset();
                this.phase = "initial";
                this.initial = ch;
                return { committed, composing: this.getComposing() };
            }

            case "final": {
                // 複合終声を試行
                const compoundKey = this.final + ch;
                if (COMPOUND_FINALS[compoundKey]) {
                    this.final = COMPOUND_FINALS[compoundKey];
                    return { committed: "", composing: this.getComposing() };
                }
                // 複合終声にできない → 現在の文字を確定し、新しい初声に
                const committed = this.getComposing();
                this.reset();
                this.phase = "initial";
                this.initial = ch;
                return { committed, composing: this.getComposing() };
            }
        }
    }

    private inputVowel(ch: string): HangulResult {
        switch (this.phase) {
            case "empty":
                // 母音単独 → そのまま出力
                return { committed: ch, composing: "" };

            case "initial":
                // 初声の後に母音 → 中声に
                this.phase = "medial";
                this.medial = ch;
                return { committed: "", composing: this.getComposing() };

            case "medial": {
                // 複合母音を試行
                const compoundKey = this.medial + ch;
                if (COMPOUND_VOWELS[compoundKey]) {
                    this.medial = COMPOUND_VOWELS[compoundKey];
                    return { committed: "", composing: this.getComposing() };
                }
                // 複合母音にできない → 現在の文字を確定、母音単独で出力
                const committed = this.getComposing();
                this.reset();
                return { committed: committed + ch, composing: "" };
            }

            case "final": {
                // 終声の後に母音 → 終声を剥がして次の音節の初声にする
                // 複合終声の場合、最後の子音だけ剥がす
                const split = COMPOUND_FINAL_SPLIT[this.final];
                let newInitial: string;
                if (split) {
                    // 複合終声を分解
                    this.final = split[0];
                    newInitial = split[1];
                } else {
                    newInitial = this.final;
                    this.final = "";
                }

                // 現在の文字（終声を変更した状態）を確定
                const committed = compose(
                    this.initial,
                    this.medial,
                    this.final
                );

                // 新しい音節を開始
                this.initial = newInitial;
                this.medial = ch;
                this.final = "";
                this.phase = "medial";

                return { committed, composing: this.getComposing() };
            }
        }
    }

    /** バックスペース処理 */
    backspace(): HangulResult {
        switch (this.phase) {
            case "empty":
                // 空 → App.tsx側で前の文字を削除
                return { committed: "\b", composing: "" };

            case "final": {
                // 複合終声の場合は分解
                const split = COMPOUND_FINAL_SPLIT[this.final];
                if (split) {
                    this.final = split[0];
                    return { committed: "", composing: this.getComposing() };
                }
                // 単一終声を削除
                this.final = "";
                this.phase = "medial";
                return { committed: "", composing: this.getComposing() };
            }

            case "medial":
                // 中声を削除 → 初声のみに
                this.medial = "";
                this.phase = "initial";
                return { committed: "", composing: this.getComposing() };

            case "initial":
                // 初声を削除
                this.reset();
                return { committed: "", composing: "" };
        }
    }
}
