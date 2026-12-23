#!/bin/bash
# Sky and planet for the living sector. Needs ComfyUI on :8188.
cd "$(dirname "$0")/.."
K=tools/krea.py
O=art/concepts/living
$K $O/sky.png 1600 640 3201 "Wide panoramic deep space nebula shaped like soft living tissue, folded translucent veils of deep plum, wine and dusky rose, faint warm honey light glowing from inside the folds, a few drifting lime green motes, tiny sharp stars, dark negative space near the middle band, cinematic astrophotography, high dynamic range, no planets, no text"
$K $O/planet.png 1024 1024 3202 "A single colossal living world fully visible and centered, a round space creature covered in deep brain coral folds of coral pink and plum, glowing honey light in the creases, patches of tiny lime green tubes, thin soft glowing rim, lit from the upper left with a dark night side, isolated on pure black background, photorealistic space art, no stars, no text"
echo DONE
