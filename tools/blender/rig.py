"""Skeletons for creatures that bend: one fused skin over real bones.

Every bone points along +Y with no roll, so all bones share the armature's own
axes: turning any of them about Y is a turn in the screen plane, whatever limb
it belongs to. The game poses them by name (src/game/bossDefs.ts, Worms.ts).
"""
import bpy
import numpy as np
from mathutils import Matrix, Vector


def armature(name, joints, parent):
    """joints: {bone: (position, parent bone or None)}, parents listed first."""
    data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(arm)
    arm.parent = parent
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (p, up) in joints.items():
        b = data.edit_bones.new(n)
        b.head = Vector(p)
        b.tail = Vector(p) + Vector((0, 0.4, 0))
        b.roll = 0
        if up: b.parent = data.edit_bones[up]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def verts(ob):
    V = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", V)
    return V.reshape(-1, 3)


def near(V, segs, p=5.0):
    """Weights from the distance to each bone's segment: {bone: (a, b, radius)}."""
    W = {}
    for n, (a, b, r) in segs.items():
        a, b = np.array(a, float), np.array(b, float)
        ab = b - a
        t = np.clip(((V - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
        d = np.linalg.norm(V - a - t[:, None] * ab, axis=1) / r
        W[n] = 1.0 / (d + 0.12) ** p
    return W


def bind(ob, arm, W):
    """Skin ob to arm with weights {bone: per-vertex array}; keeps the four strongest."""
    names = list(W)
    M = np.stack([np.broadcast_to(np.asarray(W[n], float), (len(ob.data.vertices),)) for n in names], 1).copy()
    if M.shape[1] > 4:
        M[M < np.sort(M, 1)[:, -4][:, None]] = 0
    M /= M.sum(1, keepdims=True)
    for k, n in enumerate(names):
        g = ob.vertex_groups.new(name=n)
        for i in np.nonzero(M[:, k] > 0.01)[0]:
            g.add([int(i)], float(M[i, k]), "REPLACE")
    ob.parent = arm
    ob.modifiers.new("arm", "ARMATURE").object = arm


def hang(ob, arm, bone, at=None):
    """Hang a rigid part (or an empty) on a bone, staying where it was modelled. `at` = its hinge."""
    if at is not None and ob.type == "MESH":
        ob.data.transform(Matrix.Translation(-Vector(at)))
        ob.location = Vector(at)
        ob.parent = None
    M = Matrix.LocRotScale(ob.location, ob.rotation_euler, None)
    ob.parent = arm
    ob.parent_type = "BONE"
    ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = M
    bpy.context.view_layer.update()
