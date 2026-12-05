"""Miniboss "Nautilarch". Run: blender -b -P tools/blender/boss.py [-- --preview]

From art/concepts/boss.png: an obsidian bio-mechanical leviathan facing -X,
crescent tail curling up behind it, spiked crest, glowing magenta core in the
chest, rows of amber vents. Every part the game animates is its own named node
with its pivot at the hinge:

  jaw_upper / jaw_lower   open to expose the core (weak point)
  core                    pulses; the hit target
  core_ring               spiked halo, spins around the view axis
  tail                    sways from its root
  claw_L / claw_R         hanging claws, swing
  plate_0..5              armour plates that blow off as health drops
  socket_*                empties: bullet origins and effect anchors
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from kit import *

reset()
R = root("boss")

# ---- main hull: snout (-X) to haunch (+X) ------------------------------------
HULL = [(-4.0, 0.05, 0.10, -0.25), (-3.6, 0.55, 0.85, -0.75), (-2.8, 1.05, 1.45, -1.30),
        (-1.8, 1.30, 1.75, -1.55), (-0.6, 1.40, 1.85, -1.50), (0.6, 1.30, 1.80, -1.25),
        (1.8, 1.10, 1.60, -0.95), (2.8, 0.85, 1.35, -0.55), (3.4, 0.55, 1.15, -0.20)]
hull = loft("hull", [section(x, w, t, b, 0.42) for x, w, t, b in HULL], ["chitin", "hull_mid"], R, smooth_angle=38)
for p in hull.data.polygons:
    if p.normal.z < -0.6:
        p.material_index = 1
bevel(hull, 0.03, 2, 30)

# the chest cavity is a dark recess the core sits in
cav = ellipsoid_r = None
cav = lathe("cavity", [(-1.0, 0.0), (-1.1, 0.7), (-1.5, 1.05), (-2.1, 1.08), (-2.55, 0.75), (-2.65, 0.0)],
            "hull_dark", 24, parent=R)
cav.location = (0, -0.75, -0.35)
cav.rotation_euler = (0, 0, 0)

# ---- core + spiked halo ------------------------------------------------------
core = lathe("core", [(-0.85 + 0.85 * math.cos(math.pi * i / 12), 0.85 * math.sin(math.pi * i / 12))
                      for i in range(13)], "core", 24, axis="X", parent=R)
set_origin(core, (0, 0, 0))
core.location = (-1.8, -1.35, -0.35)
core.data.transform(__import__("mathutils").Matrix.Translation((0.85, 0, 0)))

ring_pts = []
ring = None
import bmesh
bm = bmesh.new()
N = 14
for k in range(N):
    a0 = 2 * math.pi * k / N
    a1 = 2 * math.pi * (k + 0.5) / N
    a2 = 2 * math.pi * (k + 1) / N
    for (r_in, r_out, a, b) in [(1.05, 1.25, a0, a2)]:
        pass
# torus band
segs = 56
rv = []
for s in range(segs):
    a = 2 * math.pi * s / segs
    ring_layer = []
    for (r, d) in [(1.05, -0.08), (1.22, -0.08), (1.22, 0.08), (1.05, 0.08)]:
        ring_layer.append(bm.verts.new((math.cos(a) * r, d, math.sin(a) * r)))
    rv.append(ring_layer)
for s in range(segs):
    A, B = rv[s], rv[(s + 1) % segs]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new([A[i], A[j], B[j], B[i]])
# spikes: tetrahedral teeth pointing outward
for k in range(N):
    a = 2 * math.pi * k / N
    w = 0.13
    base = [bm.verts.new((math.cos(a + d) * 1.2, y, math.sin(a + d) * 1.2)) for d, y in
            [(-w, -0.06), (w, -0.06), (w, 0.06), (-w, 0.06)]]
    L = 1.75 if k % 2 == 0 else 1.5
    tip = bm.verts.new((math.cos(a + 0.12) * L, 0, math.sin(a + 0.12) * L))
    bm.faces.new(base[::-1])
    for i in range(4):
        bm.faces.new([base[i], base[(i + 1) % 4], tip])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
ring = obj_from_bm("core_ring", bm, ["chitin_edge"], R, 30)
ring.location = (-1.8, -1.45, -0.35)

# ---- jaws: armoured shells that close over the core ---------------------------
def shell(name, pts_xz, depth, hinge):
    ob = plate(name, pts_xz, depth, "chitin", R, "XZ", -1.05, 0.18)
    bevel(ob, 0.02, 2)
    set_origin(ob, hinge)
    return ob

jaw_u = shell("jaw_upper", [(-0.6, 0.9), (-1.4, 1.35), (-2.8, 1.2), (-4.3, 0.45), (-4.6, 0.1), (-3.6, 0.25),
                            (-2.7, 0.55), (-1.8, 0.62), (-0.9, 0.4)], 0.75, (-0.7, -1.05, 0.7))
jaw_l = shell("jaw_lower", [(-0.8, -1.25), (-1.8, -1.0), (-2.8, -1.1), (-3.7, -1.5), (-4.4, -2.05), (-3.4, -2.0),
                            (-2.2, -1.9), (-1.2, -1.75), (-0.5, -1.45)], 0.75, (-0.7, -1.05, -1.3))
for jaw, lit in ((jaw_u, -1), (jaw_l, 1)):
    # inner teeth row (emissive vent material = hot glow inside the mouth)
    pass

# fangs along the jaw edges
for i in range(5):
    x = -1.4 - i * 0.45
    zu = 0.62 - max(0, -x - 1.8) * 0.3
    f = plate(f"fang_u{i}", [(x, zu + 0.05), (x - 0.24, zu + 0.05), (x - 0.14, zu - 0.42 + i * 0.04)], 0.18,
              "chitin_edge", R, "XZ", -1.05)
    f.parent = jaw_u
    f.location = (0.7, 1.05, -0.7)
    zl = -1.0 - max(0, -x - 1.8) * 0.4
    g = plate(f"fang_l{i}", [(x, zl - 0.05), (x - 0.24, zl - 0.05), (x - 0.12, zl + 0.38 - i * 0.04)], 0.18,
              "chitin_edge", R, "XZ", -1.05)
    g.parent = jaw_l
    g.location = (0.7, 1.05, 1.3)

# ---- crest: sweeping blades along the spine -----------------------------------
for i in range(6):
    x = -2.4 + i * 0.85
    h = [1.0, 1.6, 2.1, 1.8, 1.3, 0.9][i]
    base = 1.55 + 0.25 * math.sin((x + 3) / 6 * math.pi)
    pts = [(x - 0.35, 0.0), (x + 0.5, 0.0), (x + 0.42, h * 0.3), (x + 0.12, h * 0.68), (x - 0.35, h * 0.95),
           (x - 0.7, h), (x - 0.35, h * 0.72), (x - 0.15, h * 0.4)]
    b = plate(f"crest_{i}", pts, 0.10, "chitin", R, "XZ", 0, 0.25)
    b.location = (0, 0, base)
    bevel(b, 0.012, 1)

# ---- tail: crescent rising up and curling back --------------------------------
TP = [(2.6, 0.4), (3.6, 0.6), (4.5, 1.2), (5.2, 2.1), (5.6, 3.2), (5.5, 4.2), (5.0, 4.9), (4.3, 5.2)]
TR = [1.05, 1.0, 0.92, 0.8, 0.66, 0.5, 0.32, 0.05]
tail = tube("tail", TP, TR, "chitin", R, n=14, depth=0.55, flat=1.0)
set_origin(tail, (2.6, 0, 0.4))
bevel(tail, 0.02, 1)
# tail spines along the outer (convex) edge, raked back
for i in range(1, 7):
    (x0, z0), (x1, z1) = TP[i - 1], TP[i]
    ang = math.atan2(z1 - z0, x1 - x0)
    nx, nz = math.sin(ang), -math.cos(ang)      # outward normal of the curve's convex side
    r = TR[i] * 0.95
    bx, bz = (x0 + x1) / 2 + nx * r * 0.7, (z0 + z1) / 2 + nz * r * 0.7
    L = 0.6 + TR[i] * 0.9
    ux, uz = math.cos(ang), math.sin(ang)
    pts = [(bx - ux * 0.35, bz - uz * 0.35), (bx + ux * 0.35, bz + uz * 0.35),
           (bx - ux * 0.1 + nx * L * 0.45, bz - uz * 0.1 + nz * L * 0.45),
           (bx - ux * 0.55 + nx * L, bz - uz * 0.55 + nz * L)]
    sp = plate(f"tailspine_{i}", pts, 0.14, "chitin_edge" if i % 2 else "chitin", R, "XZ", 0, 0.2)
    sp.parent = tail
    sp.location = (-2.6, 0, -0.4)
# glowing seam running along the tail's flank
seam = tube("tail_seam", TP[:-1], [0.08] * (len(TP) - 1), "vent", R, n=6, depth=1.0)
for v in seam.data.vertices:
    v.co.y -= 0.0
seam.parent = tail
seam.location = (-2.6, -0.58, -0.4)
for v in seam.data.vertices:
    pass

# ---- hanging claws ------------------------------------------------------------
for side, y in (("L", 0.65), ("R", -0.65)):
    path = [(0.2, -1.2), (0.6, -1.9), (0.5, -2.6), (0.0, -3.1), (-0.6, -3.25)]
    c = tube(f"claw_{side}", path, [0.38, 0.3, 0.24, 0.16, 0.02], "chitin", R, n=10, depth=0.9)
    for v in c.data.vertices:
        v.co.y += y
    set_origin(c, (0.2, y, -1.2))
    for k, (px, pz) in enumerate(path[1:4]):
        sp = plate(f"clawspike_{side}{k}", [(px - 0.1, pz), (px + 0.12, pz), (px + 0.45, pz - 0.05 - k * 0.05)],
                   0.08, "chitin_edge", R, "XZ", y)
        sp.parent = c
        sp.location = (-0.2, -y, 1.2)

# ---- vents: rows of amber slits along the flank ---------------------------------
for row, (z, xs) in enumerate([(0.75, [-0.4 + i * 0.36 for i in range(9)]), (0.15, [-0.2 + i * 0.4 for i in range(7)])]):
    for i, x in enumerate(xs):
        top = None
        # flank surface depth at this x (interpolated from HULL)
        for a, b in zip(HULL, HULL[1:]):
            if a[0] <= x <= b[0]:
                t = (x - a[0]) / (b[0] - a[0])
                w = a[1] + (b[1] - a[1]) * t
        v = plate(f"vent_{row}_{i}", [(x - 0.04, z - 0.12), (x + 0.04, z - 0.12), (x + 0.07, z + 0.12), (x - 0.01, z + 0.12)],
                  0.06, "vent", R, "XZ", -(w + 0.01))
        # hood over each vent
        hd = plate(f"venthood_{row}_{i}", [(x - 0.06, z + 0.12), (x + 0.11, z + 0.14), (x + 0.13, z + 0.19), (x - 0.06, z + 0.17)],
                   0.12, "chitin_edge", R, "XZ", -(w + 0.03))

# ---- armour plates the player can blow off --------------------------------------
PLATES = [((-0.2, 1.25), 0.9), ((0.9, 1.15), 0.85), ((1.9, 0.95), 0.75),
          ((0.2, -0.65), 0.8), ((1.3, -0.55), 0.75), ((2.3, -0.2), 0.6)]
for i, ((cx, cz), s) in enumerate(PLATES):
    for a, b in zip(HULL, HULL[1:]):
        if a[0] <= cx <= b[0]:
            t = (cx - a[0]) / (b[0] - a[0])
            w = a[1] + (b[1] - a[1]) * t
    pts = [(cx - s * 0.6, cz - s * 0.35), (cx + s * 0.55, cz - s * 0.42), (cx + s * 0.7, cz + s * 0.25),
           (cx + s * 0.1, cz + s * 0.45), (cx - s * 0.55, cz + s * 0.32)]
    p = plate(f"plate_{i}", pts, 0.22, ["chitin_edge"], R, "XZ", -(w + 0.08), 0.22)
    bevel(p, 0.015, 1)
    set_origin(p, (cx, -(w + 0.05), cz))

# ---- eyes: a cluster of small glowing points on the brow --------------------------
for i, (x, z) in enumerate([(-3.0, 0.55), (-2.7, 0.75), (-2.4, 0.62), (-2.75, 0.42)]):
    e = lathe(f"eye_{i}", [(-0.09 + 0.09 * math.cos(math.pi * k / 6), 0.09 * math.sin(math.pi * k / 6) * (1.3 if i == 0 else 1))
                           for k in range(7)], "core", 10, axis="X", parent=R)
    e.location = (x + 0.09, -0.78 - 0.1 * (x + 3), z)

# ---- sockets --------------------------------------------------------------------
empty("socket_core", (-1.8, -1.6, -0.35), R)
empty("socket_mouth", (-3.7, -0.6, -0.3), R)
for i, (x, z) in enumerate([(-0.2, 0.75), (1.2, 0.75), (0.6, 0.15), (2.0, 0.15)]):
    empty(f"socket_vent_{i}", (x, -1.6, z), R)
empty("socket_tail", (4.4, -0.3, 5.1), R)

if "--preview" in sys.argv:
    preview("art/previews/boss.png", views=(("side", (0, -10, 0)), ("three_q", (3, -8, 2))))
export("public/models/boss.glb")
