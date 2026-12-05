"""Player starfighter "Lumen". Run: blender -b -P tools/blender/ship.py

Silhouette (from art/concepts/ship.png): long needle nose, thick rear body,
cockpit hump, twin engine nacelles at the back, swept wings angled DOWN so they
read in a side-on camera, cyan energy seams along the flank.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from kit import *

reset()
R = root("player")

# ---- fuselage: (x, half_width, top, bottom) tail -> nose ------------------
ST = [(-1.30, 0.30, 0.26, -0.22), (-1.05, 0.36, 0.34, -0.27), (-0.60, 0.38, 0.36, -0.27),
      (-0.10, 0.32, 0.30, -0.24), (0.40, 0.24, 0.20, -0.19), (0.90, 0.16, 0.12, -0.14),
      (1.40, 0.09, 0.06, -0.09), (1.80, 0.03, 0.015, -0.035), (1.98, 0.004, -0.01, -0.016)]


def hw_at(x):
    for a, b in zip(ST, ST[1:]):
        if a[0] <= x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0])
            return tuple(a[k] + (b[k] - a[k]) * t for k in (1, 2, 3))
    return ST[-1][1:]


hull = loft("hull", [section(x, w, t, b, 0.38) for x, w, t, b in ST], ["hull_white", "hull_dark"], R)
# Underside and lower flank are dark gunmetal: assign by face normal.
for p in hull.data.polygons:
    if p.normal.z < -0.35 or (p.center.z < -0.12 and abs(p.normal.z) < 0.5):
        p.material_index = 1
bevel(hull, 0.012, 2, 28)

# ---- dorsal spine: a raised armour ridge over the rear body ---------------
SP = [(-1.25, 0.16, 0.38, 0.22), (-0.95, 0.2, 0.46, 0.3), (-0.55, 0.17, 0.44, 0.3), (-0.2, 0.08, 0.33, 0.26)]
spine = loft("spine", [section(x, w, t, b, 0.5) for x, w, t, b in SP], "hull_white", R)
bevel(spine, 0.01, 2)

# ---- canopy -----------------------------------------------------------------
CN = [(-0.42, 0.001, 0.36, 0.34), (-0.30, 0.13, 0.43, 0.30), (-0.02, 0.15, 0.45, 0.28),
      (0.30, 0.11, 0.35, 0.21), (0.55, 0.002, 0.24, 0.18)]
canopy = loft("canopy", [section(x, w, t, b, 0.45) for x, w, t, b in CN], "glass", R, smooth_angle=70)
frame = loft("canopy_frame", [section(x, w * 1.05, t + 0.012, b, 0.45)
                              for x, w, t, b in [(-0.44, 0.02, 0.37, 0.33), (-0.38, 0.15, 0.45, 0.3)]],
             "hull_dark", R)

# ---- engine nacelles (mirrored pair) ------------------------------------------
NP = [(-1.78, 0.150), (-1.74, 0.200), (-1.62, 0.215), (-1.50, 0.205), (-1.30, 0.212),
      (-1.10, 0.190), (-0.92, 0.13), (-0.82, 0.03)]
for side, y in (("R", -0.40), ("L", 0.40)):
    nac = lathe(f"nacelle_{side}", NP, "hull_dark", 28, parent=R)
    nac.location = (0, y, 0.06)
    bevel(nac, 0.008, 1, 40)
    # cooling collar ring in white, and the hot nozzle throat
    col = lathe(f"collar_{side}", [(-1.40, 0.222), (-1.36, 0.232), (-1.16, 0.228), (-1.02, 0.19), (-0.9, 0.12), (-0.86, 0.06)],
                "hull_white", 28, parent=R)
    col.location = (0, y, 0.06)
    hot = lathe(f"nozzle_{side}", [(-1.60, 0.0), (-1.66, 0.10), (-1.70, 0.15), (-1.76, 0.152)],
                "engine_hot", 28, parent=R)
    hot.location = (0, y, 0.06)
    empty(f"socket_engine_{side}", (-1.80, y, 0.06), R)
    # strut joining nacelle to body
    strut = plate(f"strut_{side}", [(-1.35, -0.06), (-0.95, -0.06), (-1.0, 0.13), (-1.3, 0.13)],
                  abs(y) * 0.9, "hull_dark", R, "XZ", y / 2)

# ---- wings: swept delta, anhedral so the tips drop below the hull ------------
WING = [(-0.95, 0.0), (0.25, 0.0), (-0.55, 1.05), (-1.18, 1.32), (-1.30, 1.18)]
for side, sgn in (("R", -1), ("L", 1)):
    pts = [(x, sgn * (0.22 + y)) for x, y in WING]
    if sgn > 0:
        pts = list(reversed(pts))
    w = plate(f"wing_{side}", pts, 0.07, "hull_white", R, "XY", -0.10, 0.12)
    w.rotation_euler = (math.radians(32) * -sgn, 0, 0)
    w.location = (0, sgn * 0.0, -0.04)
    bevel(w, 0.012, 2)
    # dark leading-edge cuff + cyan tip light
    cuff = plate(f"wingcuff_{side}", [(x, sgn * (0.22 + y)) for x, y in
                                      ([(0.25, 0.0), (0.05, 0.0), (-0.68, 0.98), (-0.55, 1.05)] if sgn < 0 else
                                       [(-0.55, 1.05), (-0.68, 0.98), (0.05, 0.0), (0.25, 0.0)])],
                 0.085, "hull_dark", R, "XY", -0.10)
    cuff.rotation_euler = w.rotation_euler
    tip = plate(f"wingtip_{side}", [(x, sgn * (0.22 + y)) for x, y in
                                    ([(-1.30, 1.18), (-1.18, 1.32), (-1.08, 1.27), (-1.2, 1.12)] if sgn < 0 else
                                     [(-1.2, 1.12), (-1.08, 1.27), (-1.18, 1.32), (-1.30, 1.18)])],
                0.09, "seam_cyan", R, "XY", -0.10)
    tip.rotation_euler = w.rotation_euler

# ---- cyan energy seams: thin strips that follow the hull flank -----------------
def seam(name, xs, zf, depth_pad=0.006, h=0.022):
    """A seam running along the flank. zf(x) gives the height; width follows the hull."""
    rings = []
    for x in xs:
        w, t, b = hw_at(x)
        z = zf(x, t, b)
        y = -(w + depth_pad)
        rings.append([(x, y - 0.004, z - h / 2), (x, y + 0.012, z - h / 2),
                      (x, y + 0.012, z + h / 2), (x, y - 0.004, z + h / 2)])
    s = loft(name, rings, "seam_cyan", R)
    mirror_y(s)
    return s

xs = [-1.18 + i * 0.12 for i in range(26)]
seam("seam_flank", [x for x in xs if x < 1.55], lambda x, t, b: b + (t - b) * (0.52 + 0.08 * math.tanh((x - 0.2) * 2)))
seam("seam_low", [x for x in xs if -0.9 < x < 0.6], lambda x, t, b: b + (t - b) * 0.22, h=0.016)

# ---- flank chine: a knife-edge ledge running from the wing root to the nose ----
CH = []
for x in [-0.9 + i * 0.15 for i in range(19)]:
    if x > 1.75: break
    w, tt, b = hw_at(x)
    z = b + (tt - b) * 0.40
    flare = 0.07 * (1 - max(0, x - 0.2) / 1.6)
    CH.append([(x, -(w - 0.02), z - 0.025), (x, -(w + flare), z), (x, -(w - 0.02), z + 0.018),
               (x, -(w - 0.05), z)])
chine = loft("chine", CH, "hull_white", R)
mirror_y(chine)
bevel(chine, 0.006, 1)

# ---- flank armour plate: a raised white panel over the rear body -------------
AP = []
for x in [-1.15 + i * 0.1 for i in range(13)]:
    w, tt, b = hw_at(x)
    z0 = b + (tt - b) * 0.45
    z1 = tt - 0.04 - max(0, x + 0.2) * 0.12
    AP.append([(x, -(w + 0.002), z0), (x, -(w + 0.035), z0 + 0.03), (x, -(w + 0.035), z1 - 0.02), (x, -(w - 0.01), z1)])
armour = loft("armour", AP, "hull_white", R)
mirror_y(armour)
bevel(armour, 0.008, 1)

# ---- twin tail fins, canted outward, and small forward canards -----------------
for side, sgn in (("R", -1), ("L", 1)):
    fin = plate(f"fin_{side}", [(-1.32, 0.0), (-0.85, 0.0), (-1.18, 0.40), (-1.36, 0.44)], 0.045,
                "hull_white", R, "XZ", 0, 0.1)
    fin.location = (0, sgn * 0.17, 0.36)
    fin.rotation_euler = (math.radians(22) * -sgn, 0, 0)
    bevel(fin, 0.008, 1)
    finl = plate(f"finlight_{side}", [(-1.34, 0.40), (-1.18, 0.37), (-1.17, 0.40), (-1.35, 0.445)], 0.05,
                 "seam_cyan", R, "XZ", 0)
    finl.location = fin.location
    finl.rotation_euler = fin.rotation_euler
    can = plate(f"canard_{side}", [(0.55, 0.0), (0.85, 0.0), (0.58, sgn * 0.32), (0.48, sgn * 0.30)]
                if sgn > 0 else [(0.48, sgn * 0.30), (0.58, sgn * 0.32), (0.85, 0.0), (0.55, 0.0)],
                0.035, "hull_dark", R, "XY", 0)
    can.location = (0, sgn * 0.17, -0.03)
    can.rotation_euler = (math.radians(18) * -sgn, 0, 0)

# ---- chin intake: dark recessed scoop under the forward body ---------------------
intake = loft("intake", [section(x, w, t, b, 0.3) for x, w, t, b in
                         [(-0.55, 0.26, -0.18, -0.33), (0.0, 0.24, -0.16, -0.31), (0.35, 0.12, -0.15, -0.2)]],
              "hull_dark", R)
bevel(intake, 0.01, 1)
glowslot = plate("intake_glow", [(-0.52, -0.30), (-0.05, -0.28), (-0.05, -0.25), (-0.52, -0.27)],
                 0.40, "seam_cyan", R, "XZ", 0)

# ---- sockets the game reads ------------------------------------------------------
empty("socket_gun", (2.0, 0, -0.01), R)
empty("socket_trail", (-1.9, 0, 0.05), R)

if "--preview" in sys.argv:
    preview("art/previews/ship.png", views=(("side", (0, -10, 0)), ("three_q", (-3, -8, 3)), ("top", (0, -2, 10))))
export("public/models/player.glb")
