"""Offline, single-user Qwen3-TTS worker. Pipe-only protocol, no files or server."""
import base64
import contextlib
import json
import os
from pathlib import Path
import re
import signal
import sys
import threading
import time

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
                  HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
SPEAKERS = {"serena", "vivian", "uncle_fu", "ryan", "aiden", "ono_anna", "sohee", "eric", "dylan"}


def segments(raw):
    """Keep paragraphs short and avoid splitting decimals and English words."""
    text = re.sub(r"<\|[^|]{1,55}\|>|https?://\S+", " ", raw)
    text = re.sub(r"[*#`~]+", "", text)
    text = re.sub(r"(?i)\b3d(?=[\u4e00-\u9fff ]|$)", "三维", text)
    text = re.sub(r"(?i)C\+\+", "C 加加", text)
    text = re.sub(r"(?m)^\s*\d{1,2}\s*·\s*", "", text)
    parts = []
    for paragraph in re.split(r"[\r\n]+", text):
        chunk = re.sub(r"[ \t]+", " ", paragraph).strip()
        limit = 92 if re.search(r"[\u3400-\u9fff]", chunk) else 215
        while len(chunk) > limit:
            cut = 0
            for punctuation in ("。！？；!?;", "，、：,. ", ""):
                if not punctuation:
                    cut = limit
                    break
                cut = max(chunk.rfind(c, 0, limit) for c in punctuation) + 1
                if cut >= limit // 3:
                    break
            parts.append(chunk[:cut].strip())
            chunk = chunk[cut:].strip()
        if chunk:
            parts.append(chunk)
    return [s for s in parts if re.search(r"\w", s)]


def emit(request_id, event, **fields):
    print(json.dumps({"id": request_id, "event": event, **fields}, separators=(",", ":")),
          flush=True, file=sys.__stdout__)


def parent_guard(parent):
    # Stop long inference as well if the app crashes or is force-quit.
    while True:
        time.sleep(2)
        if os.getppid() != parent:
            os._exit(0)


def speak(model, request):
    import mlx.core as mx
    import numpy as np
    speaker = request["voice"].lower()
    if speaker not in SPEAKERS or len(request["text"]) > 12000:
        raise ValueError("Invalid voice or length")
    narrate = request.get("narration") is True
    count = 0
    for segment in segments(request["text"]):
        cn = bool(re.search(r"[\u3400-\u9fff]", segment))
        language = "chinese" if cn else "auto"
        style = None
        if cn and speaker in {"vivian", "serena"}:
            style = ("语气轻快亲切，像自然地和朋友聊天，吐字清楚。"
                     if speaker == "vivian" else "用自然、温暖的普通话平稳播报，语速适中，句间稍作停顿。")
        # Ordinary conversation streams immediately. For a film retain only
        # the current cue, so an unusually slow take can be retried locally.
        check_pace = narrate and cn and 18 <= len(segment) <= 80
        best = None
        for attempt in range(2 if check_pace else 1):
            direction = style
            if narrate and cn:
                direction = "自然流畅的中文科普讲解，语速连贯，吐字清晰。" if not attempt else None
            result = model.generate_custom_voice(
                text=segment, speaker=speaker, language=language, instruct=direction,
                temperature=0.45 if narrate else 0.75, top_k=40, top_p=0.95, repetition_penalty=1.06,
                max_tokens=min(1200, 110 + len(segment)*8),
                stream=True, streaming_interval=0.96, verbose=False,
            )
            frames = 0
            clips = []
            for part in result:
                samples = np.asarray(part.audio, dtype="<f4").reshape(-1)
                if samples.size == 0:
                    continue
                if part.sample_rate != 24000 or not np.isfinite(samples).all():
                    raise ValueError("Invalid sample data")
                frames += samples.size
                pcm = np.clip(samples, -1.0, 1.0).tobytes()
                if check_pace:
                    clips.append(pcm)
                else:
                    emit(request["id"], "audio", hz=24000, pcm=base64.b64encode(pcm).decode("ascii"))
                    count += 1
            if not frames:
                raise ValueError("Empty audio")
            if not check_pace:
                break
            seconds = frames / 24000
            error = abs(seconds - len(segment)/4.5)
            if best is None or error < best[0]:
                best = (error, clips)
            if len(segment)/8 <= seconds <= 1+len(segment)/3:
                break
            mx.clear_cache()
        if best:
            for pcm in best[1]:
                emit(request["id"], "audio", hz=24000, pcm=base64.b64encode(pcm).decode("ascii"))
                count += 1
    if count == 0:
        raise ValueError("No speech")
    mx.clear_cache()
    emit(request["id"], "done", peak=mx.get_peak_memory(), resident=mx.get_active_memory())


def main():
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    threading.Thread(target=parent_guard, args=(os.getppid(),), daemon=True).start()
    folder = Path(sys.argv[1]).resolve(strict=True)
    if not (folder / "speech_tokenizer/model.safetensors").is_file():
        raise FileNotFoundError("Missing speech tokenizer")
    from mlx_audio.tts.utils import load_model
    import mlx.core as mx
    mx.set_cache_limit(192 * 1024**2)
    model = load_model(folder)
    if model.tokenizer is None or model.speech_tokenizer is None:
        raise ValueError("Cannot load tokenizer")
    for line in sys.stdin.buffer:
        request = json.loads(line)
        try:
            speak(model, request)
        except Exception as exc:
            emit(request["id"], "error", reason=type(exc).__name__)
            raise


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        main()
