"""Two Giger-style guardians. Run: blender -b -P tools/blender/bosses2.py [-- --preview]

Concepts: art/concepts/bosses/*.png, silhouettes: art/silhouettes/bosses/*.png.
Scary by SHAPE (bone, ribs, hoses, eyeless skulls, glossy black), never by
gore: no blood, no flesh wounds. The ribbing comes from the `biomech`/`bonegrey`
shaders (src/render/Materials.ts), not from glued-on detail. Both face -X.

THE HOLLOW CHOIR — a cathedral of organ pipes on a hunched back; a ribcage
  whose two halves (`ribs_upper`, `ribs_lower`, pivots at the spine) open like
  doors over a green core; an eyeless skull on a long neck (`skull`, jaw
  `skull_jaw`) breathes the beam. Pipes rain shots (socket_pipe_0..4).

THE BROOD MOTHER — a ribbed egg sac whose front shell (`shell_upper`,
  `shell_lower`) parts over the core; three hooded bone "lantern" heads on
  long necks (`neck_0..2`, pivot at the sac) that lunge and spit; a vertebrae
  tail (`tail_0..9`, a chain) curled over the back ending in a blade it slams
  down across the screen (socket_blade).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
from kit import *


def ring_hoop(name, x, ry, rz, th, zc, mat, parent, a0=0, a1=360, n=24):
    """A thick hoop around the X axis (a rib round a sac / a collar round a hose)."""
    rings = []
    for j in range(3):
        dx = (j - 1) * th
        k = 1 - abs(j - 1) * 0.12
        rings.append(arc_ring(x + dx, ry * k, rz * k, th * 1.2, a0, a1, n, zc))
    ob = loft(name, rings, mat, parent)
    return ob


# ======================================================================= CHOIR
def choir():
    reset()
    R = root("choir")
    # ---- torso: hunched, chest forward, sloping back ---------------------------
    BODY = [(-2.0, 1.1, 2.4, -1.2), (-1.3, 1.5, 3.0, -2.6), (-0.2, 1.7, 3.2, -3.0), (1.0, 1.65, 2.9, -2.9),
            (2.1, 1.4, 2.4, -2.5), (3.0, 1.0, 1.7, -2.0), (3.7, 0.55, 0.9, -1.4), (4.1, 0.1, 0.2, -0.9)]
    body = loft("torso", [section(x, w, t, b, 0.4) for x, w, t, b in BODY], "biomech", R)
    subsurf(body, 1)
    # ---- the organ: a stepped crescendo of pipes on a manifold ---------------
    man = loft("manifold", [section(x, w, t, b, 0.45) for x, w, t, b in
                            [(-1.3, 0.7, 3.4, 2.4), (0.4, 1.0, 3.8, 2.6), (2.0, 0.9, 3.4, 2.3), (3.2, 0.5, 2.6, 1.8)]], "biomech", R)
    subsurf(man, 1)
    N = 15
    tops = []
    for i in range(N):
        x = -1.15 + i * 0.3
        f = i / (N - 1)
        top = 5.2 + 5.4 * math.sin(min(1.0, f * 1.35) * math.pi) ** 0.7     # a crescendo toward the front-middle
        r = 0.22 + 0.1 * math.sin(f * math.pi)
        y = -0.32 if i % 2 else 0.32
        p = lathe(f"pipe_{i}", [(2.6, r * 1.2), (3.0, r), (top - 0.5, r), (top - 0.3, r * 1.35), (top, r * 1.25), (top, r * 0.8), (top - 0.6, r * 0.75)],
                  "bonegrey", 14, axis="Z", parent=R)
        p.location = (x, y, 0)
        # the pipe's mouth: a glowing slit facing the camera
        m = plate(f"pipe_mouth_{i}", [(-r * 0.5, top - 1.1), (r * 0.5, top - 1.1), (r * 0.35, top - 0.75), (-r * 0.35, top - 0.75)],
                  0.05, "core", R, "XZ", y - r - 0.01)
        m.location.x = x
        tops.append((x, y, top))
    best = sorted(range(N), key=lambda i: -tops[i][2])[:5]
    for k, i in enumerate(sorted(best)):
        x, y, top = tops[i]
        empty(f"socket_pipe_{k}", (x, -0.6, top + 0.1), R)
    # vertebrae down the back behind the organ
    for i, x in enumerate((2.6, 3.0, 3.35, 3.65)):
        v = curve_plate(f"crest_{i}", [(x, 1.7 - i * 0.35), (x + 0.25, 2.3 - i * 0.4), (x + 0.6, 2.6 - i * 0.45)], [0.36, 0.2, 0.0], 0.16, "bonegrey", R, 0, 0.25)
    # ---- ribcage over the core ------------------------------------------------
    core = ellipsoid("core", -2.1, 0.95, 0.5, 1.25, "core", R, zc=-0.3)
    set_origin(core, (-2.1, 0, -0.3))
    for half, sgn, hz in (("upper", 1, 1.7), ("lower", -1, -2.3)):
        H = (-0.8, 0, hz)
        grp = ellipsoid(f"ribs_{half}", -0.8, 0.2, 0.55, 0.2, "biomech", R, zc=hz)        # the hinge knuckle
        set_origin(grp, H)
        for k in range(5):
            off = k * 0.38
            if sgn > 0:
                spine = [(-0.8, 1.7 - off * 0.4), (-2.2, 1.45 - off), (-3.3, 0.6 - off), (-3.6, -0.3 - off * 0.55)]
            else:
                spine = [(-0.8, -2.3 + off * 0.4), (-2.2, -2.05 + off), (-3.3, -1.2 + off), (-3.6, -0.35 + off * 0.55)]
            rib = curve_plate(f"rib_{half}_{k}", spine, [0.3, 0.27, 0.22, 0.0], 0.26, "bonegrey", grp, -0.72 - k * 0.07, 0.25)
            rib.location = (0.8, 0, -hz)            # parent space: geometry was authored in boss space
            bevel(rib, 0.02, 2)
    # ---- neck + eyeless skull -----------------------------------------------------
    tube("neck", [(-0.9, 2.6), (-1.5, 3.3), (-2.2, 3.7), (-2.7, 3.8)], [0.75, 0.62, 0.52, 0.45], "biomech", R, n=12)
    for i, x in enumerate((-1.35, -1.8, -2.25)):
        ring_hoop(f"neck_ring_{i}", x, 0.66 - i * 0.07, 0.66 - i * 0.07, 0.07, 3.2 + i * 0.22, "bonegrey", R)
    skull = ellipsoid("skull", -3.75, 1.55, 0.66, 0.78, "bonegrey", R, zc=3.9, x_sharp=0.5)
    subsurf(skull, 1)
    SX, SZ = -2.7, 3.8
    set_origin(skull, (SX, 0, SZ))
    brow = curve_plate("skull_brow", [(-2.4, 4.7), (-3.5, 4.75), (-4.8, 4.25), (-5.3, 3.85)], [0.3, 0.38, 0.22, 0.0], 1.0, "biomech", skull, 0, 0.3)
    brow.location = (-SX, 0, -SZ)
    for side, y in (("L", -0.42), ("R", 0.42)):           # empty sockets where eyes would be: dark, no glow
        e = ellipsoid(f"socket_hole_{side}", -4.3, 0.3, 0.1, 0.17, "glass", skull, n=10, rings=6, zc=4.05)
        e.location = (-SX, y, -SZ)
    jaw = curve_plate("skull_jaw", [(-2.8, 3.35), (-3.7, 3.15), (-4.6, 3.18), (-5.1, 3.4)], [0.46, 0.42, 0.28, 0.0], 0.8, "bonegrey", skull, 0, 0.25)
    jaw.location = (-SX, 0, -SZ)
    set_origin(jaw, (-2.8, 0, 3.35))        # hinge, in the jaw's own (boss-space) mesh coords
    for k, x in enumerate((-3.6, -4.0, -4.4, -4.75)):
        t = plate(f"fang_{k}", [(x - 0.08, 3.6), (x + 0.08, 3.6), (x, 3.25)], 0.1, "bonegrey", skull, "XZ", 0)
        t.location = (-SX, 0, -SZ)
    empty("socket_mouth", (-5.1 - SX, -0.7, 3.5 - SZ), skull)
    # hoses from skull to the back: the Giger signature, two only
    for i, y in enumerate((-0.55, 0.55)):
        h = tube(f"hose_{i}", [(-2.6, 4.1), (-1.7, 4.6), (-0.8, 4.3), (-0.2, 3.6)], [0.15, 0.16, 0.16, 0.17], "biomech", R, n=10)
        h.location.y = y
    # ---- long conduit arms hanging under the chest --------------------------------
    for i, (y, s) in enumerate(((-1.0, 1.0), (1.0, 0.85))):
        a = tube(f"arm_{i}", [(-0.6, -2.0), (-1.6, -3.3), (-2.7, -4.1), (-3.6, -4.3)], [0.48, 0.4, 0.3, 0.2], "biomech", R, n=12)
        a.location.y = y
        c = curve_plate(f"claw_{i}", [(-3.5, -4.25), (-4.2, -4.1), (-4.6, -3.5)], [0.38, 0.24, 0.0], 0.24, "bonegrey", R, y, 0.25)
    # ---- flank plates (shed one per 1/8 of health) and vents ---------------------
    for i, (x, z) in enumerate(((-0.2, 1.6), (1.0, 1.7), (2.1, 1.3), (0.0, -1.4), (1.2, -1.5), (2.3, -1.2))):
        pl = curve_plate(f"plate_{i}", [(x - 0.3, z + 0.45), (x + 0.4, z + 0.3), (x + 0.95, z - 0.15), (x + 1.25, z - 0.6)],
                         [0.55, 0.85, 0.6, 0.0], 0.16, "biomech", R, -1.72, 0.3)
        set_origin(pl, (x + 0.4, -1.72, z))
        bevel(pl, 0.025, 2)
    for i, (x, z) in enumerate(((0.2, 0.1), (1.0, 0.15), (1.8, 0.05), (2.5, -0.1))):
        empty(f"socket_vent_{i}", (x, -1.8, z), R)
    empty("socket_core", (-2.1, -1.1, -0.3), R)
    empty("socket_tail", (2.4, -0.5, 2.6), R)
    return R


# ======================================================================= BROOD
def brood():
    reset()
    R = root("brood")
    CX, CZ = 0.6, -0.3
    core = ellipsoid("core", CX - 1.5, 0.95, 0.75, 1.2, "core", R, zc=CZ)
    # ---- the sac: rib hoops round a dark inner skin, glowing between them -----
    skin = ellipsoid("sac_skin", CX, 2.1, 1.5, 2.25, "biomech", R, zc=CZ, n=20, rings=14)
    subsurf(skin, 1)
    for i in range(9):
        f = i / 8
        x = CX - 1.5 + f * 3.4
        k = math.sqrt(max(0.0, 1 - ((x - CX) / 2.25) ** 2))
        ring_hoop(f"hoop_{i}", x, 1.62 * k + 0.08, 2.4 * k + 0.08, 0.1, CZ, "biomech", R, a0=-30, a1=210)
    # front shell halves (the "doors" over the core)
    for half, sgn in (("upper", 1), ("lower", -1)):
        hz = CZ + sgn * 1.9
        H = (CX - 0.6, 0, hz)
        knuckle = ellipsoid(f"shell_{half}", H[0], 0.2, 0.5, 0.2, "biomech", R, zc=hz)
        set_origin(knuckle, H)
        spine = [(CX - 0.6, hz), (CX - 1.8, CZ + sgn * 1.55), (CX - 2.5, CZ + sgn * 0.75), (CX - 2.65, CZ + sgn * 0.05)]
        sh = curve_plate(f"shellplate_{half}", spine, [0.3, 0.55, 0.5, 0.2], 1.3, "biomech", knuckle, -0.45, 0.35)
        sh.location = (-H[0], 0, -hz)
        bevel(sh, 0.03, 2)
    # dorsal spines fanning from the top-back of the sac
    for i in range(6):
        a = math.radians(105 - i * 17)
        bx, bz = CX + math.cos(a) * 1.9, CZ + math.sin(a) * 2.1
        L = 1.2 - abs(i - 2.5) * 0.12
        tip = (bx + math.cos(a) * L + 0.25, bz + math.sin(a) * L)
        curve_plate(f"crest_{i}", [(bx, bz), ((bx + tip[0]) / 2, (bz + tip[1]) / 2 + 0.08), tip], [0.34, 0.2, 0.0], 0.16, "bonegrey", R, 0, 0.25)
    # ---- three necks with hooded lantern heads ---------------------------------
    for i, (bz, hx, hz) in enumerate(((1.3, -3.2, 3.0), (0.6, -3.9, 1.3), (-0.2, -3.4, -0.4))):
        base = (CX - 1.3, 0, bz)
        neck = ellipsoid(f"neck_{i}", base[0], 0.32, 0.32, 0.32, "biomech", R, zc=bz)
        set_origin(neck, base)
        mid = ((base[0] + hx) / 2 + 0.2, (bz + hz) / 2 + 0.6)
        path = [(base[0], bz), (base[0] - 0.6, bz + 0.5), mid, (hx + 0.9, hz + 0.15)]
        t = tube(f"neckhose_{i}", path, [0.3, 0.26, 0.22, 0.2], "biomech", neck, n=10)
        t.location = (-base[0], 0, -bz)
        for k in range(3):
            q = path[1 + k] if k < 2 else path[3]
            hp = ring_hoop(f"neckring_{i}_{k}", q[0], 0.3, 0.3, 0.05, q[1], "bonegrey", neck)
            hp.location = (-base[0], 0, -bz)
        # head: a long hooded bone lantern with a glowing slit, and a hinged under-jaw
        head = ellipsoid(f"head_{i}", hx, 0.95, 0.34, 0.36, "biomech", neck, zc=hz, x_sharp=0.45)
        head.location = (-base[0], 0, -bz)
        hood = curve_plate(f"hood_{i}", [(hx + 0.95, hz + 0.25), (hx + 0.1, hz + 0.42), (hx - 0.75, hz + 0.3), (hx - 1.15, hz + 0.05)],
                           [0.3, 0.32, 0.2, 0.0], 0.7, "bonegrey", neck, 0, 0.3)
        hood.location = (-base[0], 0, -bz)
        slit = plate(f"slit_{i}", [(hx - 0.55, hz + 0.02), (hx + 0.35, hz + 0.06), (hx + 0.35, hz + 0.12), (hx - 0.55, hz + 0.1)], 0.05, "core", neck, "XZ", -0.37)
        slit.location = (-base[0], 0, -bz)
        jaw = curve_plate(f"jaw_{i}", [(hx + 0.4, hz - 0.2), (hx - 0.3, hz - 0.33), (hx - 0.95, hz - 0.2)], [0.18, 0.16, 0.0], 0.42, "bonegrey", neck, 0, 0.25)
        jaw.location = (-base[0], 0, -bz)
        empty(f"socket_head_{i}", (hx - 1.0 - base[0], -0.4, hz - bz), neck)
        empty(f"socket_zhead_{i}", (hx - base[0], 0, hz - bz), neck)          # hit-zone centre
    # ---- the tail: a vertebrae chain curling over the back --------------------
    prev, angle = R, math.radians(15)
    joint = Vector((CX + 2.0, 0, CZ + 0.2))
    L0 = 1.25
    for i in range(10):
        L = L0 * (1 - i * 0.05)
        th = 0.46 - i * 0.025
        v = ellipsoid(f"tail_{i}", L * 0.5, L * 0.56, th * 0.9, th, "biomech", None, n=12, rings=8)
        sp = curve_plate(f"tailspine_{i}", [(L * 0.25, th * 0.7), (L * 0.55, th * 1.6), (L * 0.9, th * 1.8)],
                         [0.4, 0.18, 0.0], 0.12, "bonegrey", v, 0, 0.25)
        sp2 = curve_plate(f"tailspur_{i}", [(L * 0.25, -th * 0.7), (L * 0.55, -th * 1.3), (L * 0.85, -th * 1.4)], [0.3, 0.12, 0.0], 0.12, "bonegrey", v, 0, 0.25)
        v.parent = prev
        if prev is R:
            v.location = joint
            v.rotation_euler = (0, -angle, 0)
        else:
            v.location = (prev_L, 0, 0)
            v.rotation_euler = (0, -math.radians(23 if i < 8 else 14), 0)
        prev, prev_L = v, L
    blade = curve_plate("blade", [(0.0, 0.0), (0.8, 0.35), (1.8, 0.3), (2.6, -0.2)], [0.65, 0.72, 0.4, 0.0], 0.14, "bonegrey", prev, 0, 0.3)
    blade.location = (prev_L, 0, 0)
    bevel(blade, 0.02, 2)
    empty("socket_blade", (prev_L + 2.0, 0, 0), prev)
    empty("socket_zblade", (prev_L + 1.1, 0, 0), prev)
    # ---- folded legs under the sac -------------------------------------------------
    for i, y in enumerate((-0.8, 0.8)):
        lg = tube(f"leg_{i}", [(CX - 0.2, CZ - 1.9), (CX - 1.1, CZ - 2.4), (CX - 0.6, CZ - 3.2), (CX - 1.4, CZ - 3.5)],
                  [0.3, 0.24, 0.18, 0.08], "biomech", R, n=10)
        lg.location.y = y
    # armour plates on the sac flank, shed as it weakens
    for i, (x, z) in enumerate(((CX - 0.6, CZ + 1.0), (CX + 0.5, CZ + 1.3), (CX + 1.4, CZ + 0.6), (CX - 0.7, CZ - 1.0), (CX + 0.4, CZ - 1.4), (CX + 1.4, CZ - 0.7))):
        pl = curve_plate(f"plate_{i}", [(x - 0.3, z + 0.35), (x + 0.3, z + 0.25), (x + 0.8, z - 0.1), (x + 1.05, z - 0.45)],
                         [0.45, 0.7, 0.5, 0.0], 0.14, "biomech", R, -1.6, 0.3)
        set_origin(pl, (x + 0.3, -1.6, z))
        bevel(pl, 0.02, 1)
    empty("socket_core", (CX - 1.6, -1.3, CZ), R)
    empty("socket_mouth", (-4.4, -0.4, 1.3), R)
    empty("socket_tail", (CX, -0.6, CZ - 2.2), R)
    return R


for build, name in ((choir, "boss_choir"), (brood, "boss_brood")):
    build()
    if "--preview" in sys.argv:
        preview(f"art/previews/{name}.png")
    export(f"public/models/{name}.glb")
