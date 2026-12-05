"""Enemy craft. Run: blender -b -P tools/blender/enemies.py [-- --preview]

Designed silhouette-first from art/silhouettes/picks.png. Both face -X.

DRONE "Hooded Pincer" — round armoured mass + claw.
  hood     heavy dome of overlapping chitin, serrated rear fan (armour)
  pincer   two-jaw claw slung under the head; the weapon emitter glows in its
           throat (socket_eye); jaws are nodes claw_upper / claw_lower
  abdomen  ribbed body under the hood, two thruster vents at the rear
  eyes     small sensor cluster under the brow

SWARM "Crescent" — thin and fast.
  a dart-shaped nose, a vertical scythe crescent wrapped round it with an
  energy edge along the inside curve, three tail spikes.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from kit import *


def drone():
    reset()
    R = root("drone")
    # ---- hood: lofted thick dome, subdivided to an organic shell --------------
    HOOD = [  # x, half-depth, half-height, centre z
        (-1.00, 0.45, 0.30, 0.10), (-0.75, 0.70, 0.62, 0.18), (-0.40, 0.85, 0.86, 0.22),
        (0.00, 0.88, 0.95, 0.22), (0.40, 0.82, 0.86, 0.20), (0.75, 0.66, 0.66, 0.18),
        (1.00, 0.46, 0.42, 0.18)]
    def prof(x):
        for a, b in zip(HOOD, HOOD[1:]):
            if a[0] <= x <= b[0]:
                k = (x - a[0]) / (b[0] - a[0])
                return tuple(a[j] + (b[j] - a[j]) * k for j in (1, 2, 3))
        return HOOD[-1][1:] if x > 0 else HOOD[0][1:]
    # overlapping armour segments, front to back; each rear edge flares out and
    # lifts over the next one, so the shell reads as plated, not as a helmet
    SEG = [(-1.02, -0.45), (-0.55, 0.0), (-0.1, 0.45), (0.35, 0.9), (0.75, 1.08)]
    for i, (x0, x1) in enumerate(SEG):
        rings = []
        for j in range(5):
            k = j / 4
            x = x0 + (x1 - x0) * k
            ry, rz, zc = prof(x)
            fl = 1.0 + 0.09 * k * k + (0.04 if i % 2 else 0)
            rings.append(arc_ring(x, ry * fl, rz * fl, 0.09, -24, 204, 16, zc + 0.03 * k))
        seg = loft(f"shell_{i}", rings, ["chitin", "chitin_edge"], R)
        for p in seg.data.polygons:
            if p.center.x > x1 - (x1 - x0) * 0.12:
                p.material_index = 1
        subsurf(seg, 1)
        bevel(seg, 0.01, 1)
    # dorsal keel: a raised ridge down the centre line
    keel = curve_plate("keel", [(-0.9, 0.62), (-0.4, 1.12), (0.1, 1.22), (0.6, 1.08), (0.95, 0.8)],
                       [0.05, 0.12, 0.13, 0.1, 0.0], 0.12, "chitin_edge", R, 0, 0.3)
    bevel(keel, 0.01, 1)
    # serrated rear fan: scale blades radiating up and back
    for i in range(5):
        a = math.radians(70 - i * 26)
        bx, bz = 0.75 + math.cos(a) * 0.35, 0.18 + math.sin(a) * 0.55
        L = 0.75 - abs(i - 1.5) * 0.08
        tip = (bx + math.cos(a - 0.35) * L, bz + math.sin(a - 0.35) * L)
        spine = [(bx, bz), ((bx + tip[0]) / 2 + 0.05, (bz + tip[1]) / 2), tip]
        f = curve_plate(f"fan_{i}", spine, [0.42, 0.28, 0.0], 0.10, "chitin" if i % 2 else "chitin_edge", R, 0, 0.2)
        bevel(f, 0.01, 1)
    # brow ridge over the eyes
    brow = curve_plate("brow", [(-0.55, 0.38), (-0.9, 0.26), (-1.2, 0.05)], [0.22, 0.16, 0.0], 0.75,
                       "chitin_edge", R, 0, 0.25)
    bevel(brow, 0.015, 2)
    # ---- head + sensor eyes under the brow -------------------------------------
    head = ellipsoid("head", -0.62, 0.42, 0.42, 0.32, "hull_mid", R, zc=-0.05)
    subsurf(head, 1)
    for i, (x, z, y) in enumerate([(-0.98, 0.04, -0.2), (-0.98, 0.04, 0.2), (-0.92, -0.1, -0.3), (-0.92, -0.1, 0.3)]):
        e = ellipsoid(f"eye_{i}", x, 0.07, 0.07, 0.07, "core", R, n=10, rings=6, zc=z)
        for v in e.data.vertices:
            v.co.y += y
    # ---- abdomen: ribbed segments under the hood --------------------------------
    for i, x in enumerate((-0.15, 0.22, 0.56)):
        r = 0.42 - i * 0.07
        seg = ellipsoid(f"rib_{i}", x, 0.2, r, r * 0.8, "hull_mid", R, zc=-0.22 - i * 0.02)
        subsurf(seg, 1)
    for side, y in (("L", 0.2), ("R", -0.2)):
        v = lathe(f"vent_{side}", [(0.78, 0.0), (0.8, 0.11), (0.95, 0.12), (1.0, 0.08), (0.98, 0.0)], "hull_dark", 14, parent=R)
        v.location = (0, y, -0.28)
        g = lathe(f"ventglow_{side}", [(0.99, 0.0), (1.0, 0.075), (1.01, 0.075)], "core", 14, parent=R)
        g.location = (0, y, -0.28)
    # ---- pincer: the weapon. Lower scoop jaw + upper hook, pivots at the head ---
    low_spine = [(-0.35, -0.42), (-0.8, -0.62), (-1.3, -0.62), (-1.72, -0.45), (-1.9, -0.22)]
    low = curve_plate("claw_lower", low_spine, [0.44, 0.48, 0.42, 0.26, 0.0], 0.4, "chitin", R, 0, 0.18)
    bevel(low, 0.03, 2)
    set_origin(low, (-0.35, 0, -0.42))
    for k, x in enumerate((-0.85, -1.15, -1.45)):
        tz = -0.47 if k < 2 else -0.40
        t = plate(f"tooth_l{k}", [(x - 0.08, tz), (x + 0.08, tz), (x - 0.02, tz + 0.2)], 0.12, "chitin_edge", R, "XZ", 0)
        t.parent = low
        t.location = (0.35, 0, 0.42)
    up_spine = [(-0.5, -0.2), (-0.95, -0.24), (-1.3, -0.34), (-1.45, -0.46)]
    up = curve_plate("claw_upper", up_spine, [0.3, 0.28, 0.17, 0.0], 0.32, "chitin_edge", R, 0, 0.18)
    bevel(up, 0.025, 2)
    set_origin(up, (-0.5, 0, -0.2))
    throat = ellipsoid("throat_core", -0.62, 0.14, 0.14, 0.14, "core", R, n=12, rings=8, zc=-0.36)
    empty("socket_eye", (-0.95, 0, -0.38), R)
    # ---- legs: three thin hooked legs trailing under the body -------------------
    for i, x in enumerate((-0.1, 0.2, 0.5)):
        leg = tube(f"leg_{i}", [(x, -0.4), (x + 0.12, -0.72), (x + 0.32, -0.9), (x + 0.5, -0.95)],
                   [0.06, 0.05, 0.035, 0.005], "hull_dark", R, n=6)
    empty("socket_engine", (1.05, 0, -0.28), R)
    return R


def swarm():
    reset()
    R = root("swarm")
    # dart nose: elongated lozenge, smooth
    body = ellipsoid("body", -0.2, 0.85, 0.24, 0.2, "chitin", R, n=10, rings=10, x_sharp=0.6)
    subsurf(body, 2)
    # vertical crescent blade wrapping round the body
    top = [(0.15, 0.0), (0.12, 0.45), (0.3, 0.95), (0.62, 1.38), (1.05, 1.62)]
    bot = [(x, -z) for x, z in top]
    for nm, sp in (("crescent_top", top), ("crescent_bot", bot)):
        c = curve_plate(nm, sp, [0.55, 0.48, 0.36, 0.22, 0.0], 0.09, "chitin_edge", R, 0, 0.2)
        bevel(c, 0.008, 1)
        # energy edge along the inner (trailing) curve
        edge = [(x + 0.2, z * 0.96) for x, z in sp[1:]]
        e = curve_plate(nm + "_glow", edge, [0.05, 0.05, 0.04, 0.0], 0.11, "core", R, 0)
    # spine plate over the body where the crescent joins
    collar = curve_plate("collar", [(0.45, 0.1), (0.05, 0.22), (-0.35, 0.18)], [0.18, 0.2, 0.0], 0.34, "chitin", R, 0, 0.3)
    bevel(collar, 0.012, 1)
    # three tail spikes
    for i, z in enumerate((0.16, 0.0, -0.16)):
        L = 1.35 if i == 1 else 1.1
        s = curve_plate(f"spike_{i}", [(0.45, z * 0.6), (0.9, z * 1.3), (L, z * 2.0)], [0.09, 0.05, 0.0], 0.06,
                        "chitin_edge", R, 0)
    # eye + engine
    ellipsoid("eye", -0.92, 0.09, 0.08, 0.06, "core", R, n=10, rings=6, zc=0.02)
    empty("socket_eye", (-1.05, 0, 0.02), R)
    empty("socket_engine", (0.55, 0, 0), R)
    return R


drone()
if "--preview" in sys.argv:
    preview("art/previews/drone.png", views=(("side", (0, -10, 0)),))
export("public/models/enemy_drone.glb")
swarm()
if "--preview" in sys.argv:
    preview("art/previews/swarm.png", views=(("side", (0, -10, 0)),))
export("public/models/enemy_swarm.glb")
