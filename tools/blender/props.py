"""Environment + pickup props. Run: blender -b -P tools/blender/props.py [-- --preview]

asteroids.glb : rock_0..rock_3, displaced and faceted, ~1 unit radius
token.glb     : the sight-word crystal frame (hexagonal gold ring with crystal
                spikes at its corners). The word itself is drawn by the game on
                a plate inside the frame so it always faces the player.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, noise
from kit import *

PALETTE["gold"] = ((1.0, 0.72, 0.25, 1), 1.0, 0.22, None, 0)
PALETTE["crystal"] = ((0.75, 0.9, 1.0, 1), 0.0, 0.05, (0.5, 0.8, 1.0), 1.5)

reset()
for i in range(4):
    random.seed(i * 17 + 3)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    off = Vector((random.random() * 50, random.random() * 50, random.random() * 50))
    stretch = Vector((1 + random.random() * 0.5, 0.8 + random.random() * 0.3, 0.75 + random.random() * 0.3))
    for v in bm.verts:
        p = v.co.copy()
        n = noise.fractal(p * 1.3 + off, 0.6, 2.2, 4) * 0.32
        ridge = abs(noise.noise(p * 3.1 + off)) * 0.12
        crater = 0.0
        v.co = Vector((p.x * stretch.x, p.y * stretch.y, p.z * stretch.z)) * (1 + n - ridge + crater)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(4), verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    ob = obj_from_bm(f"rock_{i}", bm, "rock", None, smooth_angle=38)
    ob.location = (i * 3.0, 0, 0)
if "--preview" in sys.argv:
    preview("art/previews/rocks.png", views=(("side", (0, -10, 0)),))
for o in bpy.data.objects:
    o.location = (0, 0, 0)
export("public/models/asteroids.glb")

# ---- sight-word token frame --------------------------------------------------------
reset()
R = root("token")
bm = bmesh.new()
segs = 6
outer, inner = 1.0, 0.84
layers = []
for s in range(segs):
    a = 2 * math.pi * s / segs
    c, sn = math.cos(a), math.sin(a)
    # (radius, depth) loop -> bevelled ring profile
    layers.append([bm.verts.new((c * r * 1.75, d, sn * r)) for r, d in
                   [(inner, -0.06), (outer, -0.1), (outer + 0.04, 0.0), (outer, 0.1), (inner, 0.06)]])
for s in range(segs):
    A, B = layers[s], layers[(s + 1) % segs]
    for k in range(5):
        j = (k + 1) % 5
        bm.faces.new([A[k], A[j], B[j], B[k]])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
frame = obj_from_bm("frame", bm, "gold", R, 25)
bevel(frame, 0.01, 1)
# crystal points on the two pointed ends + small ones on the corners
for s in range(segs):
    a = 2 * math.pi * s / segs
    c, sn = math.cos(a), math.sin(a)
    base = Vector((c * 1.04 * 1.75, 0, sn * 1.04))
    d = Vector((c * 1.75, 0, sn)).normalized()
    L = 0.42
    bm = bmesh.new()
    side = Vector((-d.z, 0, d.x))
    ring = [bm.verts.new(base + side * 0.09 * math.cos(t) + Vector((0, 0.09 * math.sin(t), 0)))
            for t in [k * math.pi / 3 for k in range(6)]]
    tip = bm.verts.new(base + d * L)
    for k in range(6):
        bm.faces.new([ring[k], ring[(k + 1) % 6], tip])
    bm.faces.new(ring[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm(f"crystal_{s}", bm, "crystal", R, 20)
if "--preview" in sys.argv:
    preview("art/previews/token.png", views=(("side", (0, -10, 0)),))
export("public/models/token.glb")
