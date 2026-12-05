"""Miniboss "The Maw". Run: blender -b -P tools/blender/boss.py [-- --preview]

Designed silhouette-first (art/silhouettes/picks.png, bottom row): a hunched,
spined leviathan whose whole front is a toothed mouth with the reactor core
glowing inside. The opening jaws ARE the weak-point mechanic, so the
silhouette itself tells the player where to shoot. Faces -X.

Every part has a job:
  jaw_upper / jaw_lower   armoured jaws (nodes, pivots at the hinge) guarding the core
  core                    reactor in the throat — the weak point
  crown_*                 spines along the back (threat display; blown off on death)
  plate_0..5              flank armour, shed one by one as it weakens (sight words fly out)
  vent_*                  cooling slits along the flank — the volley weapon fires from them
  claw_L / claw_R         hooked forelimbs hanging under the jaw
  hatch                   brood hatch on the back where minions launch (socket_tail)
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from kit import *

reset()
R = root("boss")

# ---- body: hunched mass, tallest at the shoulders behind the mouth ------------
BODY = [(-1.7, 1.25, 2.1, -1.9), (-0.8, 1.6, 3.0, -2.3), (0.3, 1.8, 3.35, -2.35),
        (1.4, 1.7, 3.0, -2.1), (2.4, 1.4, 2.3, -1.55), (3.2, 1.0, 1.5, -0.85),
        (3.75, 0.5, 0.7, -0.2), (4.0, 0.06, 0.3, 0.1)]


def body_at(x):
    for a, b in zip(BODY, BODY[1:]):
        if a[0] <= x <= b[0]:
            k = (x - a[0]) / (b[0] - a[0])
            return tuple(a[j] + (b[j] - a[j]) * k for j in (1, 2, 3))
    return BODY[-1][1:] if x > 0 else BODY[0][1:]


body = loft("body", [section(x, w, t, b, 0.45) for x, w, t, b in BODY], ["chitin", "hull_mid"], R)
for p in body.data.polygons:
    if p.normal.z < -0.55:
        p.material_index = 1
subsurf(body, 2)

# overlapping dorsal armour bands (plated, not a smooth blob)
for i, x0 in enumerate((-1.25, -0.25, 0.75, 1.75, 2.7)):
    x1 = x0 + 1.15
    rings = []
    for j in range(5):
        k = j / 4
        x = x0 + (x1 - x0) * k
        w, t, b = body_at(x)
        fl = 1.04 + 0.07 * k * k
        zc = (t + b) / 2
        rings.append(arc_ring(x, w * fl, (t - zc) * fl, 0.12, 10, 170, 16, zc))
    band = loft(f"band_{i}", rings, ["chitin", "chitin_edge"], R)
    for p in band.data.polygons:
        if p.center.x > x1 - 0.18:
            p.material_index = 1
    subsurf(band, 1)

# ---- the mouth ----------------------------------------------------------------
# dark throat cavity the core sits in, so you never see through the head
throat = ellipsoid("throat", -1.6, 1.2, 1.1, 1.25, "hull_dark", R, n=16, rings=10)

core = ellipsoid("core", -2.3, 0.8, 0.8, 0.8, "core", R, n=20, rings=12)
set_origin(core, (-2.3, 0, 0))

def jaw(name, upper):
    s = 1 if upper else -1
    # (x, half-depth, outer edge z, inner (biting) edge z) hinge -> tip
    J = [(-1.1, 1.35, 2.45, 0.62), (-2.0, 1.35, 2.5, 0.6), (-3.0, 1.2, 2.25, 0.58),
         (-3.8, 0.95, 1.8, 0.56), (-4.3, 0.6, 1.35, 0.6), (-4.5, 0.2, 0.95, 0.66)]
    if not upper:
        J = [(x, w * 0.95, o * 0.9, i) for x, w, o, i in J]
    st = []
    for x, w, o, inn in J:
        hi, lo = (o, inn) if upper else (-inn, -o)
        st.append(section(x, w, hi, lo, 0.5))
    ob = loft(name, st, ["chitin", "chitin_edge"], R)
    for p in ob.data.polygons:   # biting edge in the lighter colour
        if (p.center.z < 0.5 and upper) or (p.center.z > -0.5 and not upper):
            p.material_index = 1
    subsurf(ob, 2)
    hinge = (-1.0, 0, 0.65 * s)
    set_origin(ob, hinge)
    # fangs: two rows (front and back of the mouth), long at the front, short at the back
    for row, y in (("f", -0.62), ("b", 0.62)):
        for k, x in enumerate((-1.9, -2.45, -3.0, -3.55, -4.1)):
            L = 0.5 - 0.04 * k if k % 2 == 0 else 0.3
            edge = 0.62
            tri = [(x - 0.14, s * edge), (x + 0.14, s * edge), (x - 0.04, s * (edge - L))]
            if not upper:
                tri = tri[::-1]
            f = plate(f"fang_{name}_{row}{k}", tri, 0.16, "chitin_edge", R, "XZ", y * (1 - k * 0.1), 0.35)
            f.parent = ob
            f.location = (-hinge[0], -hinge[1], -hinge[2])
    return ob

jaw_u = jaw("jaw_upper", True)
jaw_l = jaw("jaw_lower", False)

# brow ridge + eye cluster above the upper jaw
brow = curve_plate("brow", [(-0.6, 2.75), (-1.6, 2.85), (-2.6, 2.6), (-3.3, 2.25)], [0.32, 0.36, 0.26, 0.0], 1.5,
                   "chitin_edge", R, -0.2, 0.25)
bevel(brow, 0.02, 2)
for i, (x, z, y) in enumerate([(-1.9, 2.45, -1.3), (-2.4, 2.35, -1.2), (-1.55, 2.25, -1.35), (-2.1, 2.15, -1.3)]):
    e = ellipsoid(f"eye_{i}", x, 0.11, 0.11, 0.11, "core", R, n=10, rings=6, zc=z)
    for v in e.data.vertices:
        v.co.y += y

# ---- crown of spines along the back, hooked backwards --------------------------
for i, x in enumerate((-1.1, -0.45, 0.2, 0.85, 1.5, 2.15, 2.8, 3.35)):
    w, t, b = body_at(x)
    H = [1.4, 1.9, 2.3, 2.2, 1.9, 1.6, 1.2, 0.9][i]
    base = t - 0.15
    spine = [(x, base), (x + 0.12, base + H * 0.45), (x + 0.4, base + H * 0.85), (x + 0.75, base + H)]
    c = curve_plate(f"crown_{i}", spine, [0.55, 0.38, 0.18, 0.0], 0.22, "chitin" if i % 2 else "chitin_edge", R, 0, 0.3)
    bevel(c, 0.015, 1)
# rear fan: spines radiating out of the haunch
for i in range(5):
    a = math.radians(40 - i * 24)
    bx, bz = 3.4, 0.6
    L = 1.8 - abs(i - 2) * 0.25
    spine = [(bx, bz), (bx + math.cos(a) * L * 0.5, bz + math.sin(a) * L * 0.5 + 0.05),
             (bx + math.cos(a - 0.25) * L, bz + math.sin(a - 0.25) * L)]
    f = curve_plate(f"rearspine_{i}", spine, [0.4, 0.24, 0.0], 0.2, "chitin_edge" if i % 2 else "chitin", R, 0, 0.3)
    bevel(f, 0.012, 1)
# belly spines
for i, x in enumerate((0.5, 1.3, 2.1, 2.8)):
    w, t, b = body_at(x)
    L = 1.0 - i * 0.15
    s = curve_plate(f"bellyspine_{i}", [(x, b + 0.2), (x + 0.25, b - L * 0.5), (x + 0.6, b - L)], [0.4, 0.22, 0.0],
                    0.2, "chitin_edge", R, 0, 0.3)

# ---- forelimb claws under the jaw -----------------------------------------------
for side, y in (("L", 0.9), ("R", -0.9)):
    path = [(-0.5, -1.9), (-0.8, -2.7), (-1.4, -3.25), (-2.1, -3.4), (-2.65, -3.15)]
    c = tube(f"claw_{side}", path, [0.42, 0.34, 0.26, 0.16, 0.02], "chitin", R, n=10, depth=0.9)
    for v in c.data.vertices:
        v.co.y += y
    subsurf(c, 1)
    set_origin(c, (-0.5, y, -1.9))
    for k, (px, pz) in enumerate(path[1:4]):
        sp = curve_plate(f"clawspike_{side}{k}", [(px, pz + 0.1), (px + 0.3, pz + 0.45), (px + 0.65, pz + 0.55)],
                         [0.22, 0.12, 0.0], 0.12, "chitin_edge", R, y)
        sp.parent = c
        sp.location = (0.5, -y, 1.9)

# ---- flank: cooling vents and the shed-able armour plates ------------------------
for row, (z, xs) in enumerate([(0.55, [0.4 + i * 0.42 for i in range(6)])]):
    for i, x in enumerate(xs):
        w, t, b = body_at(x)
        d = -(w * 1.02 + 0.02)
        plate(f"vent_{row}_{i}", [(x - 0.03, z - 0.14), (x + 0.03, z - 0.14), (x + 0.07, z + 0.14), (x + 0.01, z + 0.14)],
              0.08, "vent", R, "XZ", d)
        plate(f"venthood_{row}_{i}", [(x - 0.07, z + 0.18), (x + 0.15, z + 0.2), (x + 0.17, z + 0.27), (x - 0.07, z + 0.25)],
              0.16, "chitin_edge", R, "XZ", d - 0.02)
PLATES = [((-0.1, 1.7), 1.15), ((1.15, 1.75), 1.05), ((2.25, 1.25), 0.9),
          ((0.1, -0.75), 1.05), ((1.35, -0.7), 0.95), ((2.4, -0.45), 0.8)]
for i, ((cx, cz), s) in enumerate(PLATES):
    w, t, b = body_at(cx)
    d = -(w * 1.06 + 0.1)
    pts = [(cx - s * 0.62, cz - s * 0.32), (cx + s * 0.5, cz - s * 0.42), (cx + s * 0.72, cz + s * 0.12),
           (cx + s * 0.35, cz + s * 0.45), (cx - s * 0.5, cz + s * 0.36)]
    p = plate(f"plate_{i}", pts, 0.2, ["chitin"], R, "XZ", d, 0.3)
    bevel(p, 0.03, 2)
    set_origin(p, (cx, d, cz))
    rim = plate(f"platerim_{i}", [(x + (x - cx) * 0.06, z + (z - cz) * 0.06) for x, z in pts], 0.08, "chitin_edge", R, "XZ", d + 0.08)
    rim.parent = p
    rim.location = (-cx, -d, -cz)

# brood hatch on the back (minions launch from here)
hatch = ellipsoid("hatch", 2.2, 0.4, 0.5, 0.2, "core", R, n=12, rings=6, zc=2.35)

# ---- sockets ------------------------------------------------------------------------
empty("socket_core", (-2.4, -0.9, 0.0), R)
empty("socket_mouth", (-4.2, -0.7, 0.0), R)
for i, (x, z) in enumerate([(0.8, 0.55), (1.6, 0.55), (2.4, 0.55), (1.2, 0.55)]):
    empty(f"socket_vent_{i}", (x, -1.8, z), R)
empty("socket_tail", (2.2, -0.4, 2.6), R)

if "--preview" in sys.argv:
    preview("art/previews/boss.png", views=(("side", (0, -10, 0)),))
export("public/models/boss.glb")
