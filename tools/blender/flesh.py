"""Soft-body modelling for the living sector: creatures as ONE fused skin.

kit.py builds hard things (lofted shells, plates) that sit next to each other.
Flesh grows as strokes: tapered, curved limbs added to a distance field where
each one MELTS into what is already there (smooth union), then the whole field
is skinned once with OpenVDB. No seams, no intersecting parts.

Every vertex also carries what the game shader (Materials.ts, `living`) needs,
because the animation happens on the GPU, not with bones:

  COLOR_0  r = openness (1 open skin, 0 deep crease)   g = thinness (light shines through)
           b = glow                                    a = flex (0 anchored .. 1 loose tip)
  UV_0     u = tint (0 body colour .. 1 tip colour)    v = phase (so limbs don't wave in step)

Space is Blender's: creatures face -X, Z is up, -Y is toward the camera.
"""
import bpy, math
import numpy as np
import openvdb as vdb
from mathutils import Vector


def curl(start, direction, length, bend=(0, 0, 0), n=10, wobble=0.0, seed=0):
    """A curved path: walks `length` from start, turning toward `bend` as it goes."""
    p, d, b = np.array(start, float), np.array(direction, float), np.array(bend, float)
    d /= np.linalg.norm(d)
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 6.28, 3)
    out = [p.copy()]
    for i in range(n):
        f = i / n
        dd = d + b * f + wobble * np.sin(np.array([5.1, 6.3, 5.7]) * f + ph)
        p = p + dd / np.linalg.norm(dd) * length / n
        out.append(p.copy())
    return out


def taper(r0, r1, n=11, belly=0.0):
    """Radii from r0 to r1; belly swells the middle."""
    return [r0 + (r1 - r0) * i / (n - 1) + belly * math.sin(math.pi * i / (n - 1)) for i in range(n)]


class Flesh:
    def __init__(self, lo, hi, voxel=0.03):
        self.lo, self.h = np.array(lo, float), voxel
        self.n = np.ceil((np.array(hi, float) - self.lo) / voxel).astype(int) + 1
        self.d = np.full(self.n, 0.6, np.float32)
        self.at = {k: np.zeros(self.n, np.float32) for k in ("glow", "flex", "tint", "phase")}

    def _box(self, a, b):
        i0 = np.clip(np.floor((np.array(a) - self.lo) / self.h).astype(int), 0, self.n - 1)
        i1 = np.clip(np.ceil((np.array(b) - self.lo) / self.h).astype(int) + 1, 1, self.n)
        sl = tuple(slice(int(p), int(q)) for p, q in zip(i0, i1))
        ax = [self.lo[k] + self.h * np.arange(i0[k], i1[k], dtype=np.float32) for k in range(3)]
        return sl, np.meshgrid(*ax, indexing="ij")

    def _merge(self, sl, dn, k, vals):
        """Polynomial smooth union; attributes blend with the same weight as the shape."""
        cur = self.d[sl]
        w = np.clip(0.5 + 0.5 * (cur - dn) / k, 0, 1)
        self.d[sl] = cur * (1 - w) + dn * w - k * w * (1 - w)
        for name, v in vals.items():
            a = self.at[name]
            a[sl] = a[sl] * (1 - w) + v * w

    def stroke(self, path, radii, k=0.12, flex=(0, 0), glow=(0, 0), tint=(0, 0), phase=0.0):
        """A tapered limb along path. (a, b) pairs run from its base to its tip."""
        path = [np.array(p, float) for p in path]
        # one distance for the whole limb first, so its own segments never fatten each other
        m = max(radii) + k + 0.1
        sl, (X, Y, Z) = self._box(np.min(path, 0) - m, np.max(path, 0) + m)
        best = np.full(X.shape, 9.0, np.float32)
        run = np.zeros(X.shape, np.float32)
        N = len(path) - 1
        for i in range(N):
            a, b = path[i], path[i + 1]
            ab = b - a
            L2 = float(ab @ ab) or 1e-9
            t = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1] + (Z - a[2]) * ab[2]) / L2, 0, 1)
            d = np.sqrt((X - a[0] - ab[0] * t) ** 2 + (Y - a[1] - ab[1] * t) ** 2 + (Z - a[2] - ab[2] * t) ** 2)
            d -= radii[i] + (radii[i + 1] - radii[i]) * t
            near = d < best
            best = np.where(near, d, best)
            run = np.where(near, (i + t) / N, run)
        mix = lambda p: p[0] + (p[1] - p[0]) * run
        self._merge(sl, best, k, {"flex": mix(flex), "glow": mix(glow), "tint": mix(tint), "phase": np.float32(phase)})

    def blob(self, c, r, k=0.12, flex=0, glow=0, tint=0, phase=0.0):
        """An ellipsoid; r is a number or (rx, ry, rz)."""
        r = np.array([r] * 3 if np.isscalar(r) else r, float)
        c = np.array(c, float)
        sl, (X, Y, Z) = self._box(c - r - k - 0.1, c + r + k + 0.1)
        q = np.sqrt(((X - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2)
        self._merge(sl, ((q - 1) * r.min()).astype(np.float32), k,
                    {"flex": np.float32(flex), "glow": np.float32(glow), "tint": np.float32(tint), "phase": np.float32(phase)})

    def cut(self, c, r, k=0.08, glow=None):
        """Press a soft hollow (a mouth, a socket); glow lights its inside."""
        r = np.array([r] * 3 if np.isscalar(r) else r, float)
        c = np.array(c, float)
        sl, (X, Y, Z) = self._box(c - r - k - 0.1, c + r + k + 0.1)
        q = np.sqrt(((X - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2)
        dn = -((q - 1) * r.min())
        cur = self.d[sl]
        w = np.clip(0.5 - 0.5 * (cur - dn) / k, 0, 1)
        self.d[sl] = cur * (1 - w) + dn * w + k * w * (1 - w)
        if glow is not None:
            self.at["glow"][sl] = self.at["glow"][sl] * (1 - w) + glow * w

    def carve(self, fn):
        """Free-form skin relief: fn(X, Y, Z, field) -> amount to push the surface IN."""
        sl, (X, Y, Z) = self._box(self.lo, self.lo + self.h * self.n)
        self.d += fn(X, Y, Z, self).astype(np.float32)

    # ---------------------------------------------------------------- skinning
    def _sample(self, grid, P):
        q = (P - self.lo) / self.h
        i = np.clip(np.floor(q).astype(int), 0, self.n - 2)
        f = np.clip(q - i, 0, 1)
        out = 0
        for c in np.ndindex(2, 2, 2):
            w = np.prod(np.where(np.array(c) == 1, f, 1 - f), axis=1)
            out = out + grid[i[:, 0] + c[0], i[:, 1] + c[1], i[:, 2] + c[2]] * w
        return out

    def skin(self, name, material, parent=None, tris=9000):
        g = vdb.FloatGrid(1.0)
        g.copyFromArray(self.d)
        pts, quads = g.convertToQuads(isovalue=0.0)
        P = np.asarray(pts, float) * self.h + self.lo
        me = bpy.data.meshes.new(name)
        me.from_pydata(P.tolist(), [], np.asarray(quads)[:, ::-1].tolist())
        me.materials.append(material)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.parent = parent
        # thin it to the web budget; curvature-aware, so tips keep their shape
        dec = ob.modifiers.new("dec", "DECIMATE")
        dec.ratio = min(1.0, tris / (2 * len(quads)))
        deps = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(deps))
        ob.modifiers.clear()
        me2.validate(clean_customdata=False)          # decimating can leave a doubled face
        ob.data = me2
        V = np.empty(len(me2.vertices) * 3)
        me2.vertices.foreach_get("co", V)
        V = V.reshape(-1, 3)
        # normals straight from the full-resolution field: the thin mesh shades like the dense one
        e = self.h
        G = np.stack([self._sample(self.d, V + np.eye(3)[a] * e) - self._sample(self.d, V - np.eye(3)[a] * e) for a in range(3)], 1)
        G /= np.linalg.norm(G, axis=1, keepdims=True) + 1e-9
        fn = np.empty(len(me2.polygons) * 3); me2.polygons.foreach_get("normal", fn)
        first = np.array([p.vertices[0] for p in me2.polygons])
        if (np.sum(fn.reshape(-1, 3) * G[first], 1)).mean() < 0:
            me2.flip_normals()
        me2.shade_smooth()
        me2.normals_split_custom_set_from_vertices(G.tolist())
        s = lambda D: self._sample(self.d, V + G * D)
        openness = np.clip((s(0.12) / 0.12 + s(0.3) / 0.3) * 0.5, 0, 1)
        thin = np.clip(1 + s(-0.28) / 0.28, 0, 1)
        a = {n_: np.clip(self._sample(g_, V), 0, 1) for n_, g_ in self.at.items()}
        col = me2.color_attributes.new("skin", "FLOAT_COLOR", "POINT")
        col.data.foreach_set("color", np.stack([openness, thin, a["glow"], a["flex"]], 1).astype(np.float32).ravel())
        me2.color_attributes.active_color = col
        li = np.empty(len(me2.loops), int); me2.loops.foreach_get("vertex_index", li)
        uv = me2.uv_layers.new(name="skin")
        uv.data.foreach_set("uv", np.stack([a["tint"][li], a["phase"][li]], 1).astype(np.float32).ravel())
        print(f"SKIN {name}: {len(quads)} quads -> {len(me2.polygons)} tris")
        return ob
