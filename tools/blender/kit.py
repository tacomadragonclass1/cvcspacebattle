"""Shared helpers for the headless Blender asset scripts.

Every model is built from code: lofted hulls, lathed nozzles, extruded plates.
Materials are assigned by NAME only (hull_white, hull_dark, glass, seam_cyan,
engine_hot, chitin, core, vent ...). The game replaces each named material with
its own shared shader at load time (src/render/Materials.ts), which is what
keeps the ship, enemies and boss in one visual language.

Conventions: +X is forward (the player ship's nose), +Y up, +Z toward camera.
Blender is Z-up, so we build in Blender space with X forward, Z up, -Y toward
camera, and the glTF exporter's +Y-up conversion turns that into game space.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

PALETTE = {
    # name: (base rgba, metallic, roughness, emission rgb, emission strength)
    "hull_white": ((0.86, 0.87, 0.90, 1), 0.0, 0.28, None, 0),
    "hull_dark":  ((0.07, 0.075, 0.09, 1), 0.85, 0.38, None, 0),
    "hull_mid":   ((0.32, 0.34, 0.38, 1), 0.9, 0.32, None, 0),
    "glass":      ((0.02, 0.03, 0.05, 1), 0.0, 0.05, None, 0),
    "seam_cyan":  ((0.1, 0.8, 1.0, 1), 0.0, 0.3, (0.2, 0.85, 1.0), 6),
    "engine_hot": ((1.0, 0.55, 0.15, 1), 0.0, 0.3, (1.0, 0.5, 0.12), 10),
    "chitin":     ((0.05, 0.03, 0.07, 1), 0.3, 0.22, None, 0),
    "chitin_edge":((0.22, 0.12, 0.28, 1), 0.4, 0.3, None, 0),
    "core":       ((1.0, 0.2, 0.7, 1), 0.0, 0.2, (1.0, 0.15, 0.6), 8),
    "vent":       ((1.0, 0.45, 0.1, 1), 0.0, 0.3, (1.0, 0.45, 0.1), 6),
    "rock":       ((0.2, 0.18, 0.2, 1), 0.0, 0.85, None, 0),
    "bone":       ((0.78, 0.72, 0.62, 1), 0.0, 0.45, None, 0),
    "flesh":      ((0.6, 0.33, 0.43, 1), 0.0, 0.55, None, 0),
    "biomech":    ((0.05, 0.05, 0.06, 1), 0.7, 0.25, None, 0),
    "bonegrey":   ((0.5, 0.48, 0.44, 1), 0.2, 0.4, None, 0),
    # the living sector (living.py): one skin and one eye material per creature
    **{f"living_{n}": ((0.85, 0.42, 0.4, 1), 0.0, 0.4, None, 0) for n in ("gazer", "slug", "bell", "eel", "polyp")},
    **{f"eye_{n}": ((0.9, 0.7, 0.2, 1), 0.0, 0.1, None, 0) for n in ("gazer", "slug", "eel")},
    # the anglerfish (angler.py): skin, jaw lining, lure, eyes, glassy teeth
    **{f"living_{n}": ((0.25, 0.12, 0.22, 1), 0.0, 0.4, None, 0) for n in ("angler", "lure")},
    "eye_angler": ((0.8, 0.85, 0.7, 1), 0.0, 0.1, None, 0),
    "fang":       ((0.85, 0.85, 0.75, 1), 0.0, 0.1, None, 0),
    # Ember Reach (dragon.py, ember.py): cracked basalt hides, hot membranes, horn, teeth, eyes
    **{f"ember_{n}": ((0.16, 0.13, 0.15, 1), 0.0, 0.6, None, 0) for n in ("dragon", "worm", "cinder", "magmite", "dart", "bomb", "vent", "cone")},
    "wing_dragon": ((0.75, 0.2, 0.06, 1), 0.0, 0.5, None, 0),
    "wing_cinder": ((0.75, 0.2, 0.06, 1), 0.0, 0.5, None, 0),
    "horn":       ((0.3, 0.27, 0.28, 1), 0.0, 0.3, None, 0),
    "tooth":      ((0.9, 0.82, 0.66, 1), 0.0, 0.3, None, 0),
    **{f"eye_{n}": ((1.0, 0.7, 0.1, 1), 0.0, 0.1, None, 0) for n in ("dragon", "magmite", "dart", "cinder", "vent")},
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    base, metal, rough, emis, es = PALETTE[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = base
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emis:
        b.inputs["Emission Color"].default_value = (*emis, 1)
        b.inputs["Emission Strength"].default_value = es
    m.diffuse_color = base
    return m


def obj_from_bm(name, bm, material, parent=None, smooth_angle=32):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if isinstance(material, str):
        material = [material]
    for mname in material:
        me.materials.append(mat(mname))
    me.shade_smooth()
    try:
        me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    except Exception:
        pass
    if parent:
        ob.parent = parent
    return ob


def loft(name, stations, material, parent=None, cap=True, smooth_angle=32):
    """stations: list of rings, each a list of (x, y, z) points, same count per ring,
    ordered tail->nose. A ring of identical points makes a pointed tip."""
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in ring] for ring in stations]
    n = len(stations[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            quad = []
            for v in (a[i], a[j], b[j], b[i]):
                if not any(v is q for q in quad):
                    quad.append(v)
            if len(quad) >= 3:
                try:
                    bm.faces.new(quad)
                except ValueError:
                    pass
    if cap:
        for ring in (rings[0], rings[-1]):
            if len({v.co.to_tuple(5) for v in ring}) > 2:
                try:
                    bm.faces.new(ring)
                except ValueError:
                    pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, parent, smooth_angle)


def section(x, half_w, top, bottom, chamfer=0.35, z_off=0.0):
    """An 8-point chamfered cross-section at station x (Blender space: Y = depth, Z = up)."""
    w, t, b = half_w, top, bottom
    c = chamfer
    pts2 = [(w * (1 - c), t), (-w * (1 - c), t), (-w, t - (t - b) * c * 0.5),
            (-w, b + (t - b) * c * 0.5), (-w * (1 - c), b), (w * (1 - c), b),
            (w, b + (t - b) * c * 0.5), (w, t - (t - b) * c * 0.5)]
    return [(x, y + z_off, z) for y, z in pts2]


def lathe(name, profile, material, segments=24, axis="X", parent=None, smooth_angle=40):
    """profile: list of (axial, radius) along the axis. Builds a surface of revolution."""
    bm = bmesh.new()
    rings = []
    for ax, r in profile:
        ring = []
        for s in range(segments):
            a = 2 * math.pi * s / segments
            if axis == "X":
                ring.append(bm.verts.new((ax, r * math.cos(a), r * math.sin(a))))
            else:
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), ax)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            try:
                bm.faces.new([a[i], a[j], b[j], b[i]])
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, parent, smooth_angle)


def plate(name, outline, thickness, material, parent=None, plane="XZ", offset=0.0, bevel_taper=0.0):
    """Extrude a 2D outline into a slab. plane XZ = side-on (outline in x, z), slab along Y."""
    bm = bmesh.new()
    vs_front, vs_back = [], []
    cx = sum(p[0] for p in outline) / len(outline)
    cz = sum(p[1] for p in outline) / len(outline)
    for (u, v) in outline:
        # taper: the back face shrinks toward the centroid, giving a chiselled edge
        tu = cx + (u - cx) * (1 - bevel_taper)
        tv = cz + (v - cz) * (1 - bevel_taper)
        if plane == "XZ":
            vs_front.append(bm.verts.new((u, offset - thickness / 2, v)))
            vs_back.append(bm.verts.new((tu, offset + thickness / 2, tv)))
        else:  # XY: outline in x, y (top-down), slab along Z
            vs_front.append(bm.verts.new((u, v, offset - thickness / 2)))
            vs_back.append(bm.verts.new((tu, tv, offset + thickness / 2)))
    bm.faces.new(vs_front)
    bm.faces.new(list(reversed(vs_back)))
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([vs_front[j], vs_front[i], vs_back[i], vs_back[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, parent, 30)


def bevel(ob, width=0.015, segments=2, angle=30):
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = True
    return m


def mirror_y(ob):
    m = ob.modifiers.new("mirror", "MIRROR")
    m.use_axis[0] = False
    m.use_axis[1] = True
    return m


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    return e


def root(name):
    r = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(r)
    return r


def export(path, **kw):
    path = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True,
                              export_yup=True, export_extras=False, export_cameras=False,
                              export_lights=False, **kw)
    print("EXPORTED", path, os.path.getsize(path))


def preview(path, views=(("side", (0, -10, 0)), ("three_q", (-5, -8, 4))), size=(960, 540), ortho=None):
    """Workbench preview renders for checking silhouettes and proportions."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_specular_highlight = True
    sc.display.shading.show_cavity = True
    sc.display.shading.cavity_type = "BOTH"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.film_transparent = False
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.color = (0.03, 0.04, 0.08)
    cam_data = bpy.data.cameras.new("pcam")
    cam = bpy.data.objects.new("pcam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # frame all mesh objects
    pts = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == "MESH" for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    extent = max(hi.x - lo.x, hi.z - lo.z) * 0.62
    outs = []
    for tag, d in views:
        dv = Vector(d).normalized()
        cam.location = centre + dv * 40
        cam.rotation_euler = (-dv).to_track_quat("-Z", "Y").to_euler()
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = (ortho or extent * 2) * 1.08
        out = os.path.join(ROOT, path.replace(".png", f"_{tag}.png"))
        sc.render.filepath = out
        bpy.ops.render.render(write_still=True)
        outs.append(out)
    bpy.data.objects.remove(cam)
    print("PREVIEW", outs)


def tube(name, path, radii, material, parent=None, n=16, depth=1.0, flat=1.0, smooth_angle=50):
    """Loft a tube along a polyline in the XZ plane. path: [(x, z)], radii: per point.
    depth scales the ring along Y (toward camera); flat scales it along the path normal."""
    rings = []
    for i, (x, z) in enumerate(path):
        a = path[max(0, i - 1)]
        b = path[min(len(path) - 1, i + 1)]
        tx, tz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(tx, tz) or 1
        nx, nz = -tz / L, tx / L
        r = radii[i]
        ring = []
        for k in range(n):
            ang = 2 * math.pi * k / n
            c, s = math.cos(ang), math.sin(ang)
            ring.append((x + nx * c * r * flat, -s * r * depth, z + nz * c * r * flat))
        rings.append(ring)
    return loft(name, rings, material, parent, cap=True, smooth_angle=smooth_angle)


def set_origin(ob, p):
    """Move an object's pivot to world point p without moving its geometry."""
    from mathutils import Matrix, Vector
    p = Vector(p)
    ob.data.transform(Matrix.Translation(-p))
    ob.location = ob.location + p


def subsurf(ob, levels=2):
    """Catmull-Clark smoothing: turns a coarse cage into an organic surface."""
    m = ob.modifiers.new("subsurf", "SUBSURF")
    m.levels = levels
    m.render_levels = levels
    return m


def ellipsoid(name, cx, rx, ry, rz, material, parent=None, n=16, rings=10, zc=0.0, pinch=0.0, x_sharp=0.0):
    """Ellipsoid along X. pinch narrows the +X end; x_sharp elongates both ends to points."""
    st = []
    for i in range(rings + 1):
        t = -1 + 2 * i / rings
        x = cx + t * rx
        s = math.sqrt(max(0.0, 1 - t * t)) ** (1 + x_sharp) * (1 - pinch * max(0, t))
        st.append([(x, -math.cos(2 * math.pi * k / n) * ry * s, zc + math.sin(2 * math.pi * k / n) * rz * s)
                   for k in range(n)])
    return loft(name, st, material, parent, cap=False, smooth_angle=70)


def arc_ring(x, ry, rz, th, a0, a1, n=12, zc=0.0):
    """Thick arc cross-section around the X axis. Degrees; 0 = toward camera (-Y), 90 = up."""
    outer, inner = [], []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        outer.append((x, -math.cos(a) * ry, zc + math.sin(a) * rz))
        inner.append((x, -math.cos(a) * (ry - th), zc + math.sin(a) * (rz - th)))
    return outer + inner[::-1]


def curve_plate(name, spine, widths, thickness, material, parent=None, y=0.0, taper=0.15):
    """A blade/claw drawn along a curved spine in the XZ plane, width per spine point
    (offset to the spine's left), extruded along Y. Gives organic hooked shapes."""
    left, right = [], []
    for i, (x, z) in enumerate(spine):
        a = spine[max(0, i - 1)]
        b = spine[min(len(spine) - 1, i + 1)]
        tx, tz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(tx, tz) or 1
        nx, nz = -tz / L, tx / L
        w = widths[i]
        left.append((x + nx * w * 0.5, z + nz * w * 0.5))
        right.append((x - nx * w * 0.5, z - nz * w * 0.5))
    outline = left + right[::-1]
    # drop duplicate consecutive points (zero-width tips)
    clean = []
    for p in outline:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-4:
            clean.append(p)
    return plate(name, clean, thickness, material, parent, "XZ", y, taper)
