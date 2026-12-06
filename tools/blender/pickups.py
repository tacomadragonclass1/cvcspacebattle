"""Power capsule. Run: blender -b -P tools/blender/pickups.py [-- --preview]

CAPSULE — the missile power-up. A ship-built object, so it uses the player's
language (white ceramic + cyan seams), with a hot orange core band so it reads
as "power" and as different from the gold sight-word tokens. Tumbles in game.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from kit import *


def capsule():
    reset()
    R = root("capsule")
    # pill shell in two halves with a gap for the glowing band
    for nm, a, b in (("shell_L", -0.95, -0.12), ("shell_R", 0.12, 0.95)):
        prof = []
        for i in range(9):
            t = i / 8
            x = a + (b - a) * t
            r = 0.5 * math.sqrt(max(0.0, 1 - (abs(x) / 0.95) ** 2.6)) + 0.002
            prof.append((x, r))
        s = lathe(nm, prof, "hull_white", 24, parent=R)
        bevel(s, 0.01, 1)
    lathe("band", [(-0.14, 0.0), (-0.14, 0.44), (0.14, 0.44), (0.14, 0.0)], "engine_hot", 24, parent=R)
    for i, x in enumerate((-0.6, 0.6)):
        lathe(f"seam_{i}", [(x - 0.03, 0.41), (x - 0.03, 0.43), (x + 0.03, 0.43), (x + 0.03, 0.41)], "seam_cyan", 24, parent=R)
    # three small fins round the middle
    for i in range(3):
        f = plate(f"fin_{i}", [(-0.18, 0.4), (0.18, 0.4), (0.06, 0.72), (-0.08, 0.72)], 0.07, "hull_dark", R, "XZ", 0, 0.2)
        f.rotation_euler = (2 * math.pi * i / 3, 0, 0)
    return R


capsule()
if "--preview" in sys.argv:
    preview("art/previews/capsule.png")
export("public/models/capsule.glb")
