/**
 * ミャンマー語 文字結合・入力順序正規化ヘルパー
 * Unicode Myanmar (U+1000〜U+109F)
 */

export const MYANMAR_E_VOWEL = "\u1031"; // ေ
export const MYANMAR_MEDIAL_RA = "\u103C"; // ြ
export const MYANMAR_VIRAMA = "\u1039"; // ်前の縦積み結合記号 ္

const MYANMAR_CONSONANT_RE = /^[\u1000-\u1021]$/;
const MYANMAR_MEDIAL_RE = /^[\u103B-\u103E]$/;

export interface MyanmarKeyResult {
  replaceCount: number;
  text: string;
}

/**
 * ミャンマー語入力時に視覚順（ေ や ြ 先打ち）と論理順（子音 → Medial → ေ）を
 * 正しい Unicode 順序へ自動正規化する。
 */
export function applyMyanmarKey(
  prevBeforeCursor: string,
  input: string
): MyanmarKeyResult {
  if (!prevBeforeCursor || input.length !== 1) {
    return { replaceCount: 0, text: input };
  }

  const prevLast = prevBeforeCursor.slice(-1);
  const prevSecondLast =
    prevBeforeCursor.length >= 2 ? prevBeforeCursor.slice(-2, -1) : "";

  // 1. 先打ち ေ + ြ のあとに子音 (예: ေ → ြ → မ => မြေ)
  if (
    MYANMAR_CONSONANT_RE.test(input) &&
    prevBeforeCursor.endsWith(MYANMAR_E_VOWEL + MYANMAR_MEDIAL_RA)
  ) {
    const beforePair =
      prevBeforeCursor.length >= 3 ? prevBeforeCursor.slice(-3, -2) : "";
    if (!MYANMAR_CONSONANT_RE.test(beforePair)) {
      return {
        replaceCount: 2,
        text: input + MYANMAR_MEDIAL_RA + MYANMAR_E_VOWEL,
      };
    }
  }

  // 2. 孤立した先打ち ေ (\u1031) の後に子音が入力された場合 → 子音 + ေ
  if (
    MYANMAR_CONSONANT_RE.test(input) &&
    prevLast === MYANMAR_E_VOWEL &&
    !MYANMAR_CONSONANT_RE.test(prevSecondLast) &&
    !MYANMAR_MEDIAL_RE.test(prevSecondLast)
  ) {
    return { replaceCount: 1, text: input + MYANMAR_E_VOWEL };
  }

  // 3. 孤立した先打ち ြ (\u103C) の後に子音が入力された場合 → 子音 + ြ
  if (
    MYANMAR_CONSONANT_RE.test(input) &&
    prevLast === MYANMAR_MEDIAL_RA &&
    !MYANMAR_CONSONANT_RE.test(prevSecondLast) &&
    !MYANMAR_MEDIAL_RE.test(prevSecondLast)
  ) {
    return { replaceCount: 1, text: input + MYANMAR_MEDIAL_RA };
  }

  // 4. 子音(+Medial) + ေ の後に Medial (ျ/ြ/ွ/ှ) が入力された場合 → 子音(+Medial) + Medial + ေ
  if (
    MYANMAR_MEDIAL_RE.test(input) &&
    prevLast === MYANMAR_E_VOWEL &&
    (MYANMAR_CONSONANT_RE.test(prevSecondLast) ||
      MYANMAR_MEDIAL_RE.test(prevSecondLast))
  ) {
    return { replaceCount: 1, text: input + MYANMAR_E_VOWEL };
  }

  return { replaceCount: 0, text: input };
}

/**
 * Backspace 時に削除すべき UTF-16 コード単位数を返す。
 * 末尾1文字の削除により孤立した Virama (\u1039) が残る場合は同時に削除する。
 */
export function calcMyanmarBackspaceLength(beforeCursor: string): number {
  if (!beforeCursor) return 0;

  const codePoints = Array.from(beforeCursor);
  const lastCp = codePoints.pop() || "";
  const remaining = beforeCursor.slice(0, beforeCursor.length - lastCp.length);

  if (remaining.endsWith(MYANMAR_VIRAMA)) {
    return lastCp.length + MYANMAR_VIRAMA.length;
  }

  return lastCp.length;
}
