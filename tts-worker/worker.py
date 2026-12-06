import base64
import io
import json
import os
import sys
import wave

import numpy as np

# 外部ライブラリ(pyopenjtalk-plus 等)の print 出力が JSON プロトコルに混ざるのを防ぐ
REAL_STDOUT = sys.stdout
sys.stdout = sys.stderr

if getattr(sys, "frozen", False):
    BASE_DIR = sys._MEIPASS  # type: ignore[attr-defined]
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

MODEL_DIR = os.path.join(BASE_DIR, "underdog-woof-ja")
if MODEL_DIR not in sys.path:
    sys.path.insert(0, MODEL_DIR)

from underdog_woof_ja import SR, VOICES, Woof  # noqa: E402

WEIGHTS_PATH = os.path.join(MODEL_DIR, "woof_ja_int8.npz")


def wav_to_base64(samples: np.ndarray) -> str:
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).round().astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return base64.b64encode(buf.getvalue()).decode("ascii")


def main() -> None:
    # Windows 環境でも確実に UTF-8 で JSON Lines をやり取りする
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(REAL_STDOUT, "reconfigure"):
        REAL_STDOUT.reconfigure(encoding="utf-8", line_buffering=True)

    models: dict[str, Woof] = {}

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue

        try:
            req = json.loads(line)
            text = str(req.get("text", "")).strip()
            voice = str(req.get("voice", "misa")).lower()
            seed = int(req.get("seed", 42))

            if not text:
                raise ValueError("読み上げるテキストが空です。")
            if voice not in VOICES:
                raise ValueError(f"未対応の話者です: {voice}")

            if voice not in models:
                models[voice] = Woof(weights=WEIGHTS_PATH, voice=voice)

            audio = models[voice](text, seed=seed)
            wav_b64 = wav_to_base64(audio)
            resp = {"ok": True, "wav_base64": wav_b64}
        except Exception as exc:
            resp = {"ok": False, "error": str(exc)}

        REAL_STDOUT.write(json.dumps(resp, ensure_ascii=False) + "\n")
        REAL_STDOUT.flush()


if __name__ == "__main__":
    main()
