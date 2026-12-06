"""Second enemy wave. Run: blender -b -P tools/blender/enemies2.py [-- --preview]

Silhouette-first, from art/silhouettes/wave2/*.png and art/concepts/wave2/*.png.
Same visual language as the drone and swarm: iridescent chitin plates, a
plasma core where the danger is, and one strong idea per silhouette.

LIMPET "Shell Gun" — a wall turret. A low, banded armadillo shell that clings
  to cave rock on hooked legs; a beaked cannon head rises from the front of
  the shell and swivels (node `barrel`, pivot at its base). Built with the wall
  on the floor: Blender +Z = out of the wall = the game's +Y.

LANCER "Narwhal" — the charger. One idea: a horn as long as its body. A spiral
  ivory lance, a gaping jaw under a glowing eye, a banded body, one great swept
  fin up and one down. Faces -X.

SPORE "Urchin Pod" — the mine. A round shell split into lunes by glowing
  seams, a few THICK spines (not a hedgehog), a skirt of fleshy petals, a few
  hanging tendrils.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from kit import *


def ring_obj(name, rings, material, parent, cap=True, smooth=40):
    return loft(name, rings, material, parent, cap=cap, smooth_angle=smooth)


def cone(name, base, tip, r, material, parent, n=10):
    """A tapered spike from base to tip (3D points), slightly curved by nothing: kept simple and thick."""
    from mathutils import Vector
    b, t = Vector(base), Vector(tip)
    d = (t - b).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    rings = []
    for k, (f, rr) in enumerate(((0.0, r), (0.35, r * 0.62), (0.7, r * 0.3), (1.0, 0.0))):
        c = b + (t - b) * f
        rings.append([tuple(c + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * rr) for i in range(n)])
    return loft(name, rings, material, parent, cap=True, smooth_angle=50)


# ============================================================== LIMPET
def limpet():
    reset()
    R = root("limpet")
    # ---- shell: overlapping armour bands front-to-back, a low mound -------------
    BANDS = [(-1.2, -0.62), (-0.78, -0.12), (-0.28, 0.4), (0.25, 0.88), (0.7, 1.25)]
    def prof(x):  # half-depth, height at x: a peaked mound, apex a little behind centre
        k = max(0.0, 1 - ((x - 0.12) / 1.3) ** 2)
        return 1.0 * k ** 0.45 + 0.05, 1.12 * k ** 1.1 + 0.1
    for i, (x0, x1) in enumerate(BANDS):
        rings = []
        for j in range(5):
            f = j / 4
            x = x0 + (x1 - x0) * f
            ry, rz = prof(x)
            fl = 1.0 + 0.1 * f * f
            rings.append(arc_ring(x, ry * fl, rz * fl, 0.1, -16, 196, 18, 0.1 + 0.05 * f))
        b = loft(f"shell_{i}", rings, ["chitin", "chitin_edge"], R)
        for poly in b.data.polygons:
            if poly.center.x > x1 - (x1 - x0) * 0.15:
                poly.material_index = 1
        subsurf(b, 1)
        bevel(b, 0.01, 1)
    # dorsal crest: a serrated ridge along the top of the mound
    crest = curve_plate("crest", [(-0.9, 0.78), (-0.4, 1.02), (0.15, 1.05), (0.65, 0.92), (1.05, 0.62)],
                        [0.06, 0.16, 0.18, 0.14, 0.0], 0.14, "chitin_edge", R, 0, 0.3)
    bevel(crest, 0.01, 1)
    # flared skirt: big overlapping scallop plates around the base (the limpet rim)
    for i in range(11):
        a = 2 * math.pi * i / 11
        f = curve_plate(f"skirt_{i}", [(0.72, 0.42), (1.12, 0.22), (1.42, 0.02)], [0.62, 0.66, 0.0], 0.1,
                        "chitin_edge" if i % 2 else "chitin", R, 0, 0.3)
        f.rotation_euler = (0, 0, a)
        f.scale = (1.0, 1.0, 1.0)
        bevel(f, 0.015, 1)
    # underbody between shell and wall
    belly = ellipsoid("belly", 0.0, 1.05, 0.7, 0.28, "hull_mid", R, zc=0.22)
    subsurf(belly, 1)
    # ---- hooked legs gripping the wall (near and far side) -----------------------
    for side, y in (("n", -1), ("f", 1)):
        for k, x in enumerate((-0.75, 0.05, 0.8)):
            sx = 0.18 * (k - 1)
            leg = tube(f"leg_{side}{k}", [(x, 0.3), (x + sx * 1.5, 0.55), (x + sx * 3 - 0.15, 0.3), (x + sx * 3.6 - 0.3, -0.04)],
                       [0.16, 0.13, 0.09, 0.015], "chitin_edge", R, n=8)
            leg.location.y = y * 1.0
    # ---- the cannon head: pivots at the front of the shell ------------------------
    P = (-0.5, 0.0, 0.86)
    barrel = ellipsoid("barrel", 0.0, 0.42, 0.42, 0.4, "hull_mid", R, n=12, rings=8)
    barrel.location = P
    # neck collar (rises out of the shell)
    neck = lathe("neck", [(-0.1, 0.27), (0.12, 0.3), (0.42, 0.24), (0.6, 0.2)], "hull_dark", 14, axis="Z", parent=barrel)
    # beak: two armour mandibles wrapping the gun, pointing out of the wall (+Z)
    up = curve_plate("beak_front", [(-0.1, 0.2), (-0.32, 0.6), (-0.3, 0.95), (-0.12, 1.2)],
                     [0.42, 0.46, 0.32, 0.0], 0.6, "chitin_edge", barrel, 0, 0.22)
    bevel(up, 0.025, 2)
    dn = curve_plate("beak_back", [(0.1, 0.2), (0.32, 0.55), (0.3, 0.85), (0.14, 1.05)],
                     [0.4, 0.42, 0.28, 0.0], 0.56, "chitin", barrel, 0, 0.22)
    bevel(dn, 0.025, 2)
    gun = lathe("gun", [(0.3, 0.2), (0.9, 0.18), (1.0, 0.23), (1.16, 0.23), (1.18, 0.14), (1.14, 0.0)], "hull_dark", 16,
                axis="Z", parent=barrel)
    glow = lathe("muzzle_core", [(1.13, 0.0), (1.15, 0.13), (1.17, 0.0)], "core", 16, axis="Z", parent=barrel)
    empty("socket_muzzle", (0, 0, 1.25), barrel)
    # sensor eyes on the head
    for i, y in enumerate((-0.2, 0.2)):
        e = ellipsoid(f"eye_{i}", -0.34, 0.08, 0.08, 0.08, "core", barrel, n=10, rings=6, zc=0.3)
        for v in e.data.vertices:
            v.co.y += y * 1.4
    return R


# ============================================================== LANCER
def lancer():
    reset()
    R = root("lancer")
    # ---- the horn: spiral ivory lance ---------------------------------------------
    rings, n = [], 12
    X0, X1 = -1.05, -4.3
    for i in range(23):
        f = i / 22
        x = X0 + (X1 - X0) * f
        rad = 0.3 * (1 - f) ** 0.8 + 0.004
        rr = []
        for k in range(n):
            a = 2 * math.pi * k / n
            groove = 1 + 0.1 * math.cos(3 * a + f * 30)           # three spiral grooves
            rr.append((x, -math.cos(a) * rad * groove, 0.05 + math.sin(a) * rad * groove))
        rings.append(rr)
    loft("horn", rings, "bone", R, cap=True, smooth_angle=60)
    # ---- head: a skull with a heavy brow, an open jaw below ------------------------
    head = ellipsoid("head", -0.45, 0.78, 0.56, 0.52, "chitin", R, zc=0.05, x_sharp=0.25)
    subsurf(head, 1)
    brow = curve_plate("brow", [(0.15, 0.66), (-0.45, 0.62), (-1.1, 0.26)], [0.32, 0.26, 0.0], 0.84, "chitin_edge", R, 0, 0.25)
    bevel(brow, 0.015, 2)
    jaw = curve_plate("jaw", [(-0.1, -0.32), (-0.6, -0.6), (-1.1, -0.64), (-1.45, -0.44)], [0.38, 0.34, 0.22, 0.0], 0.62, "bone", R, 0, 0.2)
    bevel(jaw, 0.02, 2)
    for k, x in enumerate((-0.6, -0.88, -1.15)):
        t = plate(f"tooth_{k}", [(x - 0.08, -0.48), (x + 0.08, -0.48), (x, -0.22)], 0.14, "bone", R, "XZ", 0)
    for i, y in enumerate((-0.27, 0.27)):
        e = ellipsoid(f"eye_{i}", -0.85, 0.13, 0.08, 0.09, "core", R, n=10, rings=6, zc=0.2)
        for v in e.data.vertices:
            v.co.y += y * 1.5
    empty("socket_eye", (-0.85, 0, 0.12), R)
    # ---- banded body ---------------------------------------------------------------
    SEG = [(-0.15, 0.4), (0.3, 0.85), (0.75, 1.3), (1.2, 1.7), (1.6, 2.05)]
    for i, (x0, x1) in enumerate(SEG):
        k = i / (len(SEG) - 1)
        ry, rz = 0.66 - k * 0.32, 0.66 - k * 0.32
        rings = []
        for j in range(4):
            f = j / 3
            s = 1 + 0.08 * f
            rings.append(arc_ring(x0 + (x1 - x0) * f, ry * s, rz * s, 0.1, -30, 210, 18, 0.02))
        b = loft(f"band_{i}", rings, ["chitin", "chitin_edge"], R)
        for poly in b.data.polygons:
            if poly.center.x > x1 - (x1 - x0) * 0.2:
                poly.material_index = 1
        subsurf(b, 1)
    core = ellipsoid("gut", 0.85, 1.25, 0.46, 0.46, "hull_mid", R, zc=-0.04)
    subsurf(core, 1)
    # ---- dorsal blades rising to the big swept fin ------------------------------------
    for i, x in enumerate((0.0, 0.45, 0.9)):
        L = 0.5 + i * 0.14
        b = curve_plate(f"spine_{i}", [(x, 0.55), (x + 0.25, 0.55 + L * 0.7), (x + 0.5, 0.55 + L)], [0.38, 0.17, 0.0], 0.1,
                        "chitin_edge", R, 0, 0.2)
    fin_up = curve_plate("fin_top", [(1.0, 0.45), (1.6, 1.0), (2.3, 1.55), (2.95, 1.85)], [0.82, 0.62, 0.3, 0.0], 0.1, "bone", R, 0, 0.18)
    fin_dn = curve_plate("fin_bottom", [(0.45, -0.45), (1.1, -1.05), (1.8, -1.6), (2.45, -1.9)], [0.78, 0.58, 0.28, 0.0], 0.1, "bone", R, 0, 0.18)
    for f in (fin_up, fin_dn):
        bevel(f, 0.012, 1)
    tail = curve_plate("tail", [(1.9, 0.05), (2.5, 0.14), (3.1, 0.26)], [0.36, 0.18, 0.0], 0.16, "chitin_edge", R, 0, 0.2)
    vent = lathe("vent", [(2.02, 0.0), (2.04, 0.16), (2.15, 0.15), (2.17, 0.0)], "core", 12, parent=R)
    empty("socket_engine", (2.15, 0, 0.0), R)
    return R


# ============================================================== SPORE
def spore():
    reset()
    R = root("spore")
    # glowing inner core that shows through the seams
    ellipsoid("core_ball", 0.0, 0.8, 0.8, 0.8, "core", R, n=16, rings=10)
    # ---- shell: 7 lunes (orange slices) with gaps ---------------------------------
    N = 7
    for i in range(N):
        a0 = 2 * math.pi * i / N + 0.08
        a1 = 2 * math.pi * (i + 1) / N - 0.08
        rings = []
        for j in range(9):
            lat = -math.pi / 2 * 0.86 + math.pi * 0.86 * j / 8
            ring = []
            for k in range(6):
                lon = a0 + (a1 - a0) * k / 5
                r = 0.92 * (1 + 0.04 * math.sin(j * 1.3))
                ring.append((math.cos(lat) * math.cos(lon) * r, math.cos(lat) * math.sin(lon) * r, math.sin(lat) * r))
            rings.append(ring)
        # thicken: second skin inward, sewn into a closed slab
        bm = bmesh.new()
        outer = [[bm.verts.new(p) for p in ring] for ring in rings]
        inner = [[bm.verts.new(tuple(c * 0.86 for c in p)) for p in ring] for ring in rings]
        H, W = len(rings), 6
        for j in range(H - 1):
            for k in range(W - 1):
                bm.faces.new([outer[j][k], outer[j][k + 1], outer[j + 1][k + 1], outer[j + 1][k]])
                bm.faces.new([inner[j][k], inner[j + 1][k], inner[j + 1][k + 1], inner[j][k + 1]])
        for j in range(H - 1):
            for k in (0, W - 1):
                bm.faces.new([outer[j][k], outer[j + 1][k], inner[j + 1][k], inner[j][k]])
        for j in (0, H - 1):
            for k in range(W - 1):
                bm.faces.new([outer[j][k], inner[j][k], inner[j][k + 1], outer[j][k + 1]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ob = obj_from_bm(f"lune_{i}", bm, "chitin" if i % 2 else "chitin_edge", R, 40)
        subsurf(ob, 1)
    # ---- a few THICK spines, spread over the upper and side faces -----------------
    dirs = [(0.15, 0.1, 1), (-0.6, -0.3, 0.75), (0.7, -0.35, 0.6), (-0.2, 0.75, 0.6), (0.55, 0.65, 0.3),
            (-0.85, 0.3, 0.1), (0.9, 0.05, -0.15), (-0.45, -0.85, 0.15), (0.2, -0.95, 0.35)]
    for i, d in enumerate(dirs):
        L = math.sqrt(sum(c * c for c in d))
        u = tuple(c / L for c in d)
        ln = 1.55 + 0.25 * ((i * 37) % 5) / 4
        cone(f"spine_{i}", tuple(c * 0.75 for c in u), tuple(c * ln for c in u), 0.17, "chitin_edge", R)
    # ---- petal skirt around the lower half ------------------------------------------
    for i in range(7):
        a = 2 * math.pi * i / 7 + 0.2
        p = curve_plate(f"petal_{i}", [(0.55, -0.28), (1.0, -0.42), (1.38, -0.7), (1.55, -0.95)], [0.5, 0.66, 0.5, 0.0], 0.08, "flesh", R, 0, 0.25)
        p.rotation_euler = (0, 0, a)
        bevel(p, 0.02, 2)
    # ---- tendrils -------------------------------------------------------------------
    for i in range(5):
        a = 2 * math.pi * i / 5 + 0.5
        t = tube(f"tendril_{i}", [(0.3, -0.75), (0.38, -1.1), (0.3, -1.45), (0.42, -1.85)], [0.08, 0.065, 0.045, 0.01], "flesh", R, n=6)
        t.rotation_euler = (0, 0, a)
    empty("socket_eye", (-0.9, 0, 0), R)
    return R


for build, name in ((limpet, "enemy_limpet"), (lancer, "enemy_lancer"), (spore, "enemy_spore")):
    build()
    if "--preview" in sys.argv:
        preview(f"art/previews/{name.replace('enemy_', '')}.png")
    export(f"public/models/{name}.glb")
