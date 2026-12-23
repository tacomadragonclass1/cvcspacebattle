"""The guardian of the living deep: an anglerfish. Run: blender -b -P tools/blender/angler.py

She is built to be seen in flashes, lit by her own lure: a huge underslung jaw,
long uneven glass teeth, milky eyes, ragged skin. Flesh is fused with flesh.py;
the parts that must move on their own are separate nodes:

  jaw            swings at the hinge (the gape shows the glowing heart)
  lure_0..2      the rod, one joint each, so the game always knows where the light is
  plate_0..5     the six longest fangs: they snap out as she weakens

Faces -X, Z up, -Y toward the camera (see flesh.py).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from kit import reset, root, empty, export, mat, set_origin
from flesh import Flesh, curl, taper
from living import eyeball, join_eyes, lid_ring

HINGE = np.array((0.35, 0.0, -0.95))
rng = np.random.default_rng(11)
unit = lambda v: np.array(v, float) / np.linalg.norm(v)


def upper_lip(t):
    a = t * math.pi / 2
    c = max(0.0, math.cos(a))
    return np.array((0.3 - 3.75 * c ** 0.85, 2.05 * math.sin(a), -0.8 + 1.75 * c ** 0.8))


def lower_lip(t):
    a = t * math.pi / 2
    c = max(0.0, math.cos(a))
    # dips behind the front, then the chin juts up: the underbite
    return np.array((0.3 - 4.75 * c ** 0.85, 2.2 * math.sin(a), -1.0 - 1.05 * math.sin(math.pi * min(1, c * 0.82)) + 0.05 * c))


def surface(f, o, d, far=9.0):
    """Where a ray from inside the body leaves the skin."""
    o, d = np.array(o, float), unit(d)
    ts = np.arange(0, far, f.h * 0.7)
    P = o + ts[:, None] * d
    ok = np.all((P > f.lo + f.h * 2) & (P < f.lo + f.h * (f.n - 3)), 1)
    v = f._sample(f.d, P[ok])
    inside = np.where(v < 0)[0]
    return P[ok][inside[-1]] if len(inside) else o


def fan(f, base0, base1, dirs, lens, r=0.075, web=0.062, sub=5, flex=0.7, tint=(0.1, 0.9), bend=(0, 0, 0), phase=0.0, tatter=0.35, glow=(0, 0)):
    """A ragged fin: bony rays with a torn web hung between them."""
    n = len(lens)
    base = lambda u: np.array(base0) + (np.array(base1) - np.array(base0)) * u
    for i in range((n - 1) * sub + 1):
        u = i / ((n - 1) * sub)
        k = min(n - 2, int(u * (n - 1))); q = u * (n - 1) - k
        d = unit(np.array(dirs[k]) * (1 - q) + np.array(dirs[k + 1]) * q)
        L = lens[k] * (1 - q) + lens[k + 1] * q
        ray = i % sub == 0
        if not ray:
            L *= 0.93 - tatter * math.sin(math.pi * q) * (0.35 + 0.9 * rng.random())
        p = curl(base(u), d, L, bend=bend, n=9)
        f.stroke(p, taper(r * 1.5, r * 0.62, 10) if ray else [web] * 10, 0.09 if ray else 0.05,
                 flex=(0, flex), tint=tint, phase=phase + 0.25 * u, glow=glow if ray else (0, 0))


def fang(name, base, d, length, r, back, parent, sides=8, rings=8):
    """One long curved needle: thick root, hooked tip. u runs root -> tip for the shader."""
    d, back = unit(d), np.array(back, float)
    side = unit(np.cross(d, (0.3, 1, 0.2)))
    V, F, U = [], [], []
    p = np.array(base, float) - d * r * 1.2
    for i in range(rings):
        t = i / (rings - 1)
        h = unit(d + back * t * 1.1)
        s2 = unit(side - h * (side @ h)); s3 = np.cross(h, s2)
        rad = r * (1 - t) ** 0.72 * (1 + 0.25 * math.exp(-((t - 0.06) / 0.1) ** 2)) + 0.006
        for k in range(sides):
            a = 2 * math.pi * k / sides
            V.append(tuple(p + (s2 * math.cos(a) + s3 * math.sin(a)) * rad)); U.append(t)
        p = p + h * (length + r * 1.2) / (rings - 1)
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            F.append((a, b, b + sides, a + sides))
    F.append(tuple(range((rings - 1) * sides, rings * sides)))
    me = bpy.data.meshes.new(name)
    me.from_pydata(V, [], F)
    me.update()
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.shade_smooth()
    me.materials.append(mat("fang"))
    uv = me.uv_layers.new(name="skin")
    for l in me.loops: uv.data[l.index].uv = (U[l.vertex_index], 0)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def join(obs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    obs[0].name = name
    return obs[0]


def pivot(ob, p, parent, at):
    """Put ob's origin at world point p, as a child of `parent` whose own origin is at `at`."""
    set_origin(ob, p)
    ob.parent = parent
    ob.location = np.array(p) - np.array(at)


def angler():
    R = root("angler")
    f = Flesh((-4.6, -4.6, -4.6), (9.8, 4.6, 5.6), 0.05)

    # ---- the mass: a bloated body behind a head that is mostly mouth
    f.blob((1.5, 0, 0.15), (3.0, 2.35, 2.75), 0.3)
    f.blob((-0.9, 0, 1.55), (2.35, 2.0, 1.55), 0.7)
    f.blob((-2.5, 0, 1.55), (1.15, 1.2, 0.75), 0.6)            # snout
    f.blob((3.7, 0, 0.25), (1.9, 1.25, 1.55), 0.9)
    f.stroke([(4.2, 0, 0.3), (5.2, 0, 0.35), (6.2, 0, 0.45)], [1.0, 0.62, 0.44], 0.5, flex=(0, 0.15))
    for y in (-1, 1):
        f.blob((0.55, y * 1.75, -0.55), (0.95, 0.65, 1.15), 0.45)   # jaw muscle, over the hinge
        f.blob((-1.05, y * 1.35, 2.05), (0.85, 0.6, 0.62), 0.4)     # brow
        # a hanging crest of skin from brow to back
        f.stroke([(-1.9, y * 0.95, 2.45), (-0.8, y * 1.35, 2.85), (0.6, y * 1.4, 2.85), (2.2, y * 1.2, 2.45)], [0.18, 0.3, 0.26, 0.1], 0.3, tint=(0.25, 0.1))

    # ---- the mouth: clear the front for the jaw, then hollow the throat
    f.cut((-3.0, 0, -2.75), (3.05, 3.4, 2.35), 0.25)
    f.cut((-2.5, 0, -0.75), (3.2, 1.72, 1.35), 0.2, glow=0.28)
    f.cut((0.0, 0, -0.75), (1.35, 1.0, 0.95), 0.25, glow=0.75)
    lip = [upper_lip(t) for t in np.linspace(-0.97, 0.97, 41)]
    f.stroke(lip, [0.24 + 0.05 * math.sin(i * 1.9) for i in range(41)], 0.2, tint=(0.42, 0.42))
    # ridged palate
    for i in range(6):
        a = np.linspace(-1, 1, 11)
        f.stroke([(-2.7 + i * 0.48, 1.35 * q, 0.45 - 0.75 * q * q + 0.12 * (i < 2)) for q in a], [0.09] * 11, 0.12, tint=(0.6, 0.6), glow=(0.35, 0.35))

    # ---- fins
    back = lambda x: np.array((x, 0, 2.55 - 0.13 * (x - 1.2) ** 2 * 0.95))
    xs = np.linspace(1.6, 4.9, 8)
    fan(f, back(1.6), (4.9, 0, 0.95), [(0.55 + 0.05 * i, 0, 1) for i in range(8)], [1.7, 2.35, 2.6, 2.5, 2.25, 1.9, 1.5, 1.0], flex=0.45, tatter=0.3, bend=(0.7, 0, -0.15), phase=0.1)
    fan(f, (3.2, 0, -1.6), (5.1, 0, -0.45), [(0.7, 0, -1)] * 5, [1.1, 1.7, 1.8, 1.4, 0.9], flex=0.45, bend=(0.7, 0, 0.1), phase=0.5)
    angs = np.linspace(-62, 62, 9)
    fan(f, (6.05, 0, 0.12), (6.05, 0, 0.75), [(math.cos(math.radians(a)), 0.1 * math.sin(a), math.sin(math.radians(a))) for a in angs],
        [2.0, 2.6, 2.95, 3.0, 2.75, 3.0, 2.95, 2.5, 1.8], r=0.1, flex=0.75, phase=0.3, tatter=0.45)
    for y in (-1, 1):
        fan(f, (1.75, y * 2.2, -0.15), (1.95, y * 2.0, -1.35), [(0.75, y * 1.0, 0.65), (0.95, y * 0.95, 0.3), (1, y * 0.9, 0), (0.95, y * 0.85, -0.35), (0.75, y * 0.8, -0.75), (0.45, y * 0.7, -1)],
            [1.75, 2.4, 2.7, 2.6, 2.15, 1.5], flex=0.7, tatter=0.3, bend=(0.5, -y * 0.35, 0), phase=0.6 + 0.1 * y)

    # ---- eyes: one big dead milky one a side, with two small ones that never agree with it
    eyes = []
    for y in (-1, 1):
        for (x, z, r, w) in ((-1.45, 1.78, 0.58, 1.0), (-0.22, 2.0, 0.3, 0.8), (-2.42, 1.4, 0.21, 0.7)):
            s = surface(f, (x + 0.25, 0, z - 0.1), (-0.12, y, 0.06))
            ax = unit((-0.5, y * 0.85, 0.12))
            c = s - ax * r * 0.28
            f.blob(c - ax * r * 0.15, r * 1.32, 0.22)
            lid_ring(f, c, ax, r * 1.06, r * 0.2, 0.07, tint=(0.5, 0.5))
            f.cut(c + ax * r * 0.3, r * 1.0, 0.03)
            eyes.append((c, r * 0.97))
        # an angry fold pulled down over the big eye
        e = eyes[-3][0]
        f.stroke([e + (0.75, y * -0.05, 0.62), e + (0.1, y * 0.28, 0.6), e + (-0.55, y * 0.2, 0.28)], [0.16, 0.24, 0.13], 0.12, tint=(0.2, 0.35))

    # ---- old skin: warts, lit pits along the flank, torn tassels
    for i in range(150):
        d = rng.normal(size=3)
        if d[0] < -0.6: continue
        o = np.array((rng.uniform(-0.8, 3.6), 0, 0.6))
        s = surface(f, o, d)
        if s[2] < -0.3 and s[0] < 0.6: continue
        if any(np.linalg.norm(s - c) < r * 1.6 for c, r in eyes): continue
        r = rng.uniform(0.05, 0.16) * (1.25 if s[2] > 1.2 else 0.9)
        f.blob(s, r, 0.12, tint=rng.uniform(0.1, 0.5))
    for y in (-1, 1):
        for i in range(13):                                    # the lateral line: a row of lights
            u = i / 12
            s = surface(f, (0.9 + 4.6 * u, 0, 0.75 - 0.35 * math.sin(u * 3)), (0, y, 0.05))
            f.blob(s, 0.12 - 0.04 * u, 0.07, tint=0.3)
            f.blob(s + np.array((0, y * 0.05, 0)), 0.07 - 0.02 * u, 0.04, glow=1, tint=0.6)
        for i in range(12):                                    # freckles round the eye and snout
            s = surface(f, (rng.uniform(-2.6, 0.2), 0, rng.uniform(1.0, 2.3)), (-0.2, y, rng.uniform(-0.2, 0.5)))
            if any(np.linalg.norm(s - c) < r * 1.5 for c, r in eyes): continue
            f.blob(s, 0.05, 0.05, glow=1, tint=0.6)
        for i in range(22):
            o = (rng.uniform(0.4, 4.6), 0, 0.2)
            s = surface(f, o, (rng.uniform(-0.1, 0.4), y * rng.uniform(0.3, 1), rng.uniform(-1.0, 0.9)))
            out = unit(s - np.array(o))
            L = rng.uniform(0.3, 0.75)
            f.stroke(curl(s, out + np.array((0.5, 0, -0.35)), L, bend=(0.8, 0, -0.9), n=6, wobble=0.5, seed=i), taper(0.09, 0.045, 7), 0.1,
                     flex=(0, 0.8), tint=(0.1, 0.95), glow=(0, 0.75 if i % 3 == 0 else 0), phase=rng.random())

    # ---- the male: in life he is a tenth her size, bites on, and never leaves
    m0 = surface(f, (2.4, 0, -0.9), (0.15, -0.75, -0.75))
    md = unit((0.62, -0.5, -0.62))
    f.stroke([m0 - md * 0.1, m0 + md * 0.3, m0 + md * 0.65, m0 + md * 1.05], [0.13, 0.24, 0.2, 0.07], 0.1, tint=(0.35, 0.7), flex=(0, 0.25), phase=0.4)
    fan(f, m0 + md * 1.0 + (0, 0, 0.05), m0 + md * 1.0 - (0, 0, 0.05), [md + np.array((0.5, 0, 0.6)), md, md + np.array((-0.4, 0, -0.5))], [0.42, 0.34, 0.42], r=0.05, web=0.05, flex=0.6, phase=0.4)
    f.blob(m0 + md * 0.3 + np.array((-0.1, -0.2, 0.1)), 0.075, 0.03, glow=1)

    # ---- relief: gill slits, slack folds, wrinkles that run out from the mouth corners
    def relief(X, Y, Z, F):
        ay = np.abs(Y)
        gill = 0
        for i in range(4):
            cx = 1.35 + 0.33 * i + 0.28 * np.cos((Z + 0.35) * 1.1)
            gill = gill + np.exp(-((X - cx) / 0.055) ** 2) * np.clip((ay - 1.0) * 2, 0, 1) * np.clip(1.25 - np.abs(Z + 0.45), 0, 1)
        r = np.sqrt((X - 0.4) ** 2 + (Z + 0.7) ** 2)
        a = np.arctan2(Z + 0.7, X - 0.4)
        rays = (0.5 + 0.5 * np.cos(a * 15 + 1.3 * np.sin(r * 2.2))) ** 2 * np.exp(-((r - 1.75) / 0.7) ** 2) * np.clip(ay - 0.7, 0, 1)
        folds = np.sin(X * 3.1 + 1.4 * np.sin(Z * 1.7 + 0.6) + 1.1 * np.sin(Y * 1.9)) * np.sin(Z * 2.3 + 1.2 * np.sin(X * 1.3))
        fine = np.sin(X * 11 + 3 * np.sin(Z * 2.1) + 2 * np.sin(Y * 3)) * np.sin(Z * 9 + 2.5 * np.sin(X * 1.9))
        body = np.clip(1 - F.at["flex"] * 3, 0, 1) * np.clip(1 - F.at["glow"] * 2, 0, 1)
        return (0.17 * gill + 0.085 * rays + 0.05 * folds + 0.018 * fine) * body
    f.carve(relief)
    # gums: a swollen bump at every upper tooth, planned before the skin is cut
    ut, lt = plan_teeth()
    for (b, d, L, r, bk, big) in ut: f.blob(b, r * 1.75, 0.1, tint=0.72)
    f.skin("skin", mat("living_angler"), R, 27000)
    for i, (c, r) in enumerate(eyes):
        e = eyeball(f"eye_{i}", c, r, R, 0, 0.13 * i, 28 if r > 0.4 else 14)
    join_eyes(R)

    # ================================================= the jaw
    j = Flesh((-5.8, -3.0, -7.0), (1.7, 3.0, 0.4), 0.05)
    T = np.linspace(-0.99, 0.99, 45)
    rim = [lower_lip(t) for t in T]
    for q in np.linspace(0.04, 1, 15):                          # a hollow scoop, rim to keel
        w = math.cos(q * math.pi / 2) ** 0.62 if q < 1 else 0.0
        dp = math.sin(q * math.pi / 2)
        p = []
        for t, L in zip(T, rim):
            c = math.cos(t * math.pi / 2)
            p.append((0.3 + (L[0] - 0.3) * (1 - 0.3 * q ** 2.2), L[1] * w, L[2] - dp * (0.75 + 1.15 * (1 - (2 * c - 1.05) ** 2 * 0.5) * c ** 0.25)))
        j.stroke(p, [0.2 + 0.07 * q] * 45, 0.2, tint=(0.08, 0.08))
    j.stroke(rim, [0.29 + 0.05 * math.sin(i * 1.7) for i in range(45)], 0.18, tint=(0.42, 0.42))
    j.blob((-4.0, 0, -1.75), (0.55, 0.75, 0.55), 0.4)           # the chin
    for y in (-1, 1): j.blob((0.2, y * 2.0, -1.25), (0.6, 0.35, 0.5), 0.3)
    # tongue: a fat warty slab with lights in it
    j.stroke([(0.6, 0, -1.95), (-0.8, 0, -1.75), (-2.2, 0, -1.85), (-3.0, 0, -1.6)], [0.75, 0.72, 0.55, 0.2], 0.25, tint=(0.75, 0.9), glow=(0.45, 0.1))
    for i in range(30):
        s = surface(j, (rng.uniform(-2.6, 0), 0, -1.9), (0, rng.uniform(-0.7, 0.7), 1))
        j.blob(s, rng.uniform(0.05, 0.1), 0.06, glow=0.85, tint=0.9)
    # beard: tassels all along the jaw line
    for i in range(30):
        t = rng.uniform(-0.85, 0.85)
        L = lower_lip(t)
        s = surface(j, (L[0] * 0.7, L[1] * 0.35, -2.1), (L[0] * 0.5 - 0.1, L[1] * 1.0, rng.uniform(-1.9, -0.3)))
        j.stroke(curl(s, (-0.1, L[1] * 0.25, -0.8), rng.uniform(0.35, 0.95), bend=(0.8, 0, -0.3), n=7, wobble=0.6, seed=i + 60), taper(0.095, 0.045, 8), 0.1,
                 flex=(0, 0.9), tint=(0.1, 0.95), glow=(0, 0.8 if i % 3 == 0 else 0), phase=rng.random())
    # the barbel: a glowing root-tree under the chin
    def branch(p, d, L, r, depth, ph, fl):
        c = curl(p, d, L, bend=(rng.uniform(-0.3, 0.45), rng.uniform(-0.5, 0.2), rng.uniform(-0.5, 0.2)), n=8, wobble=0.6, seed=int(rng.integers(999)))
        j.stroke(c, taper(r, r * 0.62, 9), 0.06, flex=(fl, min(1, fl + 0.32)), tint=(0.2 + 0.25 * (3 - depth), 0.45 + 0.25 * (3 - depth)), glow=(0.1, 0.35 if depth else 1.0), phase=ph)
        if depth == 0:
            j.blob(c[-1], r * 1.45, 0.04, flex=min(1, fl + 0.32), glow=1, tint=1, phase=ph)
            return
        for k in range(3 if depth == 2 else 2):
            a = c[5 + (k % 3)] if k else c[-1]
            branch(a, unit(c[-1] - c[-3]) + np.array((rng.uniform(-0.7, 0.8), rng.uniform(-0.8, 0.8), -0.3)), L * 0.62, r * 0.66, depth - 1, ph, fl + 0.3)
    branch(surface(j, (-3.4, 0, -2.0), (-0.25, 0, -1)) + np.array((0, 0, 0.05)), (-0.1, 0, -1), 1.5, 0.15, 2, 0.35, 0.05)
    j.carve(lambda X, Y, Z, F: (0.045 * np.sin(X * 3.3 + 1.5 * np.sin(Y * 2.2)) * np.sin(Z * 3.7 + X) + 0.045 * (0.5 + 0.5 * np.cos(np.arctan2(Y, X + 1.2) * 26)) ** 2 * (Z < -1.7)
                                + 0.016 * np.sin(X * 11 + 3 * np.sin(Z * 2.4)) * np.sin(Y * 10 + 2 * np.sin(X * 2))) * np.clip(1 - F.at["flex"] * 3, 0, 1) * np.clip(1 - F.at["glow"] * 2, 0, 1))
    for (b, d, L, r, bk, big) in lt: j.blob(b, r * 1.75, 0.1, tint=0.72)
    J = j.skin("jaw", mat("living_angler"), R, 15000)
    pivot(J, HINGE, R, (0, 0, 0))

    # ================================================= teeth
    small = {"u": [], "l": []}
    plate = 0
    for side, plan in (("u", ut), ("l", lt)):
        for (b, d, L, r, bk, big) in plan:
            ob = fang("t", b, d, L, r, bk, R, 8 if L > 0.6 else 6, 8 if L > 0.6 else 5)
            if big:
                ob.name = f"plate_{big - 1}"
                pivot(ob, b, R if side == "u" else J, (0, 0, 0) if side == "u" else HINGE)
            else: small[side].append(ob)
    join(small["u"], "teeth_upper")
    tl = join(small["l"], "teeth_lower")
    pivot(tl, HINGE, J, HINGE)

    # ================================================= the lure
    pts = [np.array(p, float) for p in ((-1.35, 0, 2.7), (-2.35, 0, 4.75), (-4.35, 0, 5.75), (-6.05, 0, 5.05))]
    bows = [(0.35, 0, 0.1), (0.1, 0, 0.3), (-0.1, 0, 0.32)]
    parent, at = R, np.zeros(3)
    for i in range(3):
        a, b = pts[i], pts[i + 1]
        lo, hi = np.minimum(a, b) - 1.5, np.maximum(a, b) + 1.5
        s = Flesh(lo, hi, 0.035)
        mid = (a + b) / 2 + np.array(bows[i])
        p = [(1 - t) ** 2 * a + 2 * t * (1 - t) * mid + t * t * b for t in np.linspace(0, 1, 19)]
        r0, r1 = [(0.3, 0.17), (0.17, 0.115), (0.115, 0.075)][i]
        s.stroke(p, [r0 + (r1 - r0) * t + 0.022 * math.sin(t * 40) for t in np.linspace(0, 1, 19)], 0.1, tint=(0.1 + 0.25 * i, 0.35 + 0.25 * i), glow=(0.12 * i, 0.12 * i + 0.12))
        s.blob(a, r0 * 1.28, 0.08, tint=0.2 + 0.2 * i)           # knuckle
        s.blob(b, r1 * 1.28, 0.08, tint=0.4 + 0.2 * i)
        for k in range(7):                                       # hairs on the rod
            c = p[2 + k * 2]
            s.stroke(curl(c, (rng.uniform(-0.2, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 0.6)), rng.uniform(0.25, 0.5), bend=(0.5, 0, -0.6), n=5, seed=k + 9 * i), taper(0.05, 0.036, 6), 0.05,
                     flex=(0, 0.7), tint=(0.3, 1), glow=(0, 0.8 if k % 2 else 0), phase=rng.random())
        ob = s.skin(f"lure_{i}", mat("living_lure"), R, 1500)
        pivot(ob, a, parent, at)
        parent, at = ob, a
    # the bulb hangs off the end, in a cage of filaments
    B = pts[3] + np.array((-0.42, 0, -0.42))
    s = Flesh(B - 2.7, B + (2.7, 2.7, 1.6), 0.035)
    s.stroke([pts[3], pts[3] + (-0.22, 0, -0.14), B], [0.1, 0.15, 0.3], 0.12, glow=(0.2, 0.9), tint=(0.6, 0.9))
    s.blob(B, (0.44, 0.44, 0.5), 0.12, glow=1, tint=1)
    for k in range(11):
        a = 2 * math.pi * k / 11
        o = np.array((math.cos(a), math.sin(a), 0))
        L = (0.75, 1.0, 1.75)[(k * 5) % 3]
        s.stroke(curl(B + o * 0.3 + (0, 0, -0.22), o * 0.9 + (0, 0, -0.5), L, bend=(-o[0] * 0.5, -o[1] * 0.5, -0.7 + 0.9 * (k % 2)), n=9), taper(0.075, 0.036, 10), 0.06,
                 flex=(0.05, 0.75), tint=(0.8, 1), glow=(0.75, 0.3), phase=(k * 0.37) % 1)
        # bead on the tip
        q = curl(B + o * 0.3 + (0, 0, -0.22), o * 0.9 + (0, 0, -0.5), L, bend=(-o[0] * 0.5, -o[1] * 0.5, -0.7 + 0.9 * (k % 2)), n=9)[-1]
        s.blob(q, 0.075, 0.04, flex=0.75, tint=1, glow=1, phase=(k * 0.37) % 1)
    bulb = s.skin("bulb", mat("living_lure"), R, 4200)
    pivot(bulb, pts[3], parent, at)
    empty("socket_lure", B - pts[3], bulb)

    # ================================================= heart and sockets
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.72, location=(0.1, 0, -0.75))
    h = bpy.context.object; h.name = "heart"; h.data.shade_smooth()
    h.data.materials.clear(); h.data.materials.append(mat("core")); h.parent = R
    empty("socket_core", (-1.1, 0, -0.7), R)
    empty("socket_mouth", (-2.7, 0, -0.6), R)
    empty("socket_tail", (6.2, 0, 0.4), R)
    empty("socket_eye", (-1.9, -1.9, 1.8), R)
    for i, p in enumerate(((-2.6, 0.9, 0.2), (-2.6, -0.9, 0.2), (-3.2, 0.7, -1.4), (-3.2, -0.7, -1.4))): empty(f"socket_vent_{i}", p, R)
    return R


def plan_teeth():
    """(base, direction, length, radius, curve, fang number or 0) for both jaws."""
    r = np.random.default_rng(5)
    up, lo = [], []
    fangs_u = {-0.2: (1, 2.0), 0.16: (3, 1.75), -0.46: (5, 1.55)}
    fangs_l = {-0.1: (2, 2.05), 0.27: (4, 1.7), -0.36: (6, 1.75)}
    for out, lip, fangs, sgn in ((up, upper_lip, fangs_u, -1), (lo, lower_lip, fangs_l, 1)):
        ts = list(np.linspace(-0.82, 0.82, 25) + r.uniform(-0.022, 0.022, 25))
        ts = [t for t in ts if all(abs(t - q) > 0.05 for q in fangs)]
        for t in ts + list(fangs):
            b = lip(t)
            o = unit((b[0] - 0.2, b[1], 0))
            big, L = fangs.get(t, (0, 0))
            if not big: L = (0.35 + 1.0 * r.random() ** 1.6) * (1.15 - 0.55 * abs(t))
            lean = r.uniform(0.05, 0.4)
            d = np.array((o[0] * lean + r.normal() * 0.1, o[1] * lean + r.normal() * 0.1, sgn * 1.0))
            out.append((b + np.array((0, 0, sgn * 0.12)) - o * 0.03, d, L, 0.05 + 0.062 * L, -o * (0.35 + 0.35 * r.random()), big))
        for t in np.linspace(-0.6, 0.6, 13):                     # a second row behind, folded back
            b = lip(t); o = unit((b[0] - 0.2, b[1], 0))
            out.append((b - o * 0.24 + np.array((0, 0, sgn * 0.08)), -o * 0.7 + np.array((r.normal() * 0.15, r.normal() * 0.15, sgn * 1.0)), r.uniform(0.25, 0.6), 0.06, -o * 0.6, 0))
    return up, lo


if __name__ == "__main__":
    reset()
    R = angler()
    export("public/models/boss_angler.glb", export_vertex_color="ACTIVE", export_all_vertex_colors=False)
