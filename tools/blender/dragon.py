"""The guardian of Ember Reach: a fire-breathing space dragon. Run: blender -b -P tools/blender/dragon.py

A furnace with wings. The fire is lit in the chest (behind two armoured doors,
the only soft spot), and you can watch it climb the throat before it breathes.
One fused skin over a real skeleton (rig.py), so neck, tail and wings bend.

  neck_0..4, head     jaw hangs on head
  tail_0..7
  wingL_0 (shoulder) wingL_1 (elbow) wingL_2 (wrist) wingL_f0..f3 (fingers); wingR_* is the far one
  armL_0/1, legL_0/1 and R
  door_u, door_d      the furnace doors
  plate_0..5          the great back spines: they snap off as it weakens

On the skin, uv.y is the way the fire goes: 0 in the chest .. 1 at the lips.
Faces -X, Z up, -Y toward the camera (see flesh.py).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
import numpy as np
from kit import reset, root, empty, export, mat
from flesh import Flesh, curl, taper
from living import eyeball, join_eyes, lid_ring
from angler import surface, join, unit
from rig import armature, bind, hang, near, verts

rng = np.random.default_rng(3)

NECK = [(-0.35, 0, 0.75), (-1.55, 0, 1.75), (-2.25, 0, 2.95), (-3.05, 0, 3.85), (-4.1, 0, 4.15), (-5.0, 0, 3.75)]
TAIL = [(4.7, 0, 0.1), (5.9, 0, -0.35), (7.1, 0, -1.0), (8.3, 0, -1.45), (9.5, 0, -1.4), (10.5, 0, -0.8), (11.2, 0, 0.15), (11.5, 0, 1.2), (11.3, 0, 2.2)]
H = np.array(NECK[-1])
CORE = np.array((-1.05, -0.12, -0.45))


def smooth(pts, n):
    """A rounded path through points (Catmull-Rom)."""
    P = [np.array(p, float) for p in pts]
    P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    out = []
    for u in np.linspace(0, len(pts) - 1, n):
        i = min(int(u), len(pts) - 2); t = u - i
        a, b, c, d = P[i:i + 4]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out


def horn(name, base, d, length, r, bend, parent, sides=9, rings=11, flat=1.0, ridges=5, material="horn"):
    """A ridged horn, spine, claw or tooth. u runs root -> tip for the shader."""
    d = unit(d); bend = np.array(bend, float)
    ref = (0, 1, 0) if abs(d[1]) < 0.8 else (1, 0, 0)
    V, F, U = [], [], []
    p = np.array(base, float) - d * r * 0.9
    for i in range(rings):
        t = i / (rings - 1)
        h = unit(d + bend * t)
        s2 = np.cross(h, ref); s2 = unit(s2); s3 = np.cross(h, s2)
        rad = r * (1 - t) ** 0.8 * (1 + 0.1 * (ridges > 0) * abs(math.sin(t * math.pi * ridges)) * (1 - t)) + 0.008
        for k in range(sides):
            a = 2 * math.pi * k / sides
            V.append(tuple(p + (s2 * math.cos(a) + s3 * math.sin(a) * flat) * rad)); U.append(t)
        p = p + h * (length + r * 0.9) / (rings - 1)
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            F.append((a, b, b + sides, a + sides))
    F.append(tuple(range((rings - 1) * sides, rings * sides)))
    me = bpy.data.meshes.new(name)
    me.from_pydata(V, [], F); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.shade_smooth()
    me.materials.append(mat(material))
    uv = me.uv_layers.new(name="skin")
    for l in me.loops: uv.data[l.index].uv = (U[l.vertex_index], 0)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def scutes(f, path, radii, n, width, thick, lift, phases, glow=1.0, y_squash=1.0):
    """Belly plates along a limb, with the fire showing in the gaps between them."""
    P = smooth(path, 60)
    R_ = np.interp(np.linspace(0, 1, 60), np.linspace(0, 1, len(radii)), radii)
    at = lambda u: np.array([np.interp(u, np.linspace(0, 1, 60), [p[k] for p in P]) for k in range(3)])
    def frame(u):
        t = unit(at(min(1, u + 0.02)) - at(max(0, u - 0.02)))
        return at(u), np.array((-t[2], 0, t[0])), np.interp(u, np.linspace(0, 1, 60), R_)
    line = [frame(u) for u in np.linspace(0, 1, 40)]
    for k in range(40 - 1):
        ph = phases[0] + (phases[1] - phases[0]) * k / 39
        a, b = line[k], line[k + 1]
        f.stroke([a[0] + a[1] * a[2] * 0.62, b[0] + b[1] * b[2] * 0.62], [a[2] * 0.5, b[2] * 0.5], 0.06, glow=(glow, glow), tint=(0.8, 0.8), phase=ph)
    for i in range(n):
        u = (i + 0.5) / n
        c, nrm, r = frame(u)
        ph = phases[0] + (phases[1] - phases[0]) * u
        arc = [c + nrm * r * math.cos(a) * lift + np.array((0, 1, 0)) * r * math.sin(a) * lift * y_squash for a in np.linspace(-width, width, 13)]
        f.stroke(arc, [thick * r * (0.72 + 0.28 * math.cos(a / width * 1.4)) for a in np.linspace(-width, width, 13)], 0.035, tint=(0.75, 0.75), phase=ph)


def scales(F_, X, Y, Z, size, amount):
    """Rows of overlapping scales pressed into the hide (a jittered lattice)."""
    q = np.stack([X / size, Y / size, Z / size])
    best = np.full(X.shape, 9.0, np.float32); second = best.copy()
    base = np.floor(q)
    for o in np.ndindex(2, 2, 2):
        g = base + np.array(o)[:, None, None, None]
        s = np.sin(g[0] * 127.1 + g[1] * 311.7 + g[2] * 74.7) * 43758.5453
        j = np.stack([s - np.floor(s), (s * 1.7) - np.floor(s * 1.7), (s * 2.3) - np.floor(s * 2.3)]) - 0.5
        d = np.sqrt(((g + j * 0.6 - q) ** 2).sum(0))
        second = np.where(d < best, best, np.minimum(second, d)); best = np.minimum(best, d)
    return amount * (1 - np.clip((second - best) / 0.35, 0, 1)) ** 2


def body(R, arm):
    f = Flesh((-6.0, -2.6, -4.6), (12.2, 2.6, 5.6), 0.05)
    # ---- the trunk: a deep furnace chest, a tucked waist, heavy hips
    f.blob((0.35, 0, -0.1), (1.95, 1.35, 1.75), 0.3)
    f.blob((-0.55, 0, 0.35), (1.15, 1.05, 1.15), 0.5)
    f.blob((2.35, 0, 0.3), (1.7, 0.95, 1.05), 0.6)
    f.blob((3.9, 0, 0.15), (1.25, 1.0, 1.05), 0.6)
    for y in (-1, 1):
        f.blob((0.75, y * 0.95, 1.0), (1.05, 0.5, 0.75), 0.4)       # shoulder muscle under the wing
        for i in range(5):                                          # ribs
            x = 0.55 + 0.52 * i
            p = [(x + 0.5 * math.sin(a) + 0.12 * i, y * (1.36 - 0.075 * i) * math.sin(a + 0.35) ** 0.8, 0.15 - 1.5 * (1 - 0.08 * i) * math.cos(a) * 0.95) for a in np.linspace(0.45, 2.1, 9)]
            f.stroke(p, taper(0.07, 0.11, 9, 0.05), 0.16)
    # ---- neck and tail
    nr = [1.02, 0.86, 0.7, 0.6, 0.55, 0.52]
    N = smooth(NECK, 41)
    for k in range(40):
        a, b = np.interp([k, k + 1], np.linspace(0, 40, 6), nr)
        f.stroke([N[k], N[k + 1]], [a, b], 0.14 if k else 0.5, phase=0.1 + 0.7 * k / 40)
    T = smooth([(3.9, 0, 0.2)] + TAIL, 60)
    f.stroke(T, [0.98 * (1 - i / 59) ** 0.85 + 0.1 for i in range(60)], 0.3)
    scutes(f, NECK, nr, 17, 0.95, 0.27, 0.95, (0.1, 0.8))
    scutes(f, [(0.4, 0, -0.35), (1.6, 0, -0.05), (2.8, 0, 0.1), (3.9, 0, 0.0)][::-1], [0.95, 0.88, 1.0, 1.35], 9, 0.8, 0.2, 0.98, (0, 0), 0.7)
    scutes(f, ([(3.9, 0, 0.1)] + TAIL)[::-1], [0.16, 0.24, 0.34, 0.46, 0.58, 0.7, 0.8, 0.88, 0.95, 1.0], 24, 0.85, 0.25, 0.96, (0, 0), 0.6)
    # ---- limbs: folded forelegs with grasping claws, big hind legs trailing
    for y in (-1, 1):
        f.stroke(smooth([(0.75, y * 1.0, -0.75), (1.45, y * 1.7, -1.75), (0.75, y * 1.75, -2.35), (-0.35, y * 1.6, -2.65)], 16), [0.6 - 0.36 * (i / 15) ** 0.8 + 0.07 * math.sin(i * 0.9) for i in range(16)], 0.25)
        f.blob((-0.45, y * 1.6, -2.7), (0.34, 0.3, 0.22), 0.12)
        f.stroke(smooth([(3.95, y * 0.75, -0.1), (3.35, y * 1.35, -1.35), (4.35, y * 1.45, -2.3), (4.75, y * 1.4, -3.05)], 16), [0.95 - 0.7 * (i / 15) ** 0.75 for i in range(16)], 0.3)
        f.blob((4.55, y * 1.4, -3.2), (0.42, 0.32, 0.22), 0.14)
        for j in range(4):
            a = (j - 1.5) * 0.42
            f.stroke([(-0.55, y * 1.6, -2.72), (-0.95, y * 1.6 + math.sin(a) * 0.5, -2.72), (-1.2, y * 1.6 + math.sin(a) * 0.72, -2.98)], [0.17, 0.135, 0.1], 0.08)
            f.stroke([(4.4, y * 1.4, -3.25), (4.02, y * 1.4 + math.sin(a) * 0.5, -3.3), (3.75, y * 1.4 + math.sin(a) * 0.7, -3.55)], [0.18, 0.14, 0.1], 0.08)
    # ---- the furnace: a hollow in the breast with its edges glowing
    f.cut(CORE + (-0.62, 0, 0), (1.25, 1.02, 1.0), 0.14, glow=1.0)
    ring = [CORE + np.array((-0.05 - 0.55 * abs(math.cos(a)) ** 2 * 0.4, 1.12 * math.cos(a), 1.12 * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 33)]
    f.stroke(ring, [0.17 + 0.05 * (i % 2) for i in range(33)], 0.1, tint=(0.35, 0.35), glow=(0.35, 0.35))
    f.carve(lambda X, Y, Z, F: (scales(F, X, Y, Z, 0.42, 0.055) + 0.012 * np.sin(X * 9 + 2 * np.sin(Z * 4)) * np.sin(Z * 8 + Y * 5)) * np.clip(1 - F.at["tint"] * 1.6, 0, 1) * np.clip(1 - F.at["glow"], 0, 1))
    ob = f.skin("body", mat("ember_dragon"), R, 30000)
    seg = {"spine": ((0.2, 0, 0), (2.2, 0, 0.3), 1.5), "hips": ((3.2, 0, 0.2), (4.4, 0, 0.1), 1.05)}
    for i in range(5): seg[f"neck_{i}"] = (NECK[i], NECK[i + 1], 0.75)
    for i in range(8): seg[f"tail_{i}"] = (TAIL[i], TAIL[i + 1], 0.75 - 0.06 * i)
    for s, y in (("L", -1), ("R", 1)):
        seg[f"arm{s}_0"] = ((1.05, y * 1.45, -1.35), (1.45, y * 1.7, -1.75), 0.5)
        seg[f"arm{s}_1"] = ((0.95, y * 1.75, -2.25), (-1.0, y * 1.6, -2.75), 0.5)
        seg[f"leg{s}_0"] = ((3.6, y * 1.25, -1.1), (3.4, y * 1.35, -1.4), 0.6)
        seg[f"leg{s}_1"] = ((3.9, y * 1.45, -1.9), (4.4, y * 1.4, -3.2), 0.55)
    bind(ob, arm, near(verts(ob), seg))
    return f


def claws(R, arm):
    for s, y in (("L", -1), ("R", 1)):
        for limb, tips in ((f"arm{s}_1", [(-1.2, y * 1.6 + math.sin((j - 1.5) * 0.42) * 0.72, -2.98) for j in range(4)]),
                           (f"leg{s}_1", [(3.75, y * 1.4 + math.sin((j - 1.5) * 0.42) * 0.7, -3.55) for j in range(4)])):
            obs = [horn("c", t, (-0.45, 0, -0.85), 0.62, 0.115, (0.9, 0, -0.2), R, 7, 7, 0.8, 0) for t in tips]
            hang(join(obs, f"claws_{limb}"), arm, limb, tips[0])


def spines(f, R, arm):
    """The ridge down the back. Six great ones are the armour that breaks away."""
    small = []; W = {}
    line = smooth(NECK[::-1] + [(1.2, 0, 1.2), (2.6, 0, 1.0), (3.9, 0, 0.9)] + TAIL, 90)
    big = {}
    i = 3; row = []
    while i < 88:
        p = line[i]; t = unit(line[i + 1] - line[i - 1])
        n = np.array((-t[2], 0, t[0])); n = n if n[2] > -0.2 or t[0] < 0.2 else -n
        row.append((i, p, t, n)); i += 3 if i < 70 else 2
    for (i, p, t, n) in row:
        s = surface(f, p, n, 3.0)
        x = p[0]
        size = 0.34 + 0.55 * math.exp(-((i - 36) / 17) ** 2) + 0.1 * (i < 20)
        if 24 <= i <= 44 and len(big) < 6:
            k = len(big)
            ob = horn(f"plate_{k}", s, n + t * 0.55, 1.35 + 0.35 * math.sin(k / 5 * math.pi), 0.36, t * 0.9, R, 10, 11, 0.42, 6)
            big[k] = (ob, s, "neck_0" if x < -0.9 else "spine" if x < 2.6 else "hips")
        else:
            small.append(horn("s", s, n + t * 0.6, size * (0.45 if i > 70 else 1.0) + 0.1, 0.1 + 0.11 * size, t * 0.9, R, 7, 7, 0.45, 0))
    for y in (-1, 1):                       # a second, lower row either side of the spine
        for i in range(8, 66, 4):
            t = unit(line[i + 1] - line[i - 1]); n = np.array((-t[2], 0, t[0]))
            s = surface(f, line[i], n * 0.75 + np.array((0, y * 0.75, 0)), 3.0)
            small.append(horn("s", s, n * 0.7 + t * 0.9 + np.array((0, y * 0.5, 0)), 0.3, 0.095, t * 0.7, R, 6, 6, 0.7, 0))
    # the tail ends in a burning blade: four hooked spikes
    tip = np.array(TAIL[-1])
    for dd, L in (((0.1, 0, 1), 1.5), ((0.8, 0, 0.75), 1.05), ((-0.75, 0, 0.75), 1.05), ((0.1, -0.8, 0.8), 0.8)):
        small.append(horn("s", tip, dd, L, 0.16, (0.1, 0, 0.5), R, 8, 8, 0.6, 0))
    ob = join(small, "spines")
    seg = {"spine": ((0.0, 0, 1), (2.4, 0, 1), 1.2), "hips": ((3.2, 0, 1), (4.4, 0, 0.8), 1.0)}
    for i in range(5): seg[f"neck_{i}"] = (NECK[i], NECK[i + 1], 0.75)
    for i in range(8): seg[f"tail_{i}"] = (TAIL[i], TAIL[i + 1], 0.75 - 0.05 * i)
    bind(ob, arm, near(verts(ob), seg))
    for k, (o, s, b) in big.items(): hang(o, arm, b, s)


def head(R, arm):
    h = lambda x, y, z: H + np.array((x, y, z))
    f = Flesh(H + (-3.4, -1.5, -1.5), H + (1.5, 1.5, 1.7), 0.03)
    f.stroke([h(0.9, 0, -0.05), h(0.2, 0, 0.0)], [0.5, 0.6], 0.2, phase=0.85)
    f.blob(h(-0.15, 0, 0.18), (0.8, 0.6, 0.58), 0.15, phase=0.9)
    f.stroke([h(-0.5, 0, 0.18), h(-1.3, 0, 0.08), h(-2.1, 0, -0.02), h(-2.62, 0, -0.06)], [0.5, 0.38, 0.33, 0.27], 0.2, phase=0.95)
    f.stroke([h(-0.7, 0, 0.5), h(-1.5, 0, 0.36), h(-2.35, 0, 0.24)], [0.12, 0.1, 0.09], 0.15, tint=(0.1, 0.3), phase=0.95)    # bridge
    for y in (-1, 1):
        f.stroke([h(0.55, y * 0.42, 0.5), h(-0.25, y * 0.56, 0.56), h(-0.85, y * 0.46, 0.46), h(-1.25, y * 0.3, 0.3)], [0.12, 0.2, 0.16, 0.06], 0.12, phase=0.9)
        f.blob(h(0.0, y * 0.5, -0.2), (0.6, 0.24, 0.42), 0.2, phase=0.9)
        f.stroke([h(-0.35, y * 0.5, 0.0), h(-1.0, y * 0.42, -0.08), h(-1.7, y * 0.32, -0.1)], [0.16, 0.14, 0.1], 0.14, phase=0.95)       # cheekbone
        f.blob(h(-2.5, y * 0.2, 0.12), (0.24, 0.15, 0.17), 0.1, phase=1)
        f.cut(h(-2.66, y * 0.27, 0.16), (0.12, 0.08, 0.075), 0.04, glow=1)
    f.cut(h(-1.75, 0, -0.72), (1.95, 0.9, 0.55), 0.08, glow=0.7)
    lip = lambda t: h(0.1 - 2.75 * math.cos(t * math.pi / 2) ** 0.7, 0.5 * math.sin(t * math.pi / 2) * (0.75 + 0.25 * abs(t)), -0.26 + 0.05 * math.cos(t * 9) - 0.1 * (abs(t) < 0.2))
    f.stroke([lip(t) for t in np.linspace(-1, 1, 41)], [0.105 + 0.02 * math.sin(i * 1.9) for i in range(41)], 0.09, tint=(0.45, 0.45), phase=1)
    eyes = []
    for y in (-1, 1):
        ax = unit((-0.42, y * 0.88, 0.1))
        s = surface(f, h(-0.62, 0, 0.27), (-0.1, y, 0.0))
        c = s - ax * 0.09
        f.blob(c - ax * 0.05, 0.25, 0.08, phase=0.9)
        lid_ring(f, c, ax, 0.2, 0.05, 0.03, tint=(0.3, 0.3))
        f.cut(c + ax * 0.09, 0.19, 0.02, glow=0.5)
        f.stroke([h(-0.05, y * 0.62, 0.5), h(-0.6, y * 0.62, 0.47), h(-1.05, y * 0.46, 0.3)], [0.1, 0.115, 0.05], 0.05)       # a scowl
        eyes.append((c, 0.185))
    f.carve(lambda X, Y, Z, F: (scales(F, X, Y, Z, 0.22, 0.03)) * np.clip(1 - F.at["tint"] * 1.6, 0, 1) * np.clip(1 - F.at["glow"] * 2, 0, 1))
    sk = f.skin("skull", mat("ember_dragon"), R, 12000)
    hang(sk, arm, "head", H)
    R.name = "dragon"
    es = [eyeball(f"eye_{i}", c, r, R, 0, 0.0, 20) for i, (c, r) in enumerate(eyes)]
    hang(join(es, "eyes"), arm, "head", H)
    # ---- crown: two great horns, two lesser, a fan of cheek spikes, a nose horn
    crown = []
    for y in (-1, 1):
        crown.append(horn("n", h(0.3, y * 0.4, 0.55), (0.95, y * 0.32, 0.5), 2.5, 0.25, (0.1, -y * 0.12, 0.75), R, 12, 18, 1, 9))
        crown.append(horn("n", h(0.45, y * 0.52, 0.2), (1, y * 0.5, 0.12), 1.35, 0.16, (0.1, -y * 0.2, 0.55), R, 9, 12, 1, 6))
        crown.append(horn("n", h(-0.55, y * 0.52, 0.66), (0.45, y * 0.3, 0.9), 0.5, 0.11, (0.7, 0, 0), R, 8, 8, 1, 0))
        for i in range(4):
            crown.append(horn("n", h(0.3 - 0.2 * i, y * 0.64, -0.12 - 0.14 * i), (0.9 - 0.1 * i, y * 0.75, -0.25 - 0.2 * i), 0.75 - 0.12 * i, 0.09, (0.4, -y * 0.3, 0.2), R, 7, 8, 1, 0))
        for i in range(3):
            crown.append(horn("n", h(-0.95 - 0.42 * i, y * (0.14 - 0.02 * i), 0.52 - 0.1 * i), (0.5, y * 0.3, 1), 0.26 - 0.05 * i, 0.07, (0.6, 0, 0), R, 6, 6, 1, 0))
    crown.append(horn("n", h(-2.35, 0, 0.26), (-0.05, 0, 1), 0.62, 0.13, (0.8, 0, 0), R, 9, 10, 1, 0))
    hang(join(crown, "horns"), arm, "head", H)
    r = np.random.default_rng(8)
    tu = []
    for t in np.linspace(-0.8, 0.8, 23):
        b = lip(t); o = unit((b[0] - H[0] + 0.6, b[1], 0))
        L = 0.62 if abs(abs(t) - 0.29) < 0.04 else r.uniform(0.2, 0.36) * (1.1 - 0.4 * abs(t))
        tu.append(horn("t", b + (0, 0, -0.06), (o[0] * 0.15, o[1] * 0.2, -1), L, 0.045 + 0.075 * L, -o * 0.35, R, 7, 7, 1, 0, "tooth"))
    hang(join(tu, "teeth_upper"), arm, "head", H)

    # ---- the lower jaw
    J = h(0.02, 0, -0.38)
    j = Flesh(H + (-3.2, -1.3, -1.6), H + (0.8, 1.3, 0.2), 0.03)
    rim = lambda t: h(0.05 - 2.5 * math.cos(t * math.pi / 2) ** 0.7, 0.47 * math.sin(t * math.pi / 2) * (0.75 + 0.25 * abs(t)), -0.46 - 0.12 * math.sin(math.pi * math.cos(t * math.pi / 2) ** 0.8) + 0.06 * (abs(t) < 0.25))
    TT = np.linspace(-1, 1, 41)
    for q in np.linspace(0, 1, 9):
        p = []
        for t in TT:
            b = rim(t)
            p.append((b[0] + (H[0] - b[0]) * 0.12 * q, b[1] * math.cos(q * math.pi / 2) ** 0.7 if q < 1 else 0, b[2] - 0.34 * math.sin(q * math.pi / 2) * (0.6 + 0.4 * abs(t))))
        j.stroke(p, [0.105] * 41, 0.08, tint=(0.4 if q < 0.1 else 0.05,) * 2, phase=1)
    j.stroke([h(0.2, 0, -0.62), h(-0.7, 0, -0.66), h(-1.5, 0, -0.62), h(-2.0, 0, -0.52)], [0.26, 0.22, 0.17, 0.09], 0.1, glow=(1, 0.45), tint=(0.9, 0.9), phase=1)   # tongue, lit from the throat
    for y in (-1, 1): j.blob(h(0.05, y * 0.46, -0.5), (0.4, 0.2, 0.3), 0.15, phase=0.95)
    j.carve(lambda X, Y, Z, F: scales(F, X, Y, Z, 0.22, 0.03) * np.clip(1 - F.at["tint"] * 2, 0, 1) * np.clip(1 - F.at["glow"] * 2, 0, 1))
    jaw = j.skin("jaw", mat("ember_dragon"), R, 6000)
    parts = []
    for t in np.linspace(-0.76, 0.76, 19):
        b = rim(t); o = unit((b[0] - H[0] + 0.6, b[1], 0))
        L = 0.55 if abs(abs(t) - 0.17) < 0.04 else r.uniform(0.17, 0.32) * (1.1 - 0.4 * abs(t))
        parts.append(horn("t", b + (0, 0, 0.06), (o[0] * 0.2, o[1] * 0.2, 1), L, 0.045 + 0.07 * L, -o * 0.35, R, 7, 7, 1, 0, "tooth"))
    tl = join(parts, "teeth_lower")
    beard = []
    for y in (-1, 1):
        for i in range(4):
            beard.append(horn("b", h(-0.35 - 0.45 * i, y * 0.3 * (1 - 0.12 * i), -0.84), (0.55, y * 0.35, -0.8), 0.55 - 0.08 * i, 0.075, (0.8, 0, 0.2), R, 6, 7, 1, 0))
    beard.append(horn("b", h(-2.2, 0, -0.7), (0.25, 0, -1), 0.6, 0.1, (0.9, 0, 0), R, 8, 8, 1, 0))
    bd = join(beard, "beard")
    hang(jaw, arm, "head", J)
    bpy.context.view_layer.update()
    from mathutils import Matrix, Vector
    for o in (tl, bd):
        o.data.transform(Matrix.Translation(-Vector(J))); o.parent = jaw; o.location = (0, 0, 0)


def sheet(name, grid, material, parent, tint, flex, glow, phase=0.0):
    """A membrane: grid[i][j] = point. i runs across (finger to finger), j root -> trailing edge."""
    ni, nj = len(grid), len(grid[0])
    V = [tuple(p) for row in grid for p in row]
    F = [(i * nj + j, (i + 1) * nj + j, (i + 1) * nj + j + 1, i * nj + j + 1) for i in range(ni - 1) for j in range(nj - 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); me.update()
    me.shade_smooth(); me.materials.append(mat(material))
    A = [(tint(i / (ni - 1), j / (nj - 1)), flex(i / (ni - 1), j / (nj - 1)), glow(i / (ni - 1), j / (nj - 1))) for i in range(ni) for j in range(nj)]
    col = me.color_attributes.new("skin", "FLOAT_COLOR", "POINT")
    for k, (t, fl, gl) in enumerate(A): col.data[k].color = (1, 1, gl, fl)
    me.color_attributes.active_color = col
    uv = me.uv_layers.new(name="skin")
    for l in me.loops: uv.data[l.index].uv = (A[l.vertex_index][0], phase)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); ob.parent = parent
    return ob


def wing_points(y):
    S = np.array((0.85, y * 1.0, 1.35)); E = S + (1.35, y * 1.15, 1.75); W = E + (-1.55, y * 0.95, 1.65)
    tips = [W + (0.7, y * 1.5, 3.1), W + (3.5, y * 1.7, 2.6), W + (5.1, y * 1.2, 0.65), W + (4.6, y * 0.35, -1.7)]
    return S, E, W, tips


def wing(R, arm, s, y):
    S, E, W, tips = wing_points(y)
    bow = [(-0.5, 0, 0.35), (-0.1, 0, 0.6), (0.1, 0, 0.55), (0.2, 0, 0.35)]
    fing = [lambda u, t=t, b=np.array(b): W + (t - W) * u + b * math.sin(math.pi * u) * 0.9 for t, b in zip(tips, bow)]
    lo = np.min([S, E, W] + tips, 0) - 0.7; hi = np.max([S, E, W] + tips, 0) + 0.9
    f = Flesh(lo, hi, 0.045)
    f.stroke(smooth([S - (0, y * 0.35, 0.25), S + (E - S) * 0.5 + (0.15, 0, 0.1), E], 12), taper(0.46, 0.24, 12, 0.06), 0.15)
    f.stroke(smooth([E, E + (W - E) * 0.5 + (0.1, 0, 0.12), W], 12), taper(0.27, 0.17, 12, 0.06), 0.12)
    f.blob(E, 0.3, 0.12); f.blob(W, 0.26, 0.12)
    for g in fing:
        f.stroke([g(u) for u in np.linspace(0, 1, 15)], [0.155 - 0.11 * i / 14 + 0.045 * (i in (5, 10)) for i in range(15)], 0.07, flex=(0, 0.35))
    f.carve(lambda X, Y, Z, F: scales(F, X, Y, Z, 0.24, 0.025))
    ob = f.skin(f"arm_{s}", mat("ember_dragon"), R, 5000)
    segs = {f"wing{s}_0": (S, E, 0.5), f"wing{s}_1": (E, W, 0.4)}
    for i, g in enumerate(fing): segs[f"wing{s}_f{i}"] = (g(0.12), g(1), 0.4)
    bind(ob, arm, near(verts(ob), segs, 6))
    hk = horn(f"hook_{s}", W, (-0.8, y * 0.2, 0.9), 0.85, 0.14, (0.4, 0, -0.9), R, 8, 9, 0.8, 0)
    hang(hk, arm, f"wing{s}_1", W)
    # ---- membranes: three between the fingers, one from the last finger home to the hip, one before the elbow
    nq, ns = 11, 12
    hip = np.array((3.6, y * 0.75, 0.75))
    body_edge = lambda u: S + (0.35, 0, -0.1) + (hip - S - (0.35, 0, -0.1)) * u
    def panel(k, A, B, wa, wb, dip, root_w):
        g, W_ = [], []
        for a in range(nq):
            q = a / (nq - 1); row = []
            for b in range(ns):
                u = b / (ns - 1)
                reach = 1 - dip * math.sin(math.pi * q) ** 0.8 * u
                p = A(u * reach) * (1 - q) + B(u * reach) * q
                p = p + np.array((0.0, y * 0.55, -0.1)) * math.sin(math.pi * q) * math.sin(math.pi * min(1, u * 0.9 + 0.05)) * 0.8
                row.append(p); W_.append((q, u))
            g.append(row)
        ob = sheet(f"web_{s}{k}", g, "wing_dragon", R,
                   lambda q, u: u, lambda q, u: 0.5 * u ** 2 * math.sin(math.pi * q), lambda q, u: abs(math.sin(q * math.pi * 3)) ** 6 * (1 - u) * 0.6)
        q = np.array([x[0] for x in W_]); u = np.array([x[1] for x in W_])
        w = {}
        for bn, amt in wa(q, u) + wb(q, u): w[bn] = w.get(bn, 0) + amt
        bind(ob, arm, w)
    F_ = lambda i, side: (lambda q, u: [(f"wing{s}_f{i}", (q if side else 1 - q) * np.clip(u * 6 + 0.15, 0, 1)), (f"wing{s}_1", (q if side else 1 - q) * np.clip(0.9 - u * 6, 0, 1) + 1e-4)])
    for i in range(3): panel(i, fing[i], fing[i + 1], F_(i, 0), F_(i + 1, 1), 0.2 + 0.03 * i, None)
    # inner panel: from the last finger to the flank; its root edge runs wrist -> elbow -> shoulder
    def inner():
        g, info = [], []
        for a in range(nq + 6):
            q = a / (nq + 5); row = []
            for b in range(ns):
                u = b / (ns - 1)
                # root edge point (along the arm bones) and trailing edge point
                r0 = W + (E - W) * min(1, q * 2) if q < 0.5 else E + (S + (0.3, 0, -0.1) - E) * (q * 2 - 1)
                e0 = tips[3] * (1 - q) + hip * q
                e0 = e0 + (r0 - e0) * 0.24 * math.sin(math.pi * q) ** 0.8
                mid = fing[3](u) if a == 0 else None
                p = r0 + (e0 - r0) * u if mid is None else mid
                if a and q < 0.35: p = p + np.array(bow[3]) * math.sin(math.pi * u) * 0.9 * (1 - q / 0.35)
                p = p + np.array((0.0, y * 0.5, 0)) * math.sin(math.pi * q) * math.sin(math.pi * u) * 0.7
                row.append(p); info.append((q, u))
            g.append(row)
        ob = sheet(f"web_{s}3", g, "wing_dragon", R, lambda q, u: u, lambda q, u: 0.45 * u ** 2 * math.sin(math.pi * q), lambda q, u: abs(math.sin(q * math.pi * 4)) ** 6 * (1 - u) * 0.6)
        q = np.array([x[0] for x in info]); u = np.array([x[1] for x in info])
        c = np.clip
        root1 = c(1 - np.abs(q - 0.25) * 2.0, 0, 1) * (1 - u); root0 = c((q - 0.4) * 2.2, 0, 1) * (1 - u)
        bind(ob, arm, {f"wing{s}_f3": (1 - q) ** 1.5 * u + 1e-4, f"wing{s}_1": root1 + (q < 0.1) * (1 - u) + 0.15 * (1 - q) * u,
                       f"wing{s}_0": root0 + 0.35 * q * (1 - q) * u, "spine": q ** 2 * (0.2 + 0.8 * u) * (q > 0.3)})
    inner()


def doors(R, arm):
    """Two armoured shutters over the furnace, their edges toothed so they lock together."""
    for name, sg in (("door_u", 1), ("door_d", -1)):
        f = Flesh(CORE - 2.0, CORE + 2.0, 0.035)
        f.blob(CORE + (-0.12, 0, 0), (1.42, 1.26, 1.3), 0.05)
        for i in range(4):                                             # armour ridges
            a = 0.25 + 0.32 * i
            f.stroke([CORE + np.array((-0.12 - 1.46 * math.cos(a) * math.cos(b), 1.3 * math.cos(a) * math.sin(b), sg * 1.34 * math.sin(a))) for b in np.linspace(-1.25, 1.25, 17)], [0.1] * 17, 0.09, tint=(0.25, 0.25))
        f.cut(CORE + (-0.1, 0, 0), (1.2, 1.06, 1.1), 0.05, glow=0.9)
        def half(X, Y, Z, F):
            z = (Z - CORE[2]) * sg - 0.13 * np.abs(((np.arctan2(Y, -(X - CORE[0])) * 2.6 + (0 if sg > 0 else 0)) % 1) * 2 - 1) * sg + 0.05
            keep = np.minimum(z, (CORE[0] - 0.02) - X)                    # only the front, only our half
            return np.maximum(F.d, -keep) - F.d
        f.carve(half)
        ob = f.skin(name, mat("ember_dragon"), R, 3200)
        hang(ob, arm, "spine", CORE + np.array((0.0, 0, sg * 1.18)))


def dragon():
    R = root("dragon")
    jn = {"spine": ((1.2, 0, 0.3), None), "hips": ((3.0, 0, 0.25), "spine")}
    up = "spine"
    for i in range(5): jn[f"neck_{i}"] = (NECK[i], up); up = f"neck_{i}"
    jn["head"] = (tuple(H), up)
    up = "hips"
    for i in range(8): jn[f"tail_{i}"] = (TAIL[i], up); up = f"tail_{i}"
    for s, y in (("L", -1), ("R", 1)):
        S, E, W, tips = wing_points(y)
        jn[f"wing{s}_0"] = (tuple(S), "spine"); jn[f"wing{s}_1"] = (tuple(E), f"wing{s}_0")
        for i in range(4): jn[f"wing{s}_f{i}"] = (tuple(W), f"wing{s}_1")
        jn[f"arm{s}_0"] = ((0.75, y * 1.0, -0.75), "spine"); jn[f"arm{s}_1"] = ((1.45, y * 1.7, -1.75), f"arm{s}_0")
        jn[f"leg{s}_0"] = ((3.95, y * 0.75, -0.1), "hips"); jn[f"leg{s}_1"] = ((3.35, y * 1.35, -1.35), f"leg{s}_0")
    arm = armature("rig", jn, R)
    f = body(R, arm)
    spines(f, R, arm); claws(R, arm); head(R, arm); doors(R, arm)
    wing(R, arm, "L", -1); wing(R, arm, "R", 1)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.84, location=(0, 0, 0))
    c = bpy.context.object; c.name = "heart"; c.data.shade_smooth(); c.data.materials.clear(); c.data.materials.append(mat("core"))
    c.location = CORE + (-0.05, 0, 0); hang(c, arm, "spine")
    def sock(n, p, bone): hang(empty(f"socket_{n}", p, R), arm, bone)
    sock("core", CORE + (-0.6, 0, 0), "spine")
    sock("mouth", H + (-2.3, 0, -0.42), "head")
    sock("throat", H + (-0.6, 0, -0.4), "head")
    sock("eye", H + (-0.7, -0.6, 0.27), "head")
    sock("tail", TAIL[-1], "tail_7")
    sock("tail_mid", TAIL[4], "tail_4")
    sock("neck", NECK[3], "neck_3")
    for i, (p, b) in enumerate((((0.2, -0.9, 1.5), "spine"), ((2.6, -0.8, 1.0), "hips"), ((-1.8, -0.4, 2.4), "neck_1"), ((4.0, -0.9, 0.4), "hips"))): sock(f"vent_{i}", p, b)
    return R


if __name__ == "__main__":
    reset()
    dragon()
    export("public/models/boss_dragon.glb", export_vertex_color="ACTIVE", export_all_vertex_colors=False)
