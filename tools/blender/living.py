"""The living sector's creatures. Run: blender -b -P tools/blender/living.py [-- name ...]

From art/concepts/living/*.png. Each is one fused skin (flesh.py) plus eyes.
All motion (swimming, curling, blinking, watching the ship) is in the shaders
`living` and `eye` in src/render/Materials.ts.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from kit import reset, root, empty, export, mat
from flesh import Flesh, curl, taper


def eyeball(name, c, r, parent, flex=0.0, phase=0.0, seg=20):
    """A smooth ball. It carries its stalk's flex and phase, so it rides the stalk's motion."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2 + 2, radius=r, location=(0, 0, 0))
    ob = bpy.context.object
    ob.name = name
    me = ob.data
    me.transform(__import__("mathutils").Matrix.Translation(c))
    me.shade_smooth()
    me.materials.clear(); me.materials.append(mat("eye_" + parent.name))
    col = me.color_attributes.new("skin", "FLOAT_COLOR", "POINT")
    col.data.foreach_set("color", np.tile(np.float32([1, 0, 0, flex]), len(me.vertices)))
    me.color_attributes.active_color = col
    uv = me.uv_layers.active or me.uv_layers.new(name="skin")
    uv.data.foreach_set("uv", np.tile(np.float32([0, phase]), len(me.loops)))
    ob.parent = parent
    return ob


def join_eyes(parent):
    """All of a creature's eyes in one mesh: one draw call, however many are looking."""
    obs = [o for o in parent.children if o.type == "MESH" and o.name.startswith("eye")]
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    obs[0].name = "eyes"


def lid_ring(f, c, axis, r, thick, k=0.06, n=22, **kw):
    """A fleshy rim round an eye: a closed stroke in the plane facing `axis`."""
    a = np.array(axis, float); a /= np.linalg.norm(a)
    u = np.cross(a, (0, 0, 1)); u /= np.linalg.norm(u)
    v = np.cross(u, a)
    pts = [np.array(c) + a * r * 0.42 + (u * math.cos(t) + v * math.sin(t)) * r * 0.93 for t in np.linspace(0, 2 * math.pi, n)]
    # heavier above: a brow
    f.stroke(pts, [thick * (1 + 0.55 * max(0, -math.sin(t) if v[2] < 0 else math.sin(t))) for t in np.linspace(0, 2 * math.pi, n)], k, **kw)


# ================================================================ GAZER
# One idea: it is LOOKING at you. A squat body, one enormous eye, a crown of
# eyestalks that all turn to follow the ship.
def gazer():
    R = root("gazer")
    f = Flesh((-2.1, -1.5, -1.9), (2.1, 1.5, 2.3), 0.027)
    f.blob((0.05, 0.05, 0.0), (0.66, 0.6, 0.72), 0.1)
    f.blob((0.15, 0.1, 0.42), (0.5, 0.48, 0.42), 0.2)
    EYE, AX = np.array((-0.36, -0.42, 0.12)), (-0.62, -0.75, 0.1)
    f.blob(EYE + np.array((0.08, 0.1, 0)), 0.44, 0.16)
    # stalks: (angle round the crown, lean, length, thickness)
    stalks = [(-68, .95, .75, .085), (-40, .8, 1.05, .1), (-16, .55, 1.2, .11), (8, .35, 1.35, .12), (30, .5, 1.15, .1),
              (54, .75, 1.0, .1), (78, .95, .85, .085), (102, 1.1, .7, .075), (-92, 1.1, .55, .065)]
    eyes = []
    for i, (deg, lean, ln, th) in enumerate(stalks):
        a = math.radians(deg)
        depth = -0.42 if i % 3 == 0 else (0.35 if i % 3 == 1 else -0.05)
        d = np.array((math.sin(a), depth, math.cos(a) + 0.15))
        s = np.array((0.08, 0.05, 0.12)) + d / np.linalg.norm(d) * 0.5
        p = curl(s, d, ln, bend=(-math.sin(a) * 0.7, -0.15, 0.95), n=12, wobble=0.35, seed=i)
        ph = (i * 0.37) % 1
        f.stroke(p, taper(th * 1.55, th * 0.72, 13), 0.13, flex=(0, 0.75), tint=(0, 0.75), glow=(0, 0.12), phase=ph)
        r = th * 1.62
        tip = p[-1] + (p[-1] - p[-2]) / np.linalg.norm(p[-1] - p[-2]) * r * 0.55
        f.blob(tip, r * 1.13, 0.07, flex=0.75, tint=0.8, phase=ph)
        f.cut(tip + np.array((-0.62, -0.75, 0.1)) * r * 0.95, r * 0.9, 0.03)
        eyes.append((tip + np.array((-0.3, -0.4, 0.05)) * r * 0.42, r * 0.98, ph))
    # tentacles: roll out from under the body and curl up at the tips
    for i in range(8):
        a = 2 * math.pi * i / 8 + 0.35
        d = np.array((math.cos(a), math.sin(a) * 0.75, -0.95))
        s = np.array((0.05, 0.05, -0.38)) + d * 0.28
        out = np.array((math.cos(a), math.sin(a) * 0.7, 0))
        p = [s]; h = d / np.linalg.norm(d)
        for j in range(22):                      # a real spiral: turn rate grows toward the tip
            t = j / 21
            turn = 0.05 + 0.34 * t * t
            up = np.array((0, 0, 1.0))
            side = out / np.linalg.norm(out)
            ang = math.atan2(h @ up, h @ side) + turn
            h = side * math.cos(ang) + up * math.sin(ang)
            p.append(p[-1] + h * (0.105 - 0.05 * t))
        rr = [0.17 * (1 - 0.8 * (j / 22) ** 0.8) * (1 + 0.07 * math.sin(j * 2.6)) for j in range(23)]
        f.stroke(p, rr, 0.14, flex=(0.05, 0.6), tint=(0, 0.9), glow=(0, 0.35), phase=(i * 0.23) % 1)
    lid_ring(f, EYE, AX, 0.42, 0.075, tint=(0.35, 0.35))
    f.cut(EYE + np.array(AX) * 0.16, 0.39, 0.03)
    # warts on the crown and back, and soft wrinkles round the trunk
    rng = np.random.default_rng(4)
    for i in range(26):
        v = rng.normal(size=3); v /= np.linalg.norm(v)
        if v @ np.array((-0.62, -0.75, 0.1)) > 0.45: continue
        f.blob(np.array((0.08, 0.07, 0.12)) + v * np.array((0.66, 0.6, 0.78)), rng.uniform(0.03, 0.075), 0.07, tint=0.7, glow=rng.uniform(0, 0.9))
    f.carve(lambda X, Y, Z, F: 0.011 * np.sin(Z * 38 + 2.5 * np.sin(X * 5) + 2 * np.sin(Y * 6)) * (1 - np.clip(F.at["tint"] * 1.5, 0, 1)) * (Z < 0.35))
    f.skin("skin", mat("living_gazer"), R, 16000)
    eyeball("eye_main", EYE, 0.4, R, seg=32)
    for i, (c, r, ph) in enumerate(eyes):
        eyeball(f"eye_{i}", c, r, R, 0.75, ph, 14)
    empty("socket_eye", (-0.72, -0.8, 0.16), R)
    return R


# ================================================================ SLUG
# A flying nudibranch: a coat of glowing fingers that ripples as it swims, and
# a wavy mantle hem. The fingers are its weapon AND the thing you shoot off.
def slug():
    R = root("slug")
    f = Flesh((-2.3, -1.2, -1.2), (2.5, 1.2, 1.75), 0.027)
    spine = lambda t: np.array((-1.35 + 2.95 * t, 0, 0.16 * math.sin(t * math.pi * 1.15) - 0.28 * t * t))
    N = 16
    f.stroke([spine(i / N) for i in range(N + 1)],
             [0.3 + 0.17 * math.sin(math.pi * min(1, (i / N) * 1.35 + 0.1)) - 0.24 * (i / N) ** 2 for i in range(N + 1)], 0.1,
             flex=(0.0, 0.35))
    # mantle hem: two deep ruffles, near side and far side
    for sgn in (-1, 1):
        # a real sheet: many overlapping strokes, the wave deepening toward the free edge
        for row in range(9):
            q = row / 8
            p = []
            for i in range(121):
                t = i / 120
                env = math.sin(math.pi * min(1, t * 1.08 + 0.02)) ** 0.5
                wave = math.sin(t * 40 + sgn + 1.2 * math.sin(t * 9)) * q ** 1.4
                p.append(spine(0.02 + 0.97 * t) + np.array((0.05 * wave, sgn * (0.3 + 0.52 * q) * env, -0.12 - 0.1 * q + 0.1 * wave * env)))
            f.stroke(p, [0.055 - 0.018 * q] * 121, 0.07, flex=(0.05 + 0.3 * q,) * 2, tint=(0.9 * q ** 2,) * 2, phase=0.2 + 0.1 * sgn)
    # cerata: overlapping rows of fat fingers, swept back
    rng = np.random.default_rng(7)
    for r in range(11):
        t = 0.2 + 0.7 * r / 10
        s = spine(t)
        size = 0.62 + 0.5 * math.sin(math.pi * min(1, 1.15 * r / 10 + 0.12))
        for c in range(-3, 4):
            a = c * 0.36 + (0.18 if r % 2 else 0)
            d = np.array((0.75 + 0.1 * abs(c), math.sin(a), math.cos(a))) + rng.normal(size=3) * 0.09
            base = s + np.array((0, math.sin(a) * 0.3, math.cos(a) * 0.3 * (1 - 0.5 * t)))
            ln = size * rng.uniform(0.62, 0.95)
            p = curl(base, d, ln, bend=(0.1, 0, 0.55), n=8)
            th = 0.082 * (0.75 + 0.35 * size)
            f.stroke(p, [th * (0.62 + 0.62 * math.sin(math.pi * (0.12 + 0.72 * i / 8))) for i in range(9)], 0.055,
                     flex=(0, 0.6), tint=(0, 1), glow=(0, 1), phase=(r * 0.09 + abs(c) * 0.05) % 1)
    # ringed horns and lip feelers
    for y in (-0.15, 0.17):
        p = curl((-1.28, y, 0.2), (-0.25, y * 1.3, 1), 0.85, bend=(-0.9, 0, -0.1), n=20)
        f.stroke(p, [0.085 * (1 - 0.6 * i / 20) * (1 + 0.2 * math.sin(i * 2.4)) for i in range(21)], 0.07, flex=(0, 0.6), tint=(0.1, 1), glow=(0, 0.5), phase=0.3 + y)
        p = curl((-1.5, y * 1.2, -0.05), (-1, y * 3, -0.15), 0.55, bend=(0, 0, 0.9), n=10)
        f.stroke(p, taper(0.09, 0.025), 0.08, flex=(0, 0.6), tint=(0.1, 0.9), phase=0.6 + y)
    EYE, AX = np.array((-1.33, -0.26, 0.08)), (-0.55, -0.82, 0.12)
    f.blob(EYE + np.array((0.05, 0.08, 0)), 0.27, 0.12)
    lid_ring(f, EYE, AX, 0.25, 0.05, 0.04, tint=(0.5, 0.5))
    f.cut(EYE + np.array(AX) * 0.1, 0.23, 0.02)
    f.skin("skin", mat("living_slug"), R, 17000)
    eyeball("eye_main", EYE, 0.235, R, seg=24)
    empty("socket_eye", (-1.5, -0.5, 0.1), R)
    empty("socket_engine", (1.6, 0, -0.1), R)
    return R


# ================================================================ BELL
# A jellyfish that swims by squeezing. The bell is lobed and lit from inside;
# ruffled arms trail and curl.
def bell():
    R = root("bell")
    f = Flesh((-1.5, -1.4, -1.4), (2.9, 1.4, 1.4), 0.028)
    f.blob((-0.35, 0, 0), (0.85, 0.98, 0.98), 0.1, glow=0.12)
    f.cut((0.55, 0, 0), (0.95, 0.8, 0.8), 0.1, glow=0.85)
    # melon lobes, deepest at the hem
    f.carve(lambda X, Y, Z, F: 0.055 * (0.5 - 0.5 * np.cos(np.arctan2(Z, Y) * 11)) ** 3 * np.clip((X + 1.15) / 0.7, 0, 1) * (X < 0.42))
    # scalloped hem
    for i in range(11):
        a = 2 * math.pi * (i + 0.5) / 11
        c = np.array((0.02, math.cos(a) * 0.86, math.sin(a) * 0.86))
        f.blob(c, (0.24, 0.2, 0.2), 0.1, flex=0.12, tint=0.35)
        f.stroke(curl(c + np.array((0.12, 0, 0)), (1, math.cos(a) * 0.25, math.sin(a) * 0.25), 0.5 + 0.2 * (i % 3), bend=(0, -math.cos(a) * 0.4, -math.sin(a) * 0.4)),
                 taper(0.05, 0.016), 0.06, flex=(0.1, 0.75), tint=(0.4, 1), glow=(0, 0.9), phase=(i * 0.31) % 1)
    f.blob((0.05, 0, 0), (0.45, 0.3, 0.3), 0.15, glow=1, tint=0.3)
    # glowing beads set in the lobes: they pulse in a wave from crown to hem
    for i in range(11):
        a = 2 * math.pi * (i + 0.5) / 11
        for j in range(5):
            b = 0.5 + j * 0.23
            f.blob((-0.35 - 0.85 * math.cos(b), 0.98 * math.sin(b) * math.cos(a), 0.98 * math.sin(b) * math.sin(a)), 0.034 + 0.006 * j, 0.07, glow=1.0, tint=0.45)
    # five ruffled arms: a core cord with frills winding round it
    for i in range(5):
        a = 2 * math.pi * i / 5 + 0.6
        off = np.array((0, math.cos(a), math.sin(a)))
        p = curl(np.array((0.25, 0, 0)) + off * 0.16, np.array((1, 0, 0)) + off * 0.3, 2.0 + 0.3 * (i % 2), bend=tuple(off * 0.4), n=26, wobble=1.0, seed=i + 3)
        f.stroke(p, taper(0.12, 0.05, 27), 0.1, flex=(0, 0.85), tint=(0.2, 1), glow=(0.5, 0.1), phase=i * 0.2)
        for h in (0, math.pi):
            q = []
            for j, c in enumerate(p[:21]):
                th = j * 1.05 + h
                rr = 0.21 * (1 - 0.6 * j / 20)
                q.append(c + np.array((0, math.cos(th) * rr, math.sin(th) * rr)))
            f.stroke(q, taper(0.055, 0.028, 21), 0.06, flex=(0.02, 0.7), tint=(0.5, 1), phase=i * 0.2)
        # the tip rolls up
        h = p[-1] - p[-2]; h /= np.linalg.norm(h)
        ax = np.cross(h, (0, 0.2, 1)); ax /= np.linalg.norm(ax); q = [p[-1]]
        for j in range(16):
            w = 0.22 + 0.03 * j
            h = h * math.cos(w) + np.cross(ax, h) * math.sin(w)
            q.append(q[-1] + h * (0.075 - 0.003 * j))
        f.stroke(q, taper(0.05, 0.022, 17), 0.03, flex=(0.85, 0.85), tint=(1, 1), glow=(0.1, 0.8), phase=i * 0.2)
    f.skin("skin", mat("living_bell"), R, 16000)
    empty("socket_eye", (-0.4, -0.5, 0), R)
    empty("socket_engine", (0.6, 0, 0), R)
    return R


# ================================================================ EEL
# Small, quick, flown in formation: a ribbon body with a frilled fin above and
# below. Big eyes and an underbite. The shader does the swimming.
def eel():
    R = root("eel")
    f = Flesh((-1.7, -0.7, -1.0), (2.1, 0.7, 1.1), 0.024)
    N = 24
    sp = lambda t: np.array((-1.05 + 2.75 * t, 0, 0.05 * math.sin(t * 5)))
    f.stroke([sp(i / N) for i in range(N + 1)], [0.27 * (1 - (i / N) ** 1.6) + 0.035 + 0.06 * math.sin(math.pi * min(1, i / N * 2.2)) for i in range(N + 1)], 0.08, flex=(0, 0.3), tint=(0, 0.35))
    f.blob((-1.05, 0, 0.04), (0.42, 0.3, 0.31), 0.1)
    f.stroke(curl((-1.1, 0, -0.14), (-1, 0, -0.12), 0.42, bend=(0, 0, 0.5), n=6), taper(0.17, 0.09, 7), 0.07, tint=(0.2, 0.7))
    f.cut((-1.42, 0, -0.03), (0.26, 0.2, 0.035), 0.03, glow=0.9)
    for sgn, ht in ((1, 0.5), (-1, 0.34)):
        for row in range(7):
            q = row / 6
            p = []
            for i in range(61):
                t = 0.16 + 0.8 * i / 60
                env = math.sin(math.pi * min(1, (i / 60) * 1.05 + 0.02)) ** 0.7
                body = 0.24 * (1 - t ** 1.6)
                p.append(sp(t) + np.array((0.2 * q, 0.1 * q * math.sin(i * 0.9), sgn * (body + ht * q * env))))
            f.stroke(p, [0.036 - 0.01 * q] * 61, 0.05, flex=(0.1 + 0.4 * q,) * 2, tint=(0.3 + 0.7 * q,) * 2, phase=0.25 + 0.1 * sgn)
    for i in range(9):                       # a row of lights down the flank
        t = 0.2 + 0.075 * i
        for y in (-1, 1):
            f.blob(sp(t) + np.array((0, y * (0.25 * (1 - t ** 1.6) + 0.05), 0.02)), 0.04 - 0.002 * i, 0.03, glow=1, tint=0.5)
    for y in (-0.22, 0.22):
        E = np.array((-1.14, y, 0.16))
        f.blob(E, 0.17, 0.06, tint=0.3)
        f.cut(E + np.array((-0.05, y * 0.35, 0.01)), 0.15, 0.02)
    f.skin("skin", mat("living_eel"), R, 7000)
    for i, y in enumerate((-0.24, 0.24)):
        eyeball(f"eye_{i}", (-1.155, y, 0.165), 0.155, R, 0, 0.1, 18)
    empty("socket_eye", (-1.2, -0.3, 0.16), R)
    return R


# ================================================================ POLYPS (scenery)
# Clusters of open tubes that grow on the walls, after art/concepts/living/world.png.
# Points +Z (out of the wall).
def polyps():
    R = root("polyps")
    for v in range(3):
        rng = np.random.default_rng(20 + v)
        f = Flesh((-1.6, -1.2, -0.5), (1.6, 1.2, 2.1), 0.03)
        f.blob((0, 0, -0.2), (1.1, 0.7, 0.32), 0.15, tint=0)
        n = 7 + v * 2
        for i in range(n):
            x = (i / (n - 1) - 0.5) * 2.0 + rng.normal() * 0.08
            y = rng.uniform(-0.45, 0.3)
            h = (1.35 - 0.75 * abs(x)) * rng.uniform(0.55, 1.05)
            r = 0.13 + 0.06 * h
            p = curl((x * 0.8, y, -0.1), (x * 0.45, y * 0.5 - 0.15, 1), h + 0.1, bend=(-x * 0.2, 0, 0.2), n=8, wobble=0.25, seed=i)
            ph = (i * 0.29) % 1
            f.stroke(p, [r * (0.95 - 0.22 * math.sin(math.pi * j / 8) + 0.28 * (j / 8) ** 4) for j in range(9)], 0.1, flex=(0, 0.35), tint=(0.1, 1), glow=(0, 0.25), phase=ph)
            f.cut(p[-1] + np.array((0, -0.02, 0.1)), (r * 0.78, r * 0.78, 0.36), 0.04, glow=0.95)
        for i in range(16):
            a = rng.uniform(0, 6.28); q = rng.uniform(0.6, 1.0)
            f.blob((math.cos(a) * 1.05 * q, math.sin(a) * 0.62 * q, -0.02), rng.uniform(0.06, 0.13), 0.05, tint=0.6, glow=0.2)
        f.skin(f"polyps_{v}", mat("living_polyp"), R, 3200)
    return R


if __name__ == "__main__":
    ALL = {"gazer": gazer, "slug": slug, "bell": bell, "eel": eel, "polyps": polyps}
    want = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(ALL)
    for n in want:
        reset()
        R = ALL[n]()
        if any(o.name.startswith("eye") for o in R.children): join_eyes(R)
        export(f"public/models/living_{n}.glb", export_vertex_color="ACTIVE", export_all_vertex_colors=False)
