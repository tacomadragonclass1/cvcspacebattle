#!/usr/bin/env python3
"""Voice review: keep or toss each recorded word, or swap in a better take.

    python3 tools/voice_review/server.py      ->  http://127.0.0.1:4192

Decisions apply to the game immediately:
  keep   the shipped clip stays
  toss   the clip moves to art/voice/tossed/ and the word goes silent in the game
  take   a raw take is trimmed/levelled exactly like tools/make_voice.py and
         becomes the shipped clip (public/audio/words/<word>.mp3)
Every decision is saved in art/voice/review.json.
"""
import json, re, shutil, subprocess, sys, wave
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import make_voice as mv  # noqa: E402  (cut / write_wav / words_from_data)

OUT = ROOT / "public/audio/words"
RAW = ROOT / "art/voice/raw"
TOSSED = ROOT / "art/voice/tossed"
REVIEW = ROOT / "art/voice/review.json"
REPORT = ROOT / "art/voice/report.json"
PORT = 4192


def load(p, default):
    try:
        return json.loads(p.read_text())
    except Exception:
        return default


def takes_for(word):
    pat = re.compile(rf"^{re.escape(word)}_(c?)s(\d+)\.wav$")
    out = []
    for f in sorted(RAW.iterdir()):
        m = pat.match(f.name)
        if m:
            out.append({"file": f.name, "label": ("Cap " if m.group(1) else "") + "seed " + m.group(2)})
    return out


def state():
    report = load(REPORT, {})
    review = load(REVIEW, {})
    words = []
    for w in mv.words_from_data():
        r = report.get(w, {})
        shipped_seed = r.get("seed")
        shipped_text = r.get("text", f"{w}.")
        shipped_file = None
        if shipped_seed is not None:
            tag = "c" if shipped_text[:1].isupper() else ""
            shipped_file = f"{w}_{tag}s{shipped_seed}.wav"
        words.append({
            "word": w,
            "kind": "",
            "shipped": (OUT / f"{w}.mp3").exists(),
            "shippedTake": shipped_file,
            "heard": r.get("heard", ""),
            "asrOk": r.get("ok", False),
            "takes": takes_for(w),
            "decision": review.get(w),
        })
    cvc = set(re.findall(r"\b[a-z]{3}\b", (ROOT / "src/data/words.ts").read_text().split("`")[1]))
    for x in words:
        x["kind"] = "cvc" if x["word"] in cvc else "sight"
    return {"words": words}


def apply(word, verdict, take=None):
    review = load(REVIEW, {})
    mp3 = OUT / f"{word}.mp3"
    TOSSED.mkdir(parents=True, exist_ok=True)
    if verdict == "keep":
        if not mp3.exists():
            raise ValueError("nothing shipped to keep — pick a take instead")
        review[word] = {"verdict": "keep"}
    elif verdict == "toss":
        if mp3.exists():
            shutil.move(str(mp3), str(TOSSED / f"{word}.mp3"))
        review[word] = {"verdict": "toss"}
    elif verdict == "take":
        src = RAW / Path(take or "").name
        if not re.fullmatch(rf"{re.escape(word)}_c?s\d+\.wav", src.name) or not src.exists():
            raise ValueError("no such take")
        with wave.open(str(src)) as w:
            pcm = w.readframes(w.getnframes())
        tmp = RAW / f"_{word}.wav"
        mv.write_wav(tmp, mv.cut(pcm))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(tmp), "-ac", "1", "-ar", "44100",
                        "-c:a", "libmp3lame", "-b:a", "96k", str(mp3)], check=True)
        tmp.unlink(missing_ok=True)
        review[word] = {"verdict": "take", "take": src.name}
    elif verdict == "undo":
        review.pop(word, None)
        back = TOSSED / f"{word}.mp3"
        if back.exists() and not mp3.exists():
            shutil.move(str(back), str(mp3))
    else:
        raise ValueError("unknown verdict")
    REVIEW.write_text(json.dumps(review, indent=1, sort_keys=True))
    return review.get(word)


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        p = self.path.split("?")[0]
        if p in ("/", "/index.html"):
            return self._send(200, (HERE / "page.html").read_bytes(), "text/html; charset=utf-8")
        if p == "/api/state":
            return self._send(200, state())
        m = re.fullmatch(r"/raw/([a-z]+_c?s\d+\.wav)", p)
        if m and (RAW / m.group(1)).exists():
            return self._send(200, (RAW / m.group(1)).read_bytes(), "audio/wav")
        m = re.fullmatch(r"/shipped/([a-z]+)\.mp3", p)
        if m and (OUT / f"{m.group(1)}.mp3").exists():
            return self._send(200, (OUT / f"{m.group(1)}.mp3").read_bytes(), "audio/mpeg")
        self._send(404, {"error": "not found"})

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            req = json.loads(self.rfile.read(n) or b"{}")
            d = apply(req.get("word", ""), req.get("verdict", ""), req.get("take"))
            self._send(200, {"ok": True, "decision": d, "shipped": (OUT / f"{req.get('word')}.mp3").exists()})
        except Exception as e:
            self._send(400, {"error": str(e)})


if __name__ == "__main__":
    print(f"voice review on http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
