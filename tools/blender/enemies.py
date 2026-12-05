"""Enemy craft. Run: blender -b -P tools/blender/enemies.py [-- --preview]

Both face -X (they fly toward the player). Visual language from
art/concepts/enemy.png: glossy black-violet chitin, overlapping shell plates,
one glowing magenta core. Exports enemy_drone.glb and enemy_swarm.glb.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from kit import *


def arc_ring(x, ry, rz, th, a0, a1, n=12, zc=0.0):
    """Thick arc cross-section (outer arc then inner arc back) around the X axis.
    Angles in degrees, 0 = toward camera (-Y), 90 = up (+Z)."""
    outer, inner = [], []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        outer.append((x, -math.cos(a) * ry, zc + math.sin(a) * rz))
        inner.append((x, -math.cos(a) * (ry - th), zc + math.sin(a) * (rz - th)))
    return outer + inner[::-1]


def ellipsoid(name, cx, rx, ry, rz, material, parent, n=20, rings=12, zc=0.0, pinch=0.0):
    st = []
    for i in range(rings + 1):
        t = -1 + 2 * i / rings
        x = cx + t * rx
        s = math.sqrt(max(0.0, 1 - t * t)) * (1 - pinch * max(0, t))
        st.append([(x, -math.cos(2 * math.pi * k / n) * ry * s, zc + math.sin(2 * math.pi * k / n) * rz * s)
                   for k in range(n)])
    return loft(name, st, material, parent, cap=False, smooth_angle=60)


def body_r(x):
    """Teardrop profile: big head at the front (-X), tapering to the tail."""
    t = (x + 1.0) / 2.15
    t = min(max(t, 0.0), 1.0)
    return 0.12 + 0.36 * math.sin(math.pi * min(1.0, t * 1.6 + 0.12)) ** 0.8 * (1 - 0.55 * t)


def drone():
    reset()
    R = root("drone")
    st = []
    for i in range(15):
        x = -0.95 + i * 0.145
        r = body_r(x)
        st.append([(x, -math.cos(2 * math.pi * k / 18) * r, -0.05 + math.sin(2 * math.pi * k / 18) * r * 0.85)
                   for k in range(18)])
    loft("body", st, "hull_mid", R, smooth_angle=60)
    # overlapping scale plates, front plate becomes a hood over the eye
    for i in range(5):
        x0 = -1.05 + i * 0.40
        span = 0.58 if i == 0 else 0.50
        rings = []
        for j in range(6):
            t = j / 5
            x = x0 + t * span
            r = body_r(min(x, 1.1)) * 1.16 + 0.03 + 0.07 * t * t
            a0 = -18 if i else -40
            rings.append(arc_ring(x, r, r * 1.02, 0.045, a0, 180 - a0, 16, zc=-0.02 + 0.04 * t))
        p = loft(f"shell_{i}", rings, ["chitin", "chitin_edge"], R, smooth_angle=50)
        for poly in p.data.polygons:
            if poly.center.x > x0 + span * 0.93:
                poly.material_index = 1
        bevel(p, 0.008, 1)
    # scythe blades along the ridge, curving backward
    for i in range(4):
        x = -0.7 + i * 0.40
        h = 0.36 - i * 0.05
        base = body_r(x) * 1.1 + 0.06
        pts = [(x - 0.10, 0.0), (x + 0.16, 0.0), (x + 0.02, h * 0.5), (x - 0.22, h), (x - 0.12, h * 0.45)]
        b = plate(f"blade_{i}", pts, 0.035, "chitin", R, "XZ", 0, 0.2)
        b.location = (0, 0, base - 0.02)
        bevel(b, 0.005, 1)
    # the eye, set low under the hood
    ellipsoid("socket", -0.98, 0.12, 0.25, 0.22, "hull_dark", R, zc=-0.14)
    ellipsoid("eye", -1.06, 0.15, 0.19, 0.17, "core", R, zc=-0.14)
    empty("socket_eye", (-1.25, 0, -0.14), R)
    for side, sgn in (("R", -1), ("L", 1)):
        # forward pincers under the eye
        m = plate(f"mandible_{side}", [(-0.55, -0.22), (-0.95, -0.28), (-1.32, -0.42), (-1.18, -0.47), (-0.7, -0.40)],
                  0.05, "chitin_edge", R, "XZ", sgn * 0.17, 0.15)
        bevel(m, 0.006, 1)
        # big belly scythes sweeping back and down
        f = plate(f"fin_{side}", [(-0.2, -0.25), (0.35, -0.22), (1.05, -0.85), (0.9, -0.88), (0.3, -0.52)],
                  0.045, "chitin", R, "XZ", sgn * 0.28, 0.15)
        bevel(f, 0.006, 1)
    hub = lathe("hub", [(1.0, 0.0), (1.04, 0.12), (1.2, 0.13), (1.3, 0.11), (1.34, 0.0)], "hull_mid", 18, parent=R)
    hub.location = (0, 0, -0.02)
    glow = lathe("thruster", [(1.34, 0.0), (1.35, 0.08), (1.37, 0.08)], "core", 18, parent=R)
    glow.location = (0, 0, -0.02)
    empty("socket_engine", (1.4, 0, -0.02), R)
    return R


def swarm():
    reset()
    R = root("swarm")
    # flat manta dart: wide diamond sections, nose at -X
    st = []
    for x, hw, t, b in [(0.75, 0.05, 0.03, -0.03), (0.45, 0.42, 0.09, -0.06), (0.0, 0.62, 0.16, -0.10),
                        (-0.45, 0.32, 0.15, -0.10), (-0.80, 0.08, 0.05, -0.04), (-0.95, 0.01, 0.0, -0.01)]:
        st.append([(x, -hw, 0.0), (x, -hw * 0.45, t), (x, 0, t * 1.15), (x, hw * 0.45, t), (x, hw, 0.0),
                   (x, hw * 0.45, b), (x, 0, b * 1.1), (x, -hw * 0.45, b)])
    body = loft("body", st, ["chitin", "chitin_edge"], R, smooth_angle=40)
    for p in body.data.polygons:
        if abs(p.normal.z) < 0.3:
            p.material_index = 1
    bevel(body, 0.008, 1)
    # swept-back wing hooks (concept: curved scythe fins)
    for side, sgn in (("R", -1), ("L", 1)):
        pts = [(0.05, 0.55), (0.35, 0.6), (0.95, 1.15), (0.85, 1.22), (0.25, 0.78)]
        pts = [(x, sgn * y) for x, y in pts]
        if sgn < 0:
            pts = pts[::-1]
        w = plate(f"hook_{side}", pts, 0.05, "chitin", R, "XY", 0, 0.12)
        th = math.radians(28) * -sgn
        y0 = sgn * 0.5
        w.rotation_euler = (th, 0, 0)
        w.location = (0, y0 - y0 * math.cos(th), -y0 * math.sin(th))
        bevel(w, 0.006, 1)
    # tail spines
    for i, z in enumerate((0.08, -0.08)):
        s = plate(f"spine_{i}", [(0.6, -0.02), (1.25, z * 2.5), (1.3, z * 2.5 + 0.04), (0.6, 0.03)], 0.04,
                  "chitin_edge", R, "XZ", 0)
    # glowing core slit on top + eye
    slit = loft("slit", [[(x, -w, 0.0 + h), (x, 0, 0.03 + h), (x, w, 0.0 + h), (x, 0, -0.02 + h)]
                         for x, w, h in [(0.35, 0.01, 0.08), (0.0, 0.12, 0.17), (-0.35, 0.01, 0.16)]], "core", R)
    eye = ellipsoid("eye", -0.78, 0.1, 0.07, 0.05, "core", R)
    empty("socket_eye", (-0.95, 0, 0), R)
    empty("socket_engine", (0.9, 0, 0), R)
    return R


drone()
if "--preview" in sys.argv:
    preview("art/previews/drone.png", views=(("side", (0, -10, 0)), ("three_q", (3, -8, 3))))
export("public/models/enemy_drone.glb")
swarm()
if "--preview" in sys.argv:
    preview("art/previews/swarm.png", views=(("side", (0, -10, 0)), ("three_q", (3, -8, 3))))
export("public/models/enemy_swarm.glb")
