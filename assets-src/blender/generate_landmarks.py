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


_PARTS: list[bpy.types.Object] = []


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _PARTS.clear()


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


def finish(obj: bpy.types.Object, bevel: float = 0.012, segments: int = 1, smooth: bool = False) -> None:
    """Apply transforms and shading. Bevel + Weighted Normal are added once the asset is joined.
    `bevel`/`segments` stay for call compatibility."""
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if smooth:
        bpy.ops.object.shade_smooth()
    else:
        bpy.ops.object.shade_flat()
    obj.select_set(False)


def box(name: str, size, loc, mat, bevel=0.02, rot=(0.0, 0.0, 0.0), collect=True):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    o.data.materials.append(mat)
    finish(o, bevel=bevel)
    if collect:
        _PARTS.append(o)
    return o


def cyl(name: str, r1, r2, depth, loc, mat, verts=10, rot=(0.0, 0.0, 0.0), bevel=0.012, collect=True):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    finish(o, bevel=bevel, smooth=True)
    if collect:
        _PARTS.append(o)
    return o


def sphere(name: str, radius, loc, mat, scale=(1.0, 1.0, 1.0), segs=12, rings=8, collect=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    finish(o, bevel=0.0, smooth=True)
    if collect:
        _PARTS.append(o)
    return o


def torus(name: str, major, minor, loc, mat, rot=(0.0, 0.0, 0.0), collect=True):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=12, minor_segments=4, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    finish(o, bevel=0.0, smooth=True)
    if collect:
        _PARTS.append(o)
    return o


def join_parts(name: str, parts, bevel: float = 0.014, origin=(0.0, 0.0, 0.0)):
    """Join every physical part into one mesh, pivot at `origin`, single Bevel + Weighted Normal."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    b = obj.modifiers.new("Bevel", "BEVEL")
    b.width = bevel
    b.segments = 2
    b.limit_method = "ANGLE"
    b.angle_limit = math.radians(30)
    b.use_clamp_overlap = True
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    wn.weight = 60
    obj.select_set(False)
    return obj


def join_asset(name: str, bevel: float = 0.014):
    obj = join_parts(name, list(_PARTS), bevel=bevel)
    _PARTS.clear()
    return obj


def island_base(rock, sand, r: float = 1.6) -> None:
    """Diorama island: wide sandy plateau on a deep tapering rock skirt down to Z = -2."""
    cyl("Island", r * 0.58, r, 1.9, (0, 0, -1.05), rock, verts=12)
    cyl("Sand", r * 0.88, r * 0.80, 0.16, (0, 0, -0.08), sand, verts=12)


def scatter_rocks(rock, r: float, n: int = 3) -> None:
    for i in range(n):
        a = i * (math.tau / n) + 0.55
        d = r * (0.74 + 0.06 * (i % 2))
        sphere(f"Rock_{i}", r * 0.15, (math.sin(a) * d, -math.cos(a) * d, 0.03), rock, scale=(1.0, 0.8, 0.55), segs=6, rings=4)


def tiled_roof(name: str, cx, cy, z, width, depth, rise, mat, tile, tiles: int = 4) -> None:
    """Gable roof of two slabs with raised barrel-tile ridges and a ridge cap."""
    half = depth / 2.0
    ang = math.atan2(rise, half)
    slant = math.hypot(half, rise)
    for s in (-1, 1):
        rot = (-s * ang, 0.0, 0.0)
        y = cy + s * half / 2.0
        zc = z + rise / 2.0
        box(f"{name}_Slab{s}", (width, slant, 0.06), (cx, y, zc), mat, rot=rot)
        for k in range(tiles):
            x = cx - width / 2.0 + width * (k + 0.5) / tiles
            box(f"{name}_Tile{s}_{k}", (width / (tiles + 0.9), slant * 0.98, 0.04), (x, y + s * 0.012, zc + 0.04), tile, rot=rot)
    box(f"{name}_Ridge", (width * 1.02, 0.11, 0.08), (cx, cy, z + rise + 0.02), tile)


def pergola(cx, front_y, width, depth, base_z, top_z, wood, slats: int = 4) -> None:
    """Timber pergola porch: four posts, two beams and overhead slats."""
    x0 = cx - width / 2.0 + 0.05
    x1 = cx + width / 2.0 - 0.05
    y0 = front_y - 0.02
    y1 = front_y - depth
    h = top_z - base_z
    for x in (x0, x1):
        box("PgPost", (0.06, 0.06, h), (x, y1, base_z + h / 2.0), wood)
        box("PgPost", (0.06, 0.06, h), (x, y0, base_z + h / 2.0), wood)
        box("PgBeam", (0.06, depth + 0.10, 0.06), (x, (y0 + y1) / 2.0, top_z + 0.03), wood)
    for k in range(slats):
        y = y0 - depth * (k + 0.5) / slats
        box("PgSlat", (width, 0.06, 0.05), (cx, y, top_z + 0.085), wood)


def export_asset(name: str) -> None:
    blend_path = os.path.join(BLEND_DIR, f"{name}.blend")
    glb_path = os.path.join(GLB_DIR, f"{name}.glb")
    fbx_path = os.path.join(BLEND_DIR, f"{name}.fbx")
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
    try:
        bpy.ops.preferences.addon_enable(module="io_scene_fbx")
    except Exception:
        pass
    bpy.ops.export_scene.fbx(
        filepath=fbx_path,
        use_selection=False,
        object_types={"MESH"},
        apply_scale_options="FBX_SCALE_ALL",
        axis_forward="Z",
        axis_up="Y",
        use_mesh_modifiers=True,
        bake_anim=False,
    )
    print(f"EXPORTED {name}: glb {os.path.getsize(glb_path) / 1024:.1f} KB, fbx {os.path.getsize(fbx_path) / 1024:.1f} KB")


def build_lighthouse() -> None:
    reset_scene()
    white = make_mat("LH_White", (0.96, 0.95, 0.91), roughness=0.72)
    red = make_mat("LH_Red", (0.80, 0.23, 0.18), roughness=0.60)
    stone = make_mat("LH_Stone", (0.42, 0.43, 0.46), roughness=0.90)
    sand = make_mat("LH_Sand", (0.89, 0.81, 0.63), roughness=0.95)
    rail = make_mat("LH_Rail", (0.20, 0.23, 0.27), roughness=0.50, metallic=1.0)
    glow = make_mat("LH_Glow", (1.0, 0.90, 0.58), roughness=0.15, emission=4.0)

    island_base(stone, sand, r=1.75)
    scatter_rocks(stone, 1.75, n=4)

    # Gently tapered five-tier tower (0.72 -> 0.47 radius) with one bold red band
    tiers = [
        (0.72, 0.68, 0.90, 0.45, white),
        (0.68, 0.63, 0.86, 1.33, red),
        (0.63, 0.58, 0.86, 2.19, white),
        (0.58, 0.53, 0.86, 3.05, white),
        (0.53, 0.47, 0.80, 3.88, white),
    ]
    for i, (r1, r2, h, z, m) in enumerate(tiers):
        cyl(f"Tier_{i}", r1, r2, h, (0, 0, z), m, verts=12)

    # Gallery deck, posts and handrail
    cyl("Gallery", 0.60, 0.58, 0.13, (0, 0, 4.34), white, verts=12)
    for i in range(8):
        a = i * math.tau / 8
        box(f"RailPost_{i}", (0.035, 0.035, 0.20), (math.sin(a) * 0.55, -math.cos(a) * 0.55, 4.50), rail)
    torus("Handrail", 0.55, 0.028, (0, 0, 4.60), rail)

    # Red-banded lantern room, conical roof, finial
    cyl("Lantern_Rim", 0.37, 0.37, 0.07, (0, 0, 4.44), red, verts=10)
    cyl("Lantern_Glass", 0.33, 0.33, 0.52, (0, 0, 4.74), glow, verts=10)
    for i in range(4):
        a = i * math.tau / 4 + math.pi / 4
        box(f"Mullion_{i}", (0.035, 0.035, 0.52), (math.sin(a) * 0.32, -math.cos(a) * 0.32, 4.74), rail)
    cyl("Lantern_Roof", 0.48, 0.05, 0.44, (0, 0, 5.22), red, verts=12)
    sphere("Finial", 0.075, (0, 0, 5.50), rail, segs=8, rings=6)

    # Door, step and a lit window on the tapered shaft
    box("Door", (0.26, 0.12, 0.50), (0, -0.70, 0.35), rail)
    box("Step", (0.46, 0.30, 0.12), (0, -0.88, 0.06), stone)
    box("Win", (0.15, 0.10, 0.20), (0, -0.61, 2.05), glow)

    join_asset("lighthouse")
    export_asset("lighthouse")


def build_windmill() -> None:
    reset_scene()
    stucco = make_mat("WM_Stucco", (0.90, 0.86, 0.77), roughness=0.85)
    wood = make_mat("WM_Wood", (0.42, 0.27, 0.16), roughness=0.80)
    roof = make_mat("WM_Roof", (0.34, 0.26, 0.21), roughness=0.78)
    sail = make_mat("WM_Sail", (0.97, 0.94, 0.86), roughness=0.72)
    stone = make_mat("WM_Stone", (0.46, 0.45, 0.42), roughness=0.90)
    sand = make_mat("WM_Sand", (0.87, 0.79, 0.62), roughness=0.95)

    island_base(stone, sand, r=1.7)
    scatter_rocks(stone, 1.7, n=3)

    cyl("Tower", 0.80, 0.48, 3.30, (0, 0, 1.65), stucco, verts=12)
    cyl("Belt", 0.665, 0.635, 0.10, (0, 0, 2.28), wood, verts=12)
    cyl("Cap", 0.60, 0.10, 0.80, (0, 0, 3.60), roof, verts=12)
    box("Door", (0.32, 0.14, 0.62), (0, -0.74, 0.41), wood)
    box("Step", (0.48, 0.28, 0.12), (0, -0.90, 0.06), stone)
    box("Win", (0.20, 0.10, 0.26), (0, -0.63, 1.72), wood)
    box("Tail", (0.07, 0.07, 1.10), (0, 0.60, 3.30), wood, rot=(0.30, 0, 0))

    # Separate Blades object, pivot exactly at hub (0, -0.58, 2.75) so Three.js spins it cleanly.
    hub_pos = (0.0, -0.58, 2.75)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.15, depth=0.20, location=hub_pos, rotation=(math.pi / 2, 0, 0))
    hub = bpy.context.active_object
    hub.name = "Blades"
    hub.data.materials.append(wood)
    finish(hub, bevel=0.01, smooth=True)
    parts = [hub]

    for i in range(4):
        ang = i * math.pi / 2
        dx, dz = math.sin(ang), math.cos(ang)
        # timber spar
        parts.append(box(f"Spar_{i}", (0.07, 0.06, 1.92), (hub_pos[0] + dx * 0.96, hub_pos[1] - 0.02, hub_pos[2] + dz * 0.96), wood, rot=(0, ang, 0), collect=False))
        # sail cloth offset from the spar
        parts.append(box(f"Sail_{i}", (0.34, 0.025, 1.44), (hub_pos[0] + dx * 1.06 + dz * 0.19, hub_pos[1] - 0.07, hub_pos[2] + dz * 1.06 - dx * 0.19), sail, rot=(0, ang, 0), collect=False))
        # timber lattice cross-bars holding the cloth
        for j, d in enumerate((0.60, 1.26)):
            parts.append(box(f"Brace_{i}_{j}", (0.42, 0.05, 0.045), (hub_pos[0] + dx * d + dz * 0.19, hub_pos[1] - 0.04, hub_pos[2] + dz * d - dx * 0.19), wood, rot=(0, ang, 0), collect=False))
        # spar tip
        parts.append(box(f"Tip_{i}", (0.10, 0.05, 0.14), (hub_pos[0] + dx * 1.86, hub_pos[1] - 0.02, hub_pos[2] + dz * 1.86), wood, rot=(0, ang, 0), collect=False))

    join_parts("Blades", parts, bevel=0.006, origin=hub_pos)
    export_asset("windmill")


def build_house_dome() -> None:
    reset_scene()
    wall = make_mat("HD_Wall", (0.97, 0.96, 0.92), roughness=0.82)
    blue = make_mat("HD_Blue", (0.14, 0.42, 0.76), roughness=0.42)
    win = make_mat("HD_Win", (1.0, 0.87, 0.55), roughness=0.30, emission=0.45)
    trim = make_mat("HD_Trim", (0.87, 0.85, 0.80), roughness=0.88)
    tile = make_mat("HD_Tile", (0.76, 0.36, 0.26), roughness=0.78)
    stone = make_mat("HD_Stone", (0.48, 0.47, 0.44), roughness=0.92)
    sand = make_mat("HD_Sand", (0.90, 0.82, 0.64), roughness=0.95)
    wood = make_mat("HD_Wood", (0.45, 0.30, 0.19), roughness=0.84)

    island_base(stone, sand, r=1.45)
    scatter_rocks(stone, 1.45, n=3)

    # Whitewashed cube with cornice, drum and blue dome
    box("Terrace", (1.90, 1.80, 0.12), (0, -0.10, 0.06), trim)
    box("Body", (1.12, 0.92, 0.88), (0, 0, 0.56), wall)
    box("Cornice", (1.20, 1.00, 0.08), (0, 0, 1.04), wall)
    cyl("Drum", 0.40, 0.38, 0.20, (0, 0, 1.14), wall, verts=12)
    sphere("Dome", 0.44, (0, 0, 1.22), blue, scale=(1.0, 1.0, 0.94), segs=12, rings=8)
    cyl("DomeFinial", 0.05, 0.03, 0.14, (0, 0, 1.66), blue, verts=8)
    box("Chimney", (0.14, 0.14, 0.34), (-0.34, 0.26, 1.12), trim)

    # Side wing capped by a tiled ridged roof
    box("Wing", (0.56, 0.64, 0.60), (0.76, -0.06, 0.42), wall)
    tiled_roof("WingRoof", 0.76, -0.06, 0.72, 0.70, 0.78, 0.24, tile, tile, tiles=3)

    # Timber pergola porch over the front terrace
    pergola(0.0, -0.46, 1.10, 0.50, 0.12, 0.92, wood, slats=4)

    # Door, glowing windows and blue shutters
    box("Door", (0.24, 0.08, 0.44), (-0.30, -0.47, 0.34), blue)
    box("Win", (0.24, 0.08, 0.26), (0.26, -0.47, 0.66), win)
    box("ShutterL", (0.11, 0.06, 0.28), (0.08, -0.47, 0.66), blue)
    box("ShutterR", (0.11, 0.06, 0.28), (0.44, -0.47, 0.66), blue)
    box("WinWing", (0.20, 0.08, 0.24), (0.76, -0.39, 0.46), win)
    box("WingShutterL", (0.10, 0.06, 0.26), (0.60, -0.39, 0.46), blue)
    box("WingShutterR", (0.10, 0.06, 0.26), (0.92, -0.39, 0.46), blue)

    join_asset("house_dome")
    export_asset("house_dome")


def build_house_cottage() -> None:
    reset_scene()
    wall = make_mat("HC_Wall", (0.95, 0.92, 0.84), roughness=0.84)
    roof = make_mat("HC_Roof", (0.74, 0.34, 0.24), roughness=0.78)
    tile = make_mat("HC_Tile", (0.86, 0.46, 0.30), roughness=0.74)
    wood = make_mat("HC_Wood", (0.40, 0.26, 0.16), roughness=0.86)
    win = make_mat("HC_Win", (1.0, 0.87, 0.55), roughness=0.30, emission=0.45)
    bloom = make_mat("HC_Bloom", (0.86, 0.20, 0.52), roughness=0.70)
    stone = make_mat("HC_Stone", (0.49, 0.47, 0.43), roughness=0.92)
    sand = make_mat("HC_Sand", (0.90, 0.82, 0.64), roughness=0.95)

    island_base(stone, sand, r=1.45)
    scatter_rocks(stone, 1.45, n=3)

    # Stone terrace, stucco body and wide tiled ridged roof with chimney
    box("Terrace", (1.80, 1.80, 0.12), (0, -0.12, 0.06), stone)
    box("Body", (1.14, 0.94, 0.86), (0, 0, 0.55), wall)
    tiled_roof("Roof", 0.0, 0.0, 0.98, 1.34, 1.14, 0.40, roof, tile, tiles=4)
    box("Chimney", (0.18, 0.18, 0.44), (0.34, 0.22, 1.32), wall)
    box("ChimneyCap", (0.24, 0.24, 0.06), (0.34, 0.22, 1.56), tile)

    # Timber pergola porch
    pergola(0.0, -0.47, 1.08, 0.52, 0.12, 0.80, wood, slats=4)

    # Door, window with terracotta shutters, side window
    box("Door", (0.26, 0.08, 0.44), (-0.24, -0.48, 0.34), wood)
    box("Win", (0.26, 0.08, 0.26), (0.24, -0.48, 0.62), win)
    box("ShutterL", (0.12, 0.06, 0.28), (0.04, -0.48, 0.62), tile)
    box("ShutterR", (0.12, 0.06, 0.28), (0.44, -0.48, 0.62), tile)
    box("WinSide", (0.06, 0.22, 0.24), (0.58, -0.06, 0.62), win)

    # Bougainvillea tumbling over the porch corner and terrace
    for i, (x, y, z, s) in enumerate((
        (-0.54, -0.50, 0.88, 0.20),
        (-0.62, -0.32, 0.64, 0.17),
        (-0.50, -0.64, 1.00, 0.15),
        (-0.68, -0.14, 0.96, 0.13),
        (-0.62, -0.90, 0.28, 0.15),
    )):
        sphere(f"Bloom_{i}", s, (x, y, z), bloom, scale=(1.0, 0.75, 0.85), segs=7, rings=5)

    join_asset("house_cottage")
    export_asset("house_cottage")


def build_observatory() -> None:
    reset_scene()
    white = make_mat("OB_White", (0.96, 0.96, 0.94), roughness=0.60)
    slate = make_mat("OB_Slate", (0.62, 0.66, 0.70), roughness=0.82)
    dark = make_mat("OB_Dark", (0.14, 0.19, 0.26), roughness=0.42)
    brass = make_mat("OB_Brass", (0.86, 0.68, 0.30), roughness=0.30, metallic=1.0)
    stone = make_mat("OB_Stone", (0.47, 0.47, 0.46), roughness=0.92)
    sand = make_mat("OB_Sand", (0.90, 0.82, 0.64), roughness=0.95)

    island_base(stone, sand, r=1.95)
    scatter_rocks(stone, 1.95, n=4)

    # Stone plinth, round slate base, white cornice, drum and dome
    cyl("Plinth", 1.45, 1.38, 0.52, (0, 0, 0.26), stone, verts=14)
    cyl("Base", 1.28, 1.20, 1.10, (0, 0, 1.07), slate, verts=14)
    cyl("Cornice", 1.30, 1.24, 0.10, (0, 0, 1.66), white, verts=14)
    cyl("Drum", 1.10, 1.06, 0.22, (0, 0, 1.82), white, verts=14)
    sphere("Dome", 1.02, (0, 0, 1.90), white, scale=(1.0, 1.0, 0.92), segs=16, rings=10)
    sphere("DomeFinial", 0.07, (0, 0, 2.86), brass, segs=8, rings=6)

    # Telescope slit through the dome, with two opened shutter leaves
    box("Slit", (0.30, 1.70, 0.86), (0, -0.28, 2.12), dark, rot=(-0.30, 0, 0))
    box("ShutterL", (0.05, 1.46, 0.60), (-0.28, -0.62, 2.24), white, rot=(-0.30, 0, 0.55))
    box("ShutterR", (0.05, 1.46, 0.60), (0.28, -0.62, 2.24), white, rot=(-0.30, 0, -0.55))

    # Brass refractor poking out of the slit
    cyl("Scope", 0.13, 0.09, 1.30, (0, -0.92, 2.16), brass, verts=10, rot=(1.02, 0, 0))
    cyl("ScopeRing", 0.165, 0.165, 0.08, (0, -0.72, 1.94), brass, verts=10, rot=(1.02, 0, 0))

    # Arched entry door, stoop
    box("Door", (0.34, 0.10, 0.56), (0, -1.26, 0.80), dark)
    box("DoorFrame", (0.46, 0.07, 0.66), (0, -1.24, 0.85), white)
    box("Stoop", (0.60, 0.34, 0.14), (0, -1.28, 0.59), stone)

    join_asset("observatory")
    export_asset("observatory")


def build_pyramid() -> None:
    reset_scene()
    sand = make_mat("PY_Sand", (0.80, 0.69, 0.50), roughness=0.90)
    trim = make_mat("PY_Trim", (0.66, 0.56, 0.39), roughness=0.92)
    dark = make_mat("PY_Dark", (0.30, 0.26, 0.21), roughness=0.85)
    rock = make_mat("PY_Rock", (0.55, 0.50, 0.43), roughness=0.94)
    gold = make_mat("PY_Gold", (0.88, 0.70, 0.34), roughness=0.35, metallic=1.0)

    island_base(rock, sand, r=2.75)
    scatter_rocks(rock, 2.75, n=5)

    # Four stepped tiers with alternating stone courses
    tiers = [(3.60, 0.10, 0.66), (2.90, 0.76, 0.66), (2.20, 1.42, 0.66), (1.50, 2.08, 0.66)]
    for i, (s, z, h) in enumerate(tiers):
        box(f"Tier_{i}", (s, s, h), (0, 0, z + h / 2), trim if i % 2 else sand)

    # Top sanctuary with dark doorway and gilded cap
    box("Shrine", (0.90, 0.90, 0.52), (0, 0, 3.00), trim)
    box("ShrineDoor", (0.26, 0.06, 0.34), (0, -0.46, 2.90), dark)
    box("ShrineCap", (1.02, 1.02, 0.08), (0, 0, 3.30), gold)

    # Stepped stairway climbing the -Y face to the shrine
    faces = (1.80, 1.80, 1.45, 1.45, 1.10, 1.10, 0.75, 0.75)
    for k in range(8):
        fy = -(faces[k] + 0.26)
        box(f"Stair_{k}", (0.68, 0.95, 0.33), (0, fy + 0.475, 0.265 + k * 0.33), trim)

    join_asset("pyramid", bevel=0.018)
    export_asset("pyramid")


def build_palm() -> None:
    import bmesh
    reset_scene()
    trunk_mat = make_mat("PM_Trunk", (0.58, 0.42, 0.27), roughness=0.88)
    trunk_ring_mat = make_mat("PM_TrunkRing", (0.45, 0.31, 0.19), roughness=0.92)
    leaf_mat = make_mat("PM_Leaf", (0.24, 0.62, 0.26), roughness=0.74)
    leaf_tip_mat = make_mat("PM_LeafTip", (0.38, 0.75, 0.30), roughness=0.70)
    crown_mat = make_mat("PM_Crown", (0.20, 0.48, 0.22), roughness=0.80)
    nut_mat = make_mat("PM_Nut", (0.38, 0.26, 0.13), roughness=0.84)

    # Smooth curved ringed coconut-palm trunk anchored deep (z = -0.35) with NO floating dish base
    spine = [
        (0.0, 0.00, -0.35, 0.23),
        (0.0, 0.00, 0.05, 0.19),
        (0.0, -0.04, 0.62, 0.155),
        (0.0, -0.14, 1.24, 0.132),
        (0.0, -0.30, 1.88, 0.112),
        (0.0, -0.50, 2.46, 0.094),
        (0.0, -0.66, 2.86, 0.078),
    ]
    bm = bmesh.new()
    segs = 8
    rings = []
    for i, (cx, cy, cz, rad) in enumerate(spine):
        if i == 0:
            ty, tz = spine[1][1] - cy, spine[1][2] - cz
        elif i == len(spine) - 1:
            ty, tz = cy - spine[i - 1][1], cz - spine[i - 1][2]
        else:
            ty, tz = spine[i + 1][1] - spine[i - 1][1], spine[i + 1][2] - spine[i - 1][2]
        tlen = math.hypot(ty, tz) or 1.0
        ty, tz = ty / tlen, tz / tlen
        ny, nz = tz, -ty  # perpendicular in YZ plane
        ring_verts = []
        for s in range(segs):
            a = s * math.tau / segs
            ca, sa = math.cos(a), math.sin(a)
            vx = cx + ca * rad
            vy = cy + sa * ny * rad
            vz = cz + sa * nz * rad
            ring_verts.append(bm.verts.new((vx, vy, vz)))
        rings.append(ring_verts)

    for i in range(len(rings) - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            f = bm.faces.new((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))
            f.material_index = 1 if i % 2 == 1 else 0
    bm.faces.new(rings[0][::-1]).material_index = 0
    bm.faces.new(rings[-1]).material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    trunk_mesh = bpy.data.meshes.new("PalmTrunk")
    bm.to_mesh(trunk_mesh)
    bm.free()
    trunk_obj = bpy.data.objects.new("PalmTrunk", trunk_mesh)
    bpy.context.collection.objects.link(trunk_obj)
    trunk_obj.data.materials.append(trunk_mat)
    trunk_obj.data.materials.append(trunk_ring_mat)
    finish(trunk_obj, smooth=True)
    _PARTS.append(trunk_obj)

    # Crown hub firmly seated over trunk apex (all fronds sprout directly from inside this hub!)
    crown = (0.0, -0.66, 2.86)
    sphere("CrownHub", 0.14, crown, crown_mat, scale=(1.0, 1.0, 0.9), segs=8, rings=6)

    # Build connected arched V-folded feather palm fronds via bmesh (zero detached planks!)
    def add_frond(name: str, ang: float, length: float, rise: float, droop: float, max_w: float, mat, pitch_offset: float = 0.0) -> None:
        fbm = bmesh.new()
        steps = 6
        dx, dy = math.cos(ang), math.sin(ang)
        sx, sy = -dy, dx  # sideways across frond blade
        rows = []
        for k in range(steps + 1):
            t = k / steps
            r = -0.05 + length * t  # start slightly INSIDE crown hub so zero gap can ever appear!
            z_arch = math.sin(t * math.pi * 0.68) * rise - (t ** 2.1) * droop + t * pitch_offset
            # Natural blade taper: narrow stalk -> broad sweeping mid-blade -> graceful pointed tip
            if t < 0.12:
                w = 0.04 + (t / 0.12) * max_w * 0.55
            else:
                w = max_w * math.sin(math.pow((t - 0.04) / 0.96, 0.62) * math.pi)
            w = max(w, 0.015 if k < steps else 0.0)
            fold = w * 0.34  # V-crease droop at leaflet edges
            cx = crown[0] + dx * r
            cy = crown[1] + dy * r
            cz = crown[2] + z_arch
            if k == steps:
                tip = fbm.verts.new((cx, cy, cz))
                rows.append((tip,))
            else:
                left = fbm.verts.new((cx + sx * w, cy + sy * w, cz - fold))
                mid = fbm.verts.new((cx, cy, cz + fold * 0.25))
                right = fbm.verts.new((cx - sx * w, cy - sy * w, cz - fold))
                rows.append((left, mid, right))
        for k in range(steps):
            if k == steps - 1:
                l0, m0, r0 = rows[k]
                (tip,) = rows[k + 1]
                fbm.faces.new((l0, m0, tip))
                fbm.faces.new((m0, r0, tip))
            else:
                l0, m0, r0 = rows[k]
                l1, m1, r1 = rows[k + 1]
                fbm.faces.new((l0, m0, m1, l1))
                fbm.faces.new((m0, r0, r1, m1))
        # Subtle underside thickness via duplicate flipped slight offset so backfaces read plush from below
        thick = 0.025
        orig_verts = list(fbm.verts)
        orig_map = {v: fbm.verts.new((v.co.x, v.co.y, v.co.z - thick)) for v in orig_verts}
        top_faces = list(fbm.faces)
        for f in top_faces:
            fbm.faces.new([orig_map[v] for v in reversed(f.verts)])
        bmesh.ops.recalc_face_normals(fbm, faces=fbm.faces)
        fmesh = bpy.data.meshes.new(name)
        fbm.to_mesh(fmesh)
        fbm.free()
        fobj = bpy.data.objects.new(name, fmesh)
        bpy.context.collection.objects.link(fobj)
        fobj.data.materials.append(mat)
        finish(fobj, smooth=True)
        _PARTS.append(fobj)

    # 6 lush outer sweeping fronds
    for i in range(6):
        ang = i * math.tau / 6 + (0.14 if i % 2 == 0 else -0.10)
        ln = 1.48 + (i % 3) * 0.14
        add_frond(f"FrondOuter_{i}", ang, ln, 0.56, 1.02 + (i % 2) * 0.16, 0.25, leaf_mat)

    # 4 buoyant upper inner fronds offsetting between outer fronds
    for i in range(4):
        ang = i * math.tau / 4 + math.tau / 8
        add_frond(f"FrondInner_{i}", ang, 1.12, 0.68, 0.42, 0.21, leaf_tip_mat, pitch_offset=0.22)

    # 4 coconuts nestled tightly under the crownshaft
    for i in range(4):
        a = i * math.tau / 4 + 0.35
        sphere(
            f"Coconut_{i}",
            0.095,
            (crown[0] + math.cos(a) * 0.13, crown[1] + math.sin(a) * 0.13, crown[2] - 0.11),
            nut_mat,
            segs=8,
            rings=6,
        )

    join_asset("palm", bevel=0.008)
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
