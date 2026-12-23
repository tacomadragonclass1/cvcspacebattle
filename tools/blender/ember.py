"""Everything small that lives in Ember Reach. Run: blender -b -P tools/blender/ember.py [-- name ...]

  cinder   a wyrmling: one of the guardian's young. Flies in formation, wings beat (nodes wing_l / wing_r)
  magmite  a magma crab: basalt shell, molten belly. Hovers and spits
  dart     an obsidian ray with a spear for a face. Lines up, then rams
  bomb     a lava bomb: a crusted ball that swells and bursts
  vent     a living fumarole on the wall (node `barrel` turns toward the ship)
  cone     scenery: the little volcanoes that erupt (three sizes: cone_0..2)
  worm     the sandworm: ringed body over 14 loose bones seg_0..13 (the game lays them
           along a curve, see src/game/Worms.ts) and a three-petalled mouth, petal_0..2

Faces -X, Z up, -Y toward the camera; vent and cone grow along +Z (see flesh.py).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from kit import reset, root, empty, export, mat, set_origin
from flesh import Flesh, curl, taper
from living import eyeball, join_eyes, lid_ring
from angler import surface, join, unit, pivot
from rig import armature, bind, hang, verts
from dragon import horn, sheet, scales, smooth


def eyes_on(f, R, spots, r, tilt=0.1):
    """Sockets with lids, and the balls that sit in them."""
    for i, (c, ax) in enumerate(spots):
        c, ax = np.array(c, float), unit(ax)
        f.blob(c - ax * r * 0.3, r * 1.25, 0.06)
        lid_ring(f, c, ax, r * 1.05, r * 0.3, 0.02, tint=(0.4, 0.4))
        f.cut(c + ax * r * 0.45, r * 0.95, 0.015, glow=0.4)
        eyeball(f"eye_{i}", tuple(c), r, R, 0, i * 0.4, 14)


def hide(f, size=0.2, amount=0.02):
    f.carve(lambda X, Y, Z, F: scales(F, X, Y, Z, size, amount) * np.clip(1 - F.at["glow"] * 1.5, 0, 1))


def cinder():
    R = root("cinder")
    f = Flesh((-1.4, -0.9, -0.9), (1.9, 0.9, 1.1), 0.022)
    f.stroke(smooth([(-0.35, 0, 0.12), (0.05, 0, 0.0), (0.45, 0, -0.04), (0.85, 0, 0.02)], 12), [0.2, 0.25, 0.29, 0.31, 0.31, 0.29, 0.26, 0.22, 0.18, 0.15, 0.13, 0.11], 0.1)
    f.stroke(smooth([(0.8, 0, 0.0), (1.2, 0, 0.1), (1.5, 0, 0.35), (1.62, 0, 0.65)], 12), taper(0.12, 0.035, 12), 0.08, flex=(0.05, 0.7), tint=(0, 0.6))
    f.stroke([(-0.1, 0, -0.2), (0.3, 0, -0.27), (0.75, 0, -0.14)], [0.1, 0.15, 0.06], 0.07, glow=(0.9, 0.7))                      # a belly full of embers
    f.blob((-0.62, 0, 0.22), (0.4, 0.33, 0.3), 0.12)                                                                                # big head: it's a baby
    f.stroke([(-0.75, 0, 0.18), (-1.12, 0, 0.1)], [0.22, 0.14], 0.1)
    f.cut((-1.0, 0, -0.03), (0.3, 0.26, 0.07), 0.03, glow=1)
    for y in (-1, 1): f.cut((-1.24, y * 0.08, 0.16), 0.035, 0.02, glow=1)
    eyes_on(f, R, [((-0.72, y * 0.24, 0.33), (-0.55, y * 0.85, 0.12)) for y in (-1, 1)], 0.115)
    for y in (-1, 1):
        f.stroke([(0.35, y * 0.2, -0.2), (0.6, y * 0.28, -0.42), (0.85, y * 0.26, -0.4)], [0.1, 0.07, 0.05], 0.05, flex=(0, 0.3))
    hide(f, 0.13, 0.012)
    f.skin("skin", mat("ember_cinder"), R, 3800)
    hs = []
    for y in (-1, 1):
        hs.append(horn("h", (-0.42, y * 0.18, 0.45), (0.9, y * 0.3, 0.5), 0.5, 0.065, (0.1, 0, 0.7), R, 7, 8, 1, 0))
        hs.append(horn("h", (-0.42, y * 0.28, 0.22), (1, y * 0.55, 0.05), 0.28, 0.045, (0.1, 0, 0.4), R, 6, 6, 1, 0))
    for i in range(6): hs.append(horn("h", (-0.1 + 0.19 * i, 0, 0.25 - 0.03 * abs(i - 1)), (0.55, 0, 1), 0.2 - 0.018 * i, 0.05, (0.7, 0, 0), R, 5, 5, 0.5, 0))
    hs.append(horn("h", (1.62, 0, 0.62), (0.2, 0, 1), 0.3, 0.07, (0.3, 0, 0), R, 6, 6, 0.4, 0))
    join(hs, "horns")
    join_eyes(R)
    for n, y in (("l", -1), ("r", 1)):
        S = np.array((0.02, y * 0.2, 0.18)); W = S + (-0.12, y * 0.62, 0.42)
        tips = [W + (0.15, y * 0.75, 0.42), W + (0.8, y * 0.7, 0.1), W + (0.95, y * 0.2, -0.45), np.array((0.72, y * 0.14, 0.08))]
        g = Flesh(np.min([S, W] + tips, 0) - 0.25, np.max([S, W] + tips, 0) + 0.25, 0.022)
        g.stroke([S, S + (W - S) * 0.5 + (0.06, 0, 0.05), W], [0.09, 0.065, 0.05], 0.05)
        for t in tips[:3]: g.stroke([W, W + (t - W) * 0.5 + (0, 0, 0.07), t], [0.045, 0.034, 0.016], 0.03)
        ob = g.skin(f"wing_{n}", mat("ember_cinder"), R, 700)
        webs = []
        fan_ = [(W, tips[0]), (W, tips[1]), (W, tips[2]), (S, tips[3])]
        for k in range(3):
            (a0, a1), (b0, b1) = fan_[k], fan_[k + 1]
            grid = []
            for i in range(6):
                q = i / 5; row = []
                for j in range(6):
                    u = j / 5 * (1 - 0.24 * math.sin(math.pi * q))
                    row.append(a0 * (1 - q) + b0 * q + ((a1 * (1 - q) + b1 * q) - (a0 * (1 - q) + b0 * q)) * u + np.array((0, 0, 0.07)) * math.sin(math.pi * u) * (1 - q if k == 2 else 1))
                grid.append(row)
            webs.append(sheet("w", grid, "wing_cinder", R, lambda q, u: u, lambda q, u: 0, lambda q, u: 0))
        w = join(webs, f"web_{n}")
        for o in (ob, w): set_origin(o, tuple(S))
        w.parent = ob; w.location = (0, 0, 0)
    empty("socket_eye", (-1.1, 0, 0.05), R)
    empty("socket_engine", (1.6, 0, 0.6), R)


def magmite():
    R = root("magmite")
    f = Flesh((-1.7, -1.5, -1.5), (1.7, 1.5, 1.5), 0.028)
    f.blob((0.1, 0, -0.08), (0.85, 0.75, 0.55), 0.1, glow=0.95)                                             # the molten body
    f.blob((0.18, 0, 0.3), (1.05, 0.95, 0.55), 0.04)                                                        # and the crust on its back
    f.cut((0.15, 0, -0.55), (1.3, 1.2, 0.5), 0.1, glow=0.95)
    f.blob((0.05, 0, -0.18), (0.72, 0.62, 0.42), 0.12, glow=0.9)
    r = np.random.default_rng(5)
    for i in range(30):                                                                                     # basalt shards, swept back
        a, d = r.uniform(0, 6.28), math.sqrt(r.uniform(0, 1)) * 0.85
        p = np.array((0.2 + math.cos(a) * d, math.sin(a) * d * 0.9, 0.42 + 0.42 * math.sqrt(max(0, 1 - d * d))))
        o = unit(p - np.array((0.2, 0, -0.3)))
        f.stroke([p - o * 0.25, p + unit(o + (0.45, 0, 0)) * r.uniform(0.12, 0.42)], [0.21, 0.03], 0.03, tint=(0.0, 0.8))
    f.stroke([(-0.55, 0, 0.1), (-0.95, 0, 0.02)], [0.42, 0.3], 0.1)                                         # face
    f.cut((-1.12, 0, -0.1), (0.3, 0.25, 0.09), 0.04, glow=1)
    eyes_on(f, R, [((-0.95, y * 0.27, 0.27), (-0.6, y * 0.72, 0.3)) for y in (-1, 1)], 0.14)
    claws = []
    for y in (-1, 1):
        p = [(-0.35, y * 0.6, -0.05), (-0.75, y * 1.05, -0.2), (-1.2, y * 0.95, -0.35)]
        f.stroke(p, [0.17, 0.14, 0.15], 0.08, flex=(0, 0.35), phase=0.2 * y)
        f.blob((-1.28, y * 0.88, -0.36), (0.26, 0.18, 0.2), 0.06, flex=0.35, phase=0.2 * y)
        f.stroke([(-1.35, y * 0.85, -0.28), (-1.62, y * 0.72, -0.2)], [0.12, 0.03], 0.05, flex=(0.35, 0.4), tint=(0.3, 1), phase=0.2 * y)
        f.stroke([(-1.32, y * 0.8, -0.46), (-1.58, y * 0.62, -0.46)], [0.1, 0.03], 0.05, flex=(0.35, 0.4), tint=(0.3, 1), phase=0.2 * y)
        for i in range(3):
            x = -0.15 + 0.42 * i
            f.stroke([(x, y * 0.6, -0.2), (x + 0.05, y * 1.12, -0.22), (x + 0.15, y * 1.22, -0.72), (x + 0.22, y * 1.05, -1.15)], [0.13, 0.11, 0.08, 0.025], 0.07, flex=(0, 0.8), tint=(0, 0.9), phase=(0.3 * i + (y > 0) * 0.4) % 1)
    hide(f, 0.17, 0.014)
    f.skin("skin", mat("ember_magmite"), R, 9000)
    hs = [horn("h", (0.2 + 0.32 * i, 0, 0.82 - 0.08 * i), (0.5, 0, 1), 0.36 - 0.05 * i, 0.1, (0.6, 0, 0), R, 7, 7, 1, 0) for i in range(3)]
    hs += [horn("h", (0.0 + 0.4 * i, y * 0.62, 0.68 - 0.1 * i), (0.4, y * 0.8, 0.8), 0.28, 0.08, (0.6, 0, 0), R, 6, 6, 1, 0) for i in range(2) for y in (-1, 1)]
    join(hs, "horns"); join_eyes(R)
    empty("socket_eye", (-1.3, 0, -0.08), R); empty("socket_engine", (0.9, 0, -0.2), R)


def dart():
    R = root("dart")
    f = Flesh((-2.6, -1.6, -0.7), (3.0, 1.6, 0.8), 0.028)
    f.stroke(smooth([(-1.15, 0, 0.02), (-0.6, 0, 0.06), (0.1, 0, 0.08), (0.8, 0, 0.03)], 14), [0.15, 0.2, 0.25, 0.29, 0.32, 0.33, 0.33, 0.32, 0.29, 0.26, 0.22, 0.18, 0.15, 0.12], 0.1)
    f.stroke(smooth([(0.7, 0, 0.03), (1.5, 0, 0.0), (2.2, 0, 0.1), (2.8, 0, 0.0)], 14), taper(0.14, 0.03, 14), 0.08, flex=(0, 0.9), glow=(0, 0.9), tint=(0, 0.3))
    for y in (-1, 1):                                          # swept wings, thin as blades
        for i in range(9):
            q = i / 8
            a = np.array((-0.55 + 0.95 * q, y * 0.15, 0.05)); b = np.array((0.75 + 0.35 * q, y * (1.4 - 0.75 * q ** 1.5), 0.16 - 0.1 * q))
            f.stroke([a, a * 0.5 + b * 0.5 + (-0.1 * (1 - q), 0, 0.05), b], [0.13, 0.085, 0.03], 0.07, flex=(0, 0.4), tint=(0, 0.9), phase=0.5 if y > 0 else 0)
        f.stroke([(-0.3, y * 0.2, -0.13), (0.3, y * 0.5, -0.06), (0.8, y * 0.85, 0.02)], [0.05, 0.07, 0.03], 0.04, glow=(1, 0.6))
        f.cut((-0.55, y * 0.24, -0.02), (0.22, 0.05, 0.05), 0.03, glow=1)
        f.cut((-0.2, y * 0.3, 0.0), (0.18, 0.05, 0.05), 0.03, glow=1)
    eyes_on(f, R, [((-0.92, y * 0.14, 0.14), (-0.45, y * 0.85, 0.35)) for y in (-1, 1)], 0.085)
    hide(f, 0.15, 0.012)
    f.skin("skin", mat("ember_dart"), R, 6000)
    hs = [horn("h", (-1.15, 0, 0.02), (-1, 0, -0.02), 1.35, 0.15, (0, 0, 0.05), R, 10, 14, 0.8, 8)]
    hs += [horn("h", (-1.0, y * 0.12, -0.02), (-1, y * 0.35, -0.1), 0.42, 0.055, (0, -y * 0.5, 0), R, 6, 7, 1, 0) for y in (-1, 1)]
    hs += [horn("h", (-0.35 + 0.33 * i, 0, 0.31 - 0.03 * i), (1, 0, 0.7), 0.4 - 0.05 * i, 0.075, (0.3, 0, 0), R, 6, 6, 0.45, 0) for i in range(4)]
    join(hs, "horns"); join_eyes(R)
    empty("socket_eye", (-1.0, -0.2, 0.14), R); empty("socket_engine", (1.6, 0, 0), R)


def bomb():
    R = root("bomb")
    f = Flesh((-1.5, -1.5, -1.5), (1.5, 1.5, 1.5), 0.028)
    f.blob((0, 0, 0), 0.78, 0.05, glow=0.85)
    r = np.random.default_rng(2)
    n = 22                                                    # crust: thick curved slabs with fire between them
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n; a = i * 2.39996
        o = np.array((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z))
        t = unit(np.cross(o, (0.3, 0.5, 0.8))); b = np.cross(o, t)
        s = r.uniform(0.17, 0.25)
        f.stroke([unit(o + t * s * math.cos(q) * 0.8 + b * s * math.sin(q) * 0.8) * 0.82 for q in np.linspace(0, 6.28, 9)] + [o * 0.86], [0.13] * 9 + [0.15], 0.035, tint=(0.1, 0.4))
    for o in ((-0.5, -0.8, 0.3), (0.65, -0.5, 0.5), (0.1, 0.4, 0.9), (-0.3, -0.5, -0.8), (0.9, 0.3, -0.3), (-0.9, 0.4, 0)):
        o = unit(o)                                           # little craters
        t = unit(np.cross(o, (0.1, 0.2, 1))); b = np.cross(o, t)
        f.stroke([o * 0.98 + (t * math.cos(q) + b * math.sin(q)) * 0.17 for q in np.linspace(0, 6.28, 13)], [0.085] * 13, 0.07, tint=(0.6, 0.6))
        f.cut(o * 1.05, 0.13, 0.03, glow=1)
    hide(f, 0.16, 0.02)
    f.skin("skin", mat("ember_bomb"), R, 7000)


def volcano(f, r0, r1, h, r, glow_top=1.0, lean=(0, 0)):
    """A cone in rough courses, with lava runnels down its sides."""
    for i in range(9):
        q = i / 8
        rad = r0 + (r1 - r0) * q ** 0.7
        c = np.array((lean[0] * q * q, lean[1] * q * q, h * q))
        f.blob(c, (rad, rad * 0.95, h / 7), 0.12, tint=0.15 * q)
    top = np.array((lean[0], lean[1], h))
    f.stroke([top + np.array((math.cos(a), math.sin(a) * 0.95, 0.10 * math.sin(3 * a))) * r1 for a in np.linspace(0, 6.283, 21)], [r1 * 0.3 + 0.03 * math.sin(i * 2.3) for i in range(21)], 0.06, tint=(0.5, 0.5))
    f.cut(top + (0, 0, h * 0.06), (r1 * 0.72, r1 * 0.7, h * 0.3), 0.05, glow=glow_top)
    for i in range(6):
        a = -1.57 + (i - 2.2) * 0.8 + r.uniform(-0.2, 0.2)
        p = []
        for q in np.linspace(1.0, r.uniform(0.05, 0.4), 8):
            rad = (r0 + (r1 - r0) * q ** 0.7) * 1.02
            p.append((lean[0] * q * q + math.cos(a + 0.25 * math.sin(q * 7 + i)) * rad, lean[1] * q * q + math.sin(a + 0.25 * math.sin(q * 7 + i)) * rad * 0.95, h * q))
        f.stroke(p, taper(0.05, 0.085, 8), 0.05, glow=(glow_top, 0.55))


def vent():
    R = root("vent")
    r = np.random.default_rng(6)
    f = Flesh((-1.5, -1.4, -0.6), (1.5, 1.4, 1.3), 0.027)
    volcano(f, 1.0, 0.46, 0.55, r)
    for i in range(13):                                       # a collar of basalt columns
        a = 6.283 * i / 13
        d = np.array((math.cos(a), math.sin(a), 0))
        f.stroke([d * 0.8 + (0, 0, -0.35), d * (1.02 + 0.1 * (i % 2)) + (0, 0, r.uniform(0.0, 0.35))], [0.24, 0.17], 0.03, tint=(0, 0.5))
    hide(f, 0.16, 0.014)
    f.skin("base", mat("ember_vent"), R, 5500)
    # the snout: a second, hungry little volcano that swivels
    g = Flesh((-1.1, -1.1, 0.0), (1.1, 1.1, 1.9), 0.027)
    g.stroke([(0, 0, 0.42), (0, 0, 0.8), (0, 0, 1.12), (0, 0, 1.38)], [0.44, 0.46, 0.38, 0.3], 0.08)
    for i in range(5):
        a = -1.57 + (i - 2) * 0.75
        g.stroke([(math.cos(a) * 0.44, math.sin(a) * 0.44, 0.45), (math.cos(a) * 0.43, math.sin(a) * 0.43, 0.9), (math.cos(a) * 0.32, math.sin(a) * 0.32, 1.35)], [0.09, 0.08, 0.05], 0.06, tint=(0, 0.4))
    g.stroke([(math.cos(a) * 0.31, math.sin(a) * 0.31, 1.43) for a in np.linspace(0, 6.283, 17)], [0.1] * 17, 0.05, tint=(0.6, 0.6))
    g.cut((0, 0, 1.5), (0.25, 0.25, 0.5), 0.05, glow=1)
    eyes = [((x * 0.24, -0.4, 0.92), (x * 0.45, -0.85, 0.3)) for x in (-1, 1)]
    hide(g, 0.13, 0.012)
    n0 = len(R.children)
    eyes_on(g, R, eyes, 0.14)
    ob = g.skin("barrel", mat("ember_vent"), R, 5500)
    join_eyes(R)
    eo = [c for c in R.children if c.name.startswith("eyes")][0]
    th = join([horn("t", (math.cos(a) * 0.3, math.sin(a) * 0.3, 1.46), (math.cos(a) * 0.1, math.sin(a) * 0.1, 1), 0.26, 0.055, (-math.cos(a) * 0.5, -math.sin(a) * 0.5, 0), R, 6, 6, 1, 0, "tooth") for a in np.linspace(0, 6.283, 10)[:-1]], "teeth")
    P = (0, 0, 0.55)
    for o in (ob, eo, th): set_origin(o, P)
    for o in (eo, th): o.parent = ob; o.location = (0, 0, 0)
    m = empty("socket_muzzle", (0, 0, 1.0), ob)


def cone():
    R = root("cone")
    for k, (r0, r1, h) in enumerate(((1.5, 0.5, 1.7), (1.9, 0.62, 1.45), (1.15, 0.36, 2.0))):
        f = Flesh((-2.6, -2.6, -0.9), (2.6, 2.6, 3.0), 0.05)
        r = np.random.default_rng(20 + k)
        volcano(f, r0, r1, h, r, lean=((-0.2, 0.25, 0.1)[k], -0.15))
        for i in range(5):
            a = r.uniform(0, 6.28); d = np.array((math.cos(a), math.sin(a), 0)) * r0
            f.blob(d + (0, 0, 0.0), r.uniform(0.3, 0.55), 0.1)
        f.carve(lambda X, Y, Z, F: 0.05 * np.sin(Z * 7 + 2 * np.sin(X * 2.2) + 1.5 * np.sin(Y * 2.7)) * np.clip(1 - F.at["glow"] * 1.5, 0, 1))
        f.skin(f"cone_{k}", mat("ember_cone"), R, 3600)


SEGS, GAP = 14, 1.12
def worm():
    R = root("worm")
    L = SEGS * GAP
    f = Flesh((-0.6, -1.6, -1.6), (L + 0.6, 1.6, 1.6), 0.055)
    rad = lambda x: 0.98 * (1 - max(0, (x - 0.62 * L) / (0.38 * L)) ** 1.6 * 0.88) * (0.9 + 0.1 * min(1, x / 1.5))
    n = 60
    f.stroke([(L * i / (n - 1), 0, 0) for i in range(n)], [rad(L * i / (n - 1)) * 0.86 for i in range(n)], 0.05, glow=(0.5, 0.35))
    x = 0.25; i = 0
    r = np.random.default_rng(1)
    while x < L - 0.4:                                          # ring after ring, each overlapping the next
        rr = rad(x); w = 0.27 * (0.55 + 0.45 * rr)
        P = []
        for a in np.linspace(0, 6.283, 25):
            back = max(0, math.sin(a))                          # +Z: the armoured side
            P.append((x + 0.1 * back, math.cos(a) * rr * 0.86, math.sin(a) * rr * (0.86 + 0.05 * back)))
        f.stroke(P, [w * (1 + 0.1 * math.sin(i * 3.1 + k * 1.7)) for k in range(25)], 0.03, tint=(0.25 + 0.3 * (i % 3 == 0),) * 2)
        x += w * 1.62; i += 1
    f.cut((-0.35, 0, 0), (1.5, 0.66, 0.66), 0.1, glow=1)        # the gullet
    f.carve(lambda X, Y, Z, F: scales(F, X, Y, Z, 0.36, 0.045) * np.clip(1 - F.at["glow"] * 1.8, 0, 1) + 0.014 * np.sin(np.arctan2(Y, Z) * 26 + X * 2) * np.clip(1 - F.at["glow"] * 1.8, 0, 1))
    joints = {f"seg_{i}": ((GAP * i, 0, 0), None) for i in range(SEGS)}
    arm = armature("rig", joints, R)
    ob = f.skin("body", mat("ember_worm"), R, 14000)
    def along(o):
        u = np.clip(verts(o)[:, 0] / GAP, 0, SEGS - 1)
        return {f"seg_{i}": np.clip(1 - np.abs(u - i), 0, 1) + 1e-6 for i in range(SEGS)}
    bind(ob, arm, along(ob))
    sp = []
    x = 0.7
    while x < L - 1.5:                                          # a crest of thorns, and a few on the flanks
        rr = rad(x)
        sp.append(horn("s", (x, 0, rr * 0.98), (0.75, 0, 1), 0.55 * rr, 0.13 * rr + 0.03, (0.8, 0, 0), R, 6, 6, 0.6, 0))
        for y in (-1, 1): sp.append(horn("s", (x + 0.35, y * rr * 0.72, rr * 0.7), (0.8, y * 0.7, 0.7), 0.34 * rr, 0.09, (0.8, 0, 0), R, 5, 5, 0.7, 0))
        x += 0.82
    ob = join(sp, "thorns"); bind(ob, arm, along(ob))
    # the gullet's teeth: ring within ring, all pointing in
    t = []
    for k, (tx, tr, tl, cnt) in enumerate(((0.05, 0.76, 0.5, 14), (0.38, 0.64, 0.42, 11), (0.7, 0.5, 0.34, 9))):
        for a in np.linspace(0, 6.283, cnt + 1)[:-1] + 0.2 * k:
            u = np.array((0, math.cos(a), math.sin(a)))
            t.append(horn("t", np.array((tx, 0, 0)) + u * tr, u * -0.75 + np.array((-0.6, 0, 0)), tl, 0.07, (0.5, 0, 0), R, 6, 6, 1, 0, "tooth"))
    ob = join(t, "teeth"); hang(ob, arm, "seg_0", (0, 0, 0))
    # three petals: closed they make a blunt beak, open they are a flower of knives
    for k in range(3):
        a0 = math.pi / 2 + k * 2 * math.pi / 3
        g = Flesh((-1.9, -1.4, -1.4), (0.5, 1.4, 1.4), 0.045)
        u = np.array((0, math.cos(a0), math.sin(a0)))
        for j in range(11):                                     # ribs from the hinge to the tip
            b = (j - 5) / 5 * 0.98
            pts = []
            for q in np.linspace(0, 1, 9):
                ang = a0 + b * (1 - 0.25 * q)
                rr = 0.86 * math.cos(q * math.pi / 2 * 0.97) ** 0.62
                pts.append((0.12 - (1.45 - 0.35 * abs(b)) * q, math.cos(ang) * rr, math.sin(ang) * rr))
            g.stroke(pts, [0.15, 0.15, 0.145, 0.14, 0.13, 0.12, 0.1, 0.085, 0.07], 0.07, tint=(0.2, 0.75))
        for q in (0.25, 0.5, 0.75):                             # growth ridges outside
            rr = 0.95 * math.cos(q * math.pi / 2 * 0.97) ** 0.62
            g.stroke([(0.12 - 1.4 * q, math.cos(a0 + b) * rr, math.sin(a0 + b) * rr) for b in np.linspace(-0.75, 0.75, 9)], [0.08] * 9, 0.05, tint=(0.6, 0.6))
        g.stroke([(0.1 - 1.2 * q, *(u[1:] * 0.7 * math.cos(q * math.pi / 2) ** 0.62)) for q in np.linspace(0, 1, 7)], [0.13] * 7, 0.08, glow=(1, 0.5))
        pet = g.skin(f"petal_{k}", mat("ember_worm"), R, 1500)
        tt = []
        for sgn in (-1, 1):
            for q in np.linspace(0.12, 0.92, 7):
                ang = a0 + sgn * 0.86 * (1 - 0.25 * q); rr = 0.8 * math.cos(q * math.pi / 2 * 0.97) ** 0.62
                p = np.array((0.12 - 1.3 * q, math.cos(ang) * rr, math.sin(ang) * rr))
                tt.append(horn("t", p, unit(np.array((-0.45, -p[1] * 0.9, -p[2] * 0.9))), 0.4, 0.06, (0.3, 0, 0), R, 6, 6, 1, 0, "tooth"))
        tj = join(tt, f"petalteeth_{k}")
        hinge = np.array((0.12, 0, 0)) + u * 0.86
        for o in (pet, tj): set_origin(o, tuple(hinge))
        tj.parent = pet; tj.location = (0, 0, 0)
        bpy.context.view_layer.update()
        hang(pet, arm, "seg_0")
    hang(empty("socket_mouth", (-0.6, 0, 0), R), arm, "seg_0")


ALL = {n: globals()[n] for n in ("cinder", "magmite", "dart", "bomb", "vent", "cone", "worm")}
if __name__ == "__main__":
    want = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(ALL)
    for n in want:
        reset(); ALL[n]()
        export(f"public/models/ember_{n}.glb", export_vertex_color="ACTIVE", export_all_vertex_colors=False)
