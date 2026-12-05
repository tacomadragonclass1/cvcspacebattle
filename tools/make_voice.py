#!/usr/bin/env python3
"""Record every CVC word and sight word in the "Amy A" voice with Fish Audio
Drama 3 (speech.cpp worker), check each take with speech recognition, then
trim, level and encode it for the game.

    python3 tools/make_voice.py            # make anything missing
    python3 tools/make_voice.py cat sun    # (re)make just these words

Output:  public/audio/words/<word>.mp3       (what the game plays)
         art/voice/raw/<word>_s<seed>.wav    (untouched takes, for re-cuts)
         art/voice/report.json               (what the recogniser heard, per word)

Talks to the speech.cpp worker directly instead of through the Drama 3 Studio
console (:8782), so this batch never floods the console's History and can't
collide with its one-second take filenames. Settings match the console:
top_k uncapped (4097) — top_k=30 was measured to leave silent tails.
"""
import base64, json, re, subprocess, sys, threading, wave, time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SPEECH = Path.home() / "apps/speechcpp/speech"
MODEL = Path("/mnt/models/tts/drama-3/Drama-35B-A3B-v3-Q4_K.gguf")
VOICE = Path.home() / "drama-web/data/voices/amy-a/voice.gguf"
SR = 44100
OUT = ROOT / "public/audio/words"
RAW = ROOT / "art/voice/raw"
REPORT = ROOT / "art/voice/report.json"
SEEDS = [7, 21, 88, 404, 1001, 2024, 31337, 5150]
# The recogniser can't tell homophones apart; these count as a correct take.
SOUNDS_LIKE = {"sum": {"some"}, "dug": {"doug"}, "sun": {"son"}, "won": {"one"}, "two": {"to", "too"},
               "to": {"two", "too"}, "for": {"four", "fore"}, "see": {"sea"}, "hi": {"high"},
               "rap": {"wrap"}, "rot": {"rott"}, "led": {"lead"}, "wax": {"whacks"}, "pun": {"pun"}}


def words_from_data():
    w = (ROOT / "src/data/words.ts").read_text()
    block = w.split("`")[1]
    cvc = [x for x in block.split() if len(x) == 3 and "?" not in x]
    s = (ROOT / "src/data/sightwords.ts").read_text()
    sight = re.findall(r"word: '([^']+)'", s)
    return list(dict.fromkeys(cvc + sight))


class Worker:
    def __init__(self):
        self.p = subprocess.Popen([str(SPEECH), "worker", str(MODEL), "--threads", "8"],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.msgs = {}
        self.ready = threading.Event()
        self.n = 0
        threading.Thread(target=self._read, daemon=True).start()
        if not self.ready.wait(300):
            raise SystemExit("worker did not load")

    def _read(self):
        for line in self.p.stdout:
            try:
                m = json.loads(line)
            except Exception:
                continue
            if m.get("type") == "ready":
                self.ready.set(); continue
            if m.get("type") == "fatal":
                print("FATAL", m); self.ready.set(); continue
            slot = self.msgs.get(m.get("id"))
            if slot is None:
                continue
            if m["type"] == "chunk":
                slot["pcm"].append(base64.b64decode(m["pcm"]))
            elif m["type"] in ("end", "error", "cancelled"):
                slot["final"] = m; slot["ev"].set()

    def req(self, msg, timeout=120):
        self.n += 1
        rid = f"r{self.n}"
        slot = {"pcm": [], "ev": threading.Event()}
        self.msgs[rid] = slot
        self.p.stdin.write(json.dumps(dict(msg, id=rid)) + "\n")
        self.p.stdin.flush()
        if not slot["ev"].wait(timeout):
            raise RuntimeError("timeout")
        if slot["final"]["type"] != "end":
            raise RuntimeError(str(slot["final"]))
        return b"".join(slot["pcm"])

    def close(self):
        self.p.stdin.close()
        self.p.wait(20)


def asr(path):
    r = subprocess.run([str(SPEECH), "asr", "qwen3-asr-0.6b", "--device", "cpu", "--language", "en", str(path)],
                       capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        raise SystemExit("speech recogniser failed: " + r.stderr.strip()[-300:])
    return re.sub(r"[^a-z' ]", "", " ".join(r.stdout.split()).lower()).strip()


def cut(pcm_bytes):
    """Trim leading/trailing silence, short fades, peak-normalise to -1.5 dBFS."""
    x = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32) / 32768
    if not len(x):
        return x
    win = int(SR * 0.01)
    env = np.sqrt(np.convolve(x * x, np.ones(win) / win, mode="same"))
    # Low threshold + long tail: final stops (/t/ /p/ /k/) end in a quiet release
    # burst after a silent closure. An aggressive trim clipped it ("cut" -> "cu").
    thr = max(0.006, env.max() * 0.025)
    idx = np.where(env > thr)[0]
    if not len(idx):
        return x
    a = max(0, idx[0] - int(SR * 0.04))
    b = min(len(x), idx[-1] + int(SR * 0.25))
    y = x[a:b].copy()
    f = int(SR * 0.008)
    y[:f] *= np.linspace(0, 1, f)
    y[-f * 3:] *= np.linspace(1, 0, f * 3)
    peak = np.abs(y).max() or 1
    return y * (0.84 / peak)


def padded(y):
    """What the recogniser hears: the shipped clip with silence round it
    (very short clips with no lead-in are often heard as nothing)."""
    pad = np.zeros(int(SR * 0.4), dtype=np.float32)
    return np.concatenate([pad, y, pad])


def matches(word, heard):
    toks = heard.split()
    return word in toks or bool(SOUNDS_LIKE.get(word, set()) & set(toks))


def write_wav(path, y):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)
    report = json.loads(REPORT.read_text()) if REPORT.exists() else {}
    done = {w for w, t in report.items() if not t["ok"]}   # already tried every take
    todo = sys.argv[1:] or [w for w in words_from_data() if not (OUT / f"{w}.mp3").exists() and w not in done]
    print(f"{len(todo)} words to record")
    if not todo:
        return
    t0 = time.time()
    wk = None
    for word in todo:
        best = None
        # second pass for stubborn words: capitalised text ("Tin.") changes the
        # model's reading enough to get a different, often cleaner, take
        attempts = [(s, f"{word}.", "") for s in SEEDS] + [(s, f"{word.capitalize()}.", "c") for s in SEEDS[:6]]
        for seed, text, tag in attempts:
            raw = RAW / f"{word}_{tag}s{seed}.wav" if tag else RAW / f"{word}_s{seed}.wav"
            if raw.exists():                 # reuse a take we already have
                with wave.open(str(raw)) as w:
                    pcm = w.readframes(w.getnframes())
            else:
                if wk is None:
                    wk = Worker()
                    print(f"model loaded in {time.time() - t0:.0f}s", flush=True)
                    wk.req({"type": "add_voice", "name": "amy", "path": str(VOICE)}, 60)
                pcm = wk.req({"type": "synthesize", "text": text, "voice": "amy", "seed": seed,
                              "top_k": 4097, "max_seconds": 4.0})
                with wave.open(str(raw), "wb") as w:
                    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm)
            y = cut(pcm)
            dur = len(y) / SR
            tmp = RAW / f"_{word}.wav"
            write_wav(tmp, padded(y))
            heard = asr(tmp)
            ok = matches(word, heard) and 0.3 < dur < 1.8
            take = {"seed": seed, "text": text, "heard": heard, "seconds": round(dur, 2), "ok": ok}
            if best is None or (ok and not best["ok"]):
                best = dict(take, y=y)
            if ok:
                break
        take = {k: v for k, v in best.items() if k != "y"}
        write_wav(RAW / f"_{word}.wav", best["y"])
        # an unverified take never ships: the word just stays silent in the game
        # until someone checks the raw takes by ear and copies one in.
        if not take["ok"]:
            (RAW / f"_{word}.wav").unlink(missing_ok=True)
            (OUT / f"{word}.mp3").unlink(missing_ok=True)
            report[word] = take
            REPORT.write_text(json.dumps(report, indent=1, sort_keys=True))
            print(f"CHK {word:8s} heard={take['heard']!r:18s} (not shipped)", flush=True)
            continue
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(RAW / f"_{word}.wav"),
                        "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", str(OUT / f"{word}.mp3")],
                       check=True)
        (RAW / f"_{word}.wav").unlink(missing_ok=True)
        report[word] = take
        REPORT.write_text(json.dumps(report, indent=1, sort_keys=True))
        print(f"{'ok ' if take['ok'] else 'CHK'} {word:8s} heard={take['heard']!r:18s} {take['seconds']}s seed={take['seed']}", flush=True)
    if wk:
        wk.close()
    bad = [w for w, t in report.items() if not t["ok"]]
    print(f"done in {time.time() - t0:.0f}s; {len(bad)} to check by ear: {' '.join(bad)}")


if __name__ == "__main__":
    main()
