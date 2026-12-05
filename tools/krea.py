#!/usr/bin/env python3
"""Render one Krea 2 image through the local ComfyUI (:8188).

Usage: tools/krea.py OUT.png WIDTH HEIGHT SEED "prompt text" [steps]

Why PreviewImage and not SaveImage: everything under ComfyUI/output is pushed
to Google Drive by the coloring timer. Preview images go to ComfyUI/temp, which
is never synced, and we copy the result straight into this repo.

It claims the shared `krea` model family in ~/.local/share/coloring-web/mode.json
exactly like the :8777/:8781 consoles do, so they don't restart ComfyUI under us.
"""
import json, sys, time, urllib.request, urllib.parse, pathlib

COMFY = "http://127.0.0.1:8188"
MODE = pathlib.Path.home() / ".local/share/coloring-web/mode.json"


def post(path, payload):
    req = urllib.request.Request(COMFY + path, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def get(path):
    with urllib.request.urlopen(COMFY + path, timeout=30) as r:
        return r.read()


def graph(prompt, w, h, seed, steps):
    return {
        "1": {"class_type": "CLIPLoader", "inputs": {
            "clip_name": "qwen3vl_4b_fp8_scaled.safetensors", "type": "krea2", "device": "cpu"}},
        "2": {"class_type": "UNETLoader", "inputs": {
            "unet_name": "krea2_turbo_fp8_scaled.safetensors", "weight_dtype": "default"}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_vae.safetensors"}},
        "7": {"class_type": "EmptySD3LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["1", 0], "text": prompt}},
        "11": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}},
        "8": {"class_type": "KSampler", "inputs": {
            "model": ["2", 0], "seed": seed, "steps": steps, "cfg": 1.0,
            "sampler_name": "euler", "scheduler": "simple",
            "positive": ["5", 0], "negative": ["11", 0], "latent_image": ["7", 0], "denoise": 1.0}},
        "9": {"class_type": "VAEDecodeTiled", "inputs": {
            "samples": ["8", 0], "vae": ["4", 0], "tile_size": 512, "overlap": 64,
            "temporal_size": 64, "temporal_overlap": 8}},
        "10": {"class_type": "PreviewImage", "inputs": {"images": ["9", 0]}},
    }


def main():
    out, w, h, seed, prompt = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
    steps = int(sys.argv[6]) if len(sys.argv) > 6 else 8
    try:
        mode = json.loads(MODE.read_text()).get("mode")
    except Exception:
        mode = None
    if mode not in (None, "krea"):
        sys.exit(f"ComfyUI holds the '{mode}' family; refusing to fight the consoles")
    MODE.write_text(json.dumps({"mode": "krea", "at": time.time()}))
    pid = post("/prompt", {"prompt": graph(prompt, w, h, seed, steps)})["prompt_id"]
    t0 = time.time()
    while True:
        time.sleep(2)
        hist = json.loads(get("/history/" + pid))
        if pid in hist:
            entry = hist[pid]
            if entry.get("status", {}).get("status_str") == "error":
                sys.exit("render failed: " + json.dumps(entry["status"])[:800])
            imgs = entry["outputs"]["10"]["images"]
            q = urllib.parse.urlencode({"filename": imgs[0]["filename"],
                                        "subfolder": imgs[0]["subfolder"], "type": imgs[0]["type"]})
            pathlib.Path(out).write_bytes(get("/view?" + q))
            print(f"{out}  {time.time() - t0:.0f}s")
            return
        if time.time() - t0 > 900:
            sys.exit("timeout")


if __name__ == "__main__":
    main()
