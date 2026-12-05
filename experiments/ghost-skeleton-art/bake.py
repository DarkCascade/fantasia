#!/usr/bin/env python3
"""Bake the six raw Meshy bone pieces (raw/*.glb) into ONE game-ready GLB.

    pip install trimesh numpy scipy networkx
    python3 -I experiments/ghost-skeleton-art/bake.py

Writes src/hallway-combat/skeleton/bones.glb. What the bake does, per piece:

  1. weld (Meshy ships unwelded triangle soup; 3 decimal digits joins it),
  2. drop what Meshy invented that isn't bone: a hair-thin spike above the
     arm, a tiny skull perched on the thigh head, the femur stubs on the pelvis,
  3. yaw so the piece faces +x (every raw piece faces +z; the rig faces +x),
  4. scale to rig proportions (Meshy normalises every piece to a 1.9 longest
     side, so real proportions are lost) and move the origin to the piece's
     pivot (shoulder, hip, neck, grip) so `armW.rotation.z` etc. just work,
  5. cut the piece into CHUNKS: k-means on the face centroids, each chunk an
     open shell that keeps the *whole piece's* smooth normals so seams
     don't show. The game burst splits per mesh, so a skeleton made of ~45
     meshes bursts into ~45 flying bones instead of 8 lumps.

The layout constants below are mirrored in src/hallway-combat.js
(`buildSkeleton`): body-space units, +x forward, +y up, z toward the camera.
"""
import os
import numpy as np
import trimesh
from scipy.cluster.vq import kmeans2

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
OUT = os.path.join(HERE, "..", "..", "src", "hallway-combat", "skeleton", "bones.glb")

LEG_LEN = 0.95  # hip pivot height; also the leg bone's length
HIP_Y = LEG_LEN
ARM_LEN = 0.9
PELVIS_W = 0.62  # hip width (z)
RIB_S = 0.38  # ribcage scale
SKULL_S = 0.31
SWORD_LEN = 1.15

YAW = np.pi / 2  # raw +z (front) -> rig +x


def load(name):
    m = trimesh.load(os.path.join(RAW, name + ".glb"), force="mesh", process=False)
    m = trimesh.Trimesh(m.vertices.copy(), m.faces.copy(), process=False)
    m.merge_vertices(digits_vertex=3)
    m.update_faces(m.nondegenerate_faces())
    return m


def clip_above(m, y):
    keep = m.triangles_center[:, 1] <= y
    m.update_faces(keep)
    m.remove_unreferenced_vertices()
    return m


def drop_small(m, min_faces=40, keep_big=None):
    """Keep only connected components with enough faces."""
    comps = m.split(only_watertight=False)
    comps = [c for c in comps if len(c.faces) >= min_faces]
    if keep_big:
        comps = sorted(comps, key=lambda c: -len(c.faces))[:keep_big]
    return trimesh.util.concatenate(comps)


def rot_y(a):
    return trimesh.transformations.rotation_matrix(a, [0, 1, 0])


def rot_z(a):
    return trimesh.transformations.rotation_matrix(a, [0, 0, 1])


def xform(m, scale=1.0, yaw=0.0, flip_z=False, move=(0, 0, 0)):
    T = np.eye(4)
    if flip_z:
        T = rot_z(np.pi) @ T
    T = rot_y(yaw) @ T
    S = np.eye(4)
    S[:3, :3] *= scale
    T = S @ T
    m.apply_transform(T)
    m.apply_translation(move)
    return m


def chunks(m, n, seed=7):
    """Split faces into n spatial clusters; return [(verts, faces, normals)]."""
    normals = m.vertex_normals.copy()
    cen = m.triangles_center
    n = max(1, min(n, len(cen)))
    rng = np.random.default_rng(seed)
    # seed k-means with points spread along the longest axis for stable bones
    axis = np.argmax(np.ptp(cen, axis=0))
    order = np.argsort(cen[:, axis])
    init = cen[order[np.linspace(0, len(order) - 1, n).astype(int)]]
    init = init + rng.normal(0, 1e-4, init.shape)
    _, label = kmeans2(cen, init, minit="matrix", iter=30)
    out = []
    for k in range(n):
        f = m.faces[label == k]
        if len(f) < 8:
            continue
        used = np.unique(f)
        remap = -np.ones(len(m.vertices), dtype=int)
        remap[used] = np.arange(len(used))
        out.append((m.vertices[used], remap[f], normals[used]))
    return out


def main():
    scene = trimesh.Scene()
    report = []

    def add(piece, m, n):
        parts = chunks(m, n)
        for i, (v, f, nrm) in enumerate(parts):
            mesh = trimesh.Trimesh(v, f, process=False)
            mesh.vertex_normals = nrm
            scene.add_geometry(mesh, node_name=f"{piece}_{i}", geom_name=f"{piece}_{i}")
        report.append((piece, len(m.faces), len(parts), m.bounds.round(2).tolist()))

    # ---- legs: hip pivot at the thigh head, hanging down, toes +x
    leg = load("leg")
    clip_above(leg, 0.68)  # the thigh head's skull-shaped knob stays; the perched skull goes
    leg = drop_small(leg, 60)
    top = leg.vertices[:, 1].max()
    bot = leg.vertices[:, 1].min()
    shaft = leg.vertices[(leg.vertices[:, 1] > top - 0.35) & (leg.vertices[:, 1] < top - 0.1)]
    cx, cz = shaft[:, 0].mean(), shaft[:, 2].mean()
    s = LEG_LEN / (top - bot)
    xform(leg, s, YAW, move=(0, 0, 0))
    # after scaling/yaw: recentre on the shaft axis, top at y = 0
    sx, sz = np.array([cx, cz]) * s
    # yaw about y maps (x, z) -> (z, -x)
    leg.apply_translation((-sz, -top * s, sx))
    add("leg", leg, 5)

    # ---- arm: shoulder pivot at the humerus head, hanging down
    arm = load("arm")
    clip_above(arm, 0.38)  # Meshy grew a hair-thin spike from the shoulder
    arm = drop_small(arm, 40)
    top = arm.vertices[:, 1].max()
    bot = arm.vertices[:, 1].min()
    shaft = arm.vertices[(arm.vertices[:, 1] > top - 0.35)]
    cx, cz = shaft[:, 0].mean(), shaft[:, 2].mean()
    s = ARM_LEN / (top - bot)
    xform(arm, s, 0.0)
    arm.apply_translation((-cx * s, -top * s, -cz * s))
    add("arm", arm, 5)

    # ---- pelvis: hip sockets sit at y = HIP_Y, width along z
    pel = load("pelvis")
    pel = drop_small(pel, 60, keep_big=1)  # the femur stubs are separate shells
    w = np.ptp(pel.vertices[:, 0])
    s = PELVIS_W / w
    xform(pel, s, YAW)
    pel.apply_translation((0, HIP_Y - (-0.05) * s, 0))
    pel.apply_translation((-pel.centroid[0] * 0.0, 0, 0))
    add("pelvis", pel, 5)
    pelvis_top = pel.vertices[:, 1].max()

    # ---- ribcage: sits on the lumbar tip, spine at the back
    rib = load("ribcage")
    rib = drop_small(rib, 20)
    s = RIB_S
    xform(rib, s, YAW)
    rib.apply_translation((0, pelvis_top - 0.06 - rib.vertices[:, 1].min(), 0))
    add("ribcage", rib, 9)
    rib_top = rib.vertices[:, 1].max()

    # ---- skull: pivot at the neck (lower back of the skull), faces +x
    sk = load("skull")
    s = SKULL_S
    xform(sk, s, YAW)
    b = sk.bounds
    ox = b[0][0] + 0.35 * (b[1][0] - b[0][0])
    oy = b[0][1] + 0.2 * (b[1][1] - b[0][1])
    sk.apply_translation((-ox, -oy, -(b[0][2] + b[1][2]) / 2))
    add("skull", sk, 6)

    # ---- sword: grip centre at the origin, blade along -y, flat toward +-z
    sw = load("sword")
    sw = drop_small(sw, 60, keep_big=1)
    # find the cross guard: the y where the x extent peaks
    ys = np.linspace(sw.bounds[0][1], sw.bounds[1][1], 60)
    ext = []
    for y0, y1 in zip(ys[:-1], ys[1:]):
        sel = sw.vertices[(sw.vertices[:, 1] >= y0) & (sw.vertices[:, 1] < y1)]
        ext.append(np.ptp(sel[:, 0]) if len(sel) else 0)
    guard_y = (ys[int(np.argmax(ext))] + ys[int(np.argmax(ext)) + 1]) / 2
    pommel_y = sw.bounds[0][1]
    grip_y = (guard_y + pommel_y) / 2
    s = SWORD_LEN / np.ptp(sw.vertices[:, 1])
    xform(sw, s, 0.0, flip_z=True)
    sw.apply_translation((0, grip_y * s, 0))  # flip_z negates y, so the grip is at -grip_y*s -> add back
    # centre the x/z of the blade on the axis
    sw.apply_translation((-sw.centroid[0], 0, -sw.centroid[2]))
    add("sword", sw, 2)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    glb = scene.export(file_type="glb", include_normals=True)
    with open(OUT, "wb") as f:
        f.write(glb)
    total = 0
    for p, nf, nc, bnd in report:
        total += nf
        print(f"{p:8s} faces {nf:5d}  chunks {nc}  bounds {bnd}")
    print(f"total {total} faces, {len(scene.geometry)} chunks, {len(glb) / 1024:.0f} KB -> {os.path.relpath(OUT)}")
    print("ribcage top", round(float(rib_top), 3), "pelvis top", round(float(pelvis_top), 3))


if __name__ == "__main__":
    main()
