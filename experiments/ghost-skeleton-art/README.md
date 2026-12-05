# Ghost Skeleton art (Riffle & Raid)

Six Meshy **text-to-3D** pieces (preview mode, `meshy-6`, 20 credits each = **120 credits**), baked into one
GLB, `src/hallway-combat/skeleton/bones.glb` (556 KB, ~22k tris, 32 chunks). The ghostly look is *not* Meshy's:
the pieces are geometry-only and the translucent teal material is written in code (`ghostMat` in
`src/hallway-combat.js`).

- `gen.py`: submits the six prompts over plain REST (the `meshy` CLI 401s in the cloud sandbox, see CLAUDE.md),
  polls, downloads to `raw/*.glb`. Task ids: `task_ids_*.json`.
- `bake.py`: `python3 -I experiments/ghost-skeleton-art/bake.py` (needs `trimesh numpy scipy networkx`).
- `viewer.html`: lines the pieces up (`?dir=raw|baked&names=a,b&z=5&mat=plain&rot=<deg>`); serve the repo root.

Why separate pieces: the explosion splits a rig **per mesh**, so a skeleton must be many meshes. The bake cuts each
piece into k-means chunks (open shells that keep the whole piece's smooth normals, so seams are invisible) and the
burst throws ~40 individual bones.

Gotchas found:
- Every piece comes back normalised to a 1.9 longest side; real proportions are restored in the bake.
- Meshy's output is unwelded: weld at `digits_vertex=3` before splitting into components.
- Stray geometry Meshy invented: a hair-thin spike over the arm (clip above y 0.38), a tiny skull perched on the
  thigh head (clip above y 0.68), and femur stubs on the pelvis (separate shells, dropped).
- Every raw piece faces +z; the rig faces +x (yaw 90 degrees). Arms stay un-yawed so the hand curls forward.
- Prompts ask for "no ground plane, no base, no stand"; without that Meshy adds a slab.
