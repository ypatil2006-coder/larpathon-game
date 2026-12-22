"""
Generate stylized low-poly handcrafted landmark GLB pack in Blender 5.3.1.

Exports to public/models/ (native .blend kept in assets-src/blender/landmarks/):
  - lighthouse.glb
  - windmill.glb       (separate 'Blades' mesh for smooth Three.js spin!)
  - house_dome.glb
  - house_cottage.glb
  - observatory.glb
  - pyramid.glb
  - palm.glb

All pivots sit cleanly at ground origin (Z = 0 in Blender -> Y = 0 in Three.js)
with deep plinth skirts so nothing floats on curved hillsides.

Run:
  blender --background --python assets-src/blender/generate_landmarks.py
"""

from __future__ import annotations

import math
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_DIR = os.path.join(ROOT, "assets-src", "blender", "landmarks")
GLB_DIR = os.path.join(ROOT, "public", "models")
PREVIEW_DIR = os.path.join(ROOT, "artifacts", "blender")
os.makedirs(BLEND_DIR, exist_ok=True)
os.makedirs(GLB_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgb: tuple[float, float, float], roughness: float = 0.72, metallic: float = 0.0, emission: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = 1.0 if metallic >= 0.5 else 0.0
        if emission > 0.0 and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def finish(obj: bpy.types.Object, bevel: float = 0.02, segments: int = 1) -> None:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        b = obj.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = segments
        b.limit_method = "ANGLE"
        b.angle_limit = math.radians(32)
    bpy.ops.object.shade_smooth()
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    obj.select_set(False)


def box(name: str, size, loc, mat, bevel=0.02, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    o.data.materials.append(mat)
    finish(o, bevel=bevel)
    return o


def cyl(name: str, r1, r2, depth, loc, mat, verts=10, rot=(0.0, 0.0, 0.0), bevel=0.012):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    finish(o, bevel=bevel)
    return o


def sphere(name: str, radius, loc, mat, scale=(1.0, 1.0, 1.0), segs=12, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    finish(o, bevel=0.0)
    return o


def export_asset(name: str) -> None:
    blend_path = os.path.join(BLEND_DIR, f"{name}.blend")
    glb_path = os.path.join(GLB_DIR, f"{name}.glb")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )
    print(f"EXPORTED {name}.glb: {os.path.getsize(glb_path) / 1024:.1f} KB")


def build_lighthouse() -> None:
    reset_scene()
    white = make_mat("LH_White", (0.95, 0.94, 0.90), roughness=0.72)
    red = make_mat("LH_Red", (0.82, 0.24, 0.20), roughness=0.68)
    stone = make_mat("LH_Stone", (0.34, 0.36, 0.40), roughness=0.88)
    rail = make_mat("LH_Rail", (0.20, 0.23, 0.28), roughness=0.65)
    glow = make_mat("LH_Glow", (1.0, 0.94, 0.65), roughness=0.2, emission=3.0)

    # Deep stone foundation skirt
    cyl("Base_Plinth", 1.05, 0.80, 2.2, (0, 0, -0.75), stone, verts=10, bevel=0.03)
    # 4 tapered red/white bands (total height ~4.4 above Z=0)
    tiers = [
        (0.76, 0.66, 1.05, 0.52, white),
        (0.66, 0.56, 1.05, 1.56, red),
        (0.56, 0.48, 1.05, 2.60, white),
        (0.48, 0.40, 1.05, 3.64, red),
    ]
    for i, (r1, r2, h, z, m) in enumerate(tiers):
        cyl(f"Tier_{i}", r1, r2, h, (0, 0, z), m, verts=12, bevel=0.02)

    # Gallery deck & railing ring
    cyl("Gallery", 0.58, 0.54, 0.16, (0, 0, 4.18), rail, verts=12, bevel=0.01)
    # Lantern glass room
    cyl("Lantern_Glass", 0.34, 0.34, 0.62, (0, 0, 4.54), glow, verts=10, bevel=0.0)
    # Dome roof & finial
    cyl("Roof", 0.50, 0.06, 0.64, (0, 0, 5.14), rail, verts=12, bevel=0.015)
    sphere("Finial", 0.08, (0, 0, 5.48), rail, segs=8, rings=6)
    # Cozy doorway at base
    box("Door", (0.28, 0.12, 0.52), (0, -0.72, 0.38), rail, bevel=0.015)

    export_asset("lighthouse")


def build_windmill() -> None:
    reset_scene()
    stucco = make_mat("WM_Stucco", (0.88, 0.84, 0.75), roughness=0.84)
    wood = make_mat("WM_Wood", (0.44, 0.28, 0.17), roughness=0.82)
    roof = make_mat("WM_Roof", (0.38, 0.29, 0.24), roughness=0.80)
    sail = make_mat("WM_Sail", (0.97, 0.94, 0.86), roughness=0.72)

    cyl("Plinth", 0.98, 0.82, 1.8, (0, 0, -0.65), roof, verts=10, bevel=0.025)
    cyl("Tower", 0.78, 0.46, 3.2, (0, 0, 1.65), stucco, verts=10, bevel=0.025)
    cyl("Cap", 0.58, 0.08, 0.78, (0, 0, 3.58), roof, verts=10, bevel=0.02)
    box("Door", (0.32, 0.14, 0.62), (0, -0.70, 0.42), wood, bevel=0.015)
    box("Window", (0.22, 0.12, 0.28), (0, -0.58, 1.85), roof, bevel=0.01)

    # Separate Blades object centered at hub (0, -0.58, 2.75) so Three.js spins it cleanly!
    hub_pos = (0.0, -0.58, 2.75)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.14, depth=0.22, location=hub_pos, rotation=(math.pi / 2, 0, 0))
    hub = bpy.context.active_object
    hub.name = "Blades"
    hub.data.materials.append(wood)
    finish(hub, bevel=0.01)

    parts = [hub]
    for i in range(4):
        ang = i * math.pi / 2
        cx = math.sin(ang) * 0.96
        cz = math.cos(ang) * 0.96
        spar = box(f"Spar_{i}", (0.07, 0.06, 1.92), (hub_pos[0] + cx, hub_pos[1] - 0.04, hub_pos[2] + cz), wood, bevel=0.008, rot=(0, ang, 0))
        parts.append(spar)
        sx = math.sin(ang) * 1.05 + math.cos(ang) * 0.18
        sz = math.cos(ang) * 1.05 - math.sin(ang) * 0.18
        cloth = box(f"Sail_{i}", (0.34, 0.025, 1.48), (hub_pos[0] + sx, hub_pos[1] - 0.08, hub_pos[2] + sz), sail, bevel=0.006, rot=(0, ang, 0))
        parts.append(cloth)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = hub
    bpy.ops.object.join()
    hub.name = "Blades"
    # Keep pivot right at the hub!
    bpy.context.scene.cursor.location = hub_pos
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")

    export_asset("windmill")


def build_house_dome() -> None:
    reset_scene()
    wall = make_mat("HD_Wall", (0.96, 0.95, 0.91), roughness=0.80)
    blue = make_mat("HD_Blue", (0.16, 0.44, 0.78), roughness=0.45)
    win = make_mat("HD_Win", (1.0, 0.88, 0.56), roughness=0.35, emission=0.4)
    trim = make_mat("HD_Trim", (0.86, 0.84, 0.79), roughness=0.86)

    box("Plinth", (1.16, 1.06, 0.95), (0, 0, -0.45), trim, bevel=0.02)
    box("Body", (1.10, 1.00, 0.92), (0, 0, 0.46), wall, bevel=0.03)
    box("Cornice", (1.18, 1.08, 0.10), (0, 0, 0.94), wall, bevel=0.015)
    sphere("Dome", 0.44, (0, 0, 0.96), blue, scale=(1.0, 1.0, 0.86), segs=12, rings=8)
    box("SideWing", (0.48, 0.54, 0.56), (0.64, -0.10, 0.28), wall, bevel=0.025)
    box("SideDoor", (0.20, 0.08, 0.36), (-0.18, -0.50, 0.22), blue, bevel=0.01)
    box("WinFront", (0.22, 0.08, 0.22), (0.22, -0.50, 0.52), win, bevel=0.008)
    box("WinBack", (0.22, 0.08, 0.22), (0.0, 0.50, 0.52), win, bevel=0.008)

    export_asset("house_dome")


def build_house_cottage() -> None:
    reset_scene()
    wall = make_mat("HC_Wall", (0.95, 0.92, 0.85), roughness=0.82)
    roof = make_mat("HC_Roof", (0.78, 0.34, 0.24), roughness=0.78)
    wood = make_mat("HC_Wood", (0.42, 0.26, 0.16), roughness=0.85)
    win = make_mat("HC_Win", (1.0, 0.88, 0.56), roughness=0.35, emission=0.45)

    box("Plinth", (1.22, 1.06, 0.95), (0, 0, -0.45), wall, bevel=0.02)
    box("Body", (1.16, 0.98, 0.86), (0, 0, 0.43), wall, bevel=0.03)
    cyl("Roof", 0.96, 0.08, 0.64, (0, 0, 1.15), roof, verts=4, rot=(0, 0, math.pi / 4), bevel=0.02)
    box("Chimney", (0.20, 0.20, 0.48), (0.30, 0.18, 1.24), wall, bevel=0.015)
    box("Door", (0.24, 0.08, 0.40), (-0.22, -0.49, 0.22), wood, bevel=0.01)
    box("Win", (0.24, 0.08, 0.22), (0.22, -0.49, 0.48), win, bevel=0.008)

    export_asset("house_cottage")


def build_observatory() -> None:
    reset_scene()
    white = make_mat("OB_White", (0.95, 0.96, 0.98), roughness=0.62)
    slate = make_mat("OB_Slate", (0.68, 0.74, 0.80), roughness=0.80)
    dark = make_mat("OB_Dark", (0.16, 0.22, 0.30), roughness=0.45)
    brass = make_mat("OB_Brass", (0.85, 0.66, 0.28), roughness=0.35, metallic=1.0)

    cyl("Plinth", 1.56, 1.44, 1.8, (0, 0, -0.75), slate, verts=14, bevel=0.025)
    cyl("Base", 1.40, 1.32, 1.25, (0, 0, 0.62), slate, verts=14, bevel=0.025)
    sphere("Dome", 1.30, (0, 0, 1.24), white, scale=(1.0, 1.0, 0.94), segs=16, rings=10)
    box("Slit", (0.36, 1.45, 1.12), (0, -0.38, 1.86), dark, bevel=0.015, rot=(-0.22, 0, 0))
    cyl("Scope", 0.14, 0.10, 1.20, (0, -1.05, 1.98), brass, verts=10, rot=(1.15, 0, 0), bevel=0.01)

    export_asset("observatory")


def build_pyramid() -> None:
    reset_scene()
    sand = make_mat("PY_Sand", (0.78, 0.67, 0.49), roughness=0.88)
    trim = make_mat("PY_Trim", (0.64, 0.54, 0.38), roughness=0.90)

    box("Plinth", (4.35, 4.35, 1.6), (0, 0, -0.75), trim, bevel=0.04)
    for i, s in enumerate((4.0, 3.2, 2.4, 1.6)):
        box(f"Tier_{i}", (s, s, 0.70), (0, 0, 0.35 + i * 0.68), sand, bevel=0.03)
    # Central stairway ramp facing -Y
    box("Stairs", (0.78, 2.6, 0.32), (0, -1.25, 1.22), trim, bevel=0.02, rot=(0.68, 0, 0))
    # Top sanctuary cube
    box("Shrine", (0.86, 0.86, 0.56), (0, 0, 3.12), trim, bevel=0.025)

    export_asset("pyramid")


def build_palm() -> None:
    reset_scene()
    trunk = make_mat("PM_Trunk", (0.56, 0.40, 0.24), roughness=0.88)
    leaf = make_mat("PM_Leaf", (0.24, 0.64, 0.28), roughness=0.80)

    # Gently curved segmented trunk
    cyl("Seg0", 0.18, 0.15, 0.95, (0, 0, 0.32), trunk, verts=6, rot=(0.08, 0, 0), bevel=0.01)
    cyl("Seg1", 0.15, 0.12, 0.95, (0, -0.10, 1.15), trunk, verts=6, rot=(0.18, 0, 0), bevel=0.01)
    cyl("Seg2", 0.12, 0.09, 0.85, (0, -0.26, 1.92), trunk, verts=6, rot=(0.24, 0, 0), bevel=0.01)

    crown = (0.0, -0.34, 2.30)
    for i in range(6):
        ang = i * (math.pi * 2 / 6)
        frond = box(
            f"Frond_{i}",
            (0.26, 1.18, 0.06),
            (crown[0] + math.sin(ang) * 0.54, crown[1] - math.cos(ang) * 0.54, crown[2] - 0.12),
            leaf,
            bevel=0.015,
            rot=(0.42 * math.cos(ang), 0.42 * math.sin(ang), ang),
        )
        _ = frond

    export_asset("palm")


if __name__ == "__main__":
    build_lighthouse()
    build_windmill()
    build_house_dome()
    build_house_cottage()
    build_observatory()
    build_pyramid()
    build_palm()
    print("ALL 7 LANDMARKS GENERATED")
