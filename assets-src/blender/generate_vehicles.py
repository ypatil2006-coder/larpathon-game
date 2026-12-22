"""
Generate stylized low-poly hero vehicles in Blender 5.3.1 for Larpathon.

Exports:
  - assets-src/blender/biplane.blend / .fbx  -> public/models/biplane.glb
  - assets-src/blender/boat.blend    / .fbx  -> public/models/boat.glb
  - artifacts/blender/{biplane,boat}_preview.png

Scale (matches src/world/ratios.ts at GLOBE_RADIUS = 60, Three.js +Y up, +Z forward):
  - biplane: wingspan = 2.10, forward = +Z
  - boat:    length   = 1.74, waterline at Y = 0, forward = +Z

Run:
  blender --background --python assets-src/blender/generate_vehicles.py
  blender --background --python assets-src/blender/build_carpet.py  # separate woven carpet
"""

from __future__ import annotations

import math
import os
import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_DIR = os.path.join(ROOT, "assets-src", "blender")
GLB_DIR = os.path.join(ROOT, "public", "models")
PREVIEW_DIR = os.path.join(ROOT, "artifacts", "blender")
os.makedirs(BLEND_DIR, exist_ok=True)
os.makedirs(GLB_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgb: tuple[float, float, float], roughness: float = 0.65, metallic: float = 0.0, emission: float = 0.0) -> bpy.types.Material:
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


def finalize_mesh(obj: bpy.types.Object, bevel_width: float = 0.014, segments: int = 2) -> None:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel_width > 0:
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_width
        bev.segments = segments
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32)
    bpy.ops.object.shade_smooth()
    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.keep_sharp = True
    obj.select_set(False)


def add_box(name: str, size: tuple[float, float, float], loc: tuple[float, float, float], mat: bpy.types.Material, bevel: float = 0.016, rot: tuple[float, float, float] = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(mat)
    finalize_mesh(obj, bevel_width=bevel)
    return obj


def add_cyl(name: str, radius: float, depth: float, loc: tuple[float, float, float], mat: bpy.types.Material, verts: int = 12, rot: tuple[float, float, float] = (0.0, 0.0, 0.0), bevel: float = 0.008) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    finalize_mesh(obj, bevel_width=bevel, segments=1)
    return obj


def add_cone(name: str, r1: float, r2: float, depth: float, loc: tuple[float, float, float], mat: bpy.types.Material, verts: int = 12, rot: tuple[float, float, float] = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    finalize_mesh(obj, bevel_width=0.008, segments=1)
    return obj


def add_sphere(name: str, radius: float, loc: tuple[float, float, float], mat: bpy.types.Material, scale: tuple[float, float, float] = (1.0, 1.0, 1.0), segs: int = 14, rings: int = 10) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    finalize_mesh(obj, bevel_width=0.0)
    return obj


def build_biplane() -> None:
    """
    Blender coordinates: +X right, -Y forward (exported with export_yup=True -> +Z forward in Three.js!), +Z up.
    Wait: Blender glTF exporter maps Blender (X, Y, Z) -> glTF/Three.js (X, Z, -Y).
    So modeling FORWARD along Blender -Y makes FORWARD = +Z in Three.js!
    """
    reset_scene()
    cream = make_mat("Plane_Cream", (0.95, 0.91, 0.78), roughness=0.52)
    vermilion = make_mat("Plane_Vermilion", (0.87, 0.048, 0.013), roughness=0.42)
    coral = make_mat("Plane_Ochre", (1.0, 0.48, 0.045), roughness=0.42)
    wood = make_mat("Plane_Wood", (0.45, 0.27, 0.14), roughness=0.78)
    metal = make_mat("Plane_Metal", (0.76, 0.78, 0.82), roughness=0.28, metallic=1.0)
    rubber = make_mat("Plane_Tire", (0.08, 0.08, 0.10), roughness=0.88)
    glass = make_mat("Plane_Glass", (0.55, 0.88, 0.98), roughness=0.14)
    scarf = make_mat("Plane_Scarf", (0.18, 0.85, 0.92), roughness=0.65, emission=0.45)

    # Tapered fuselage (wide rounded nose -> slim tail)
    add_cone("Fuselage_Front", 0.19, 0.21, 0.74, (0.0, -0.10, 0.0), vermilion, verts=12, rot=(math.pi / 2, 0.0, 0.0))
    add_cone("Fuselage_Tail", 0.085, 0.19, 0.78, (0.0, 0.58, 0.02), vermilion, verts=12, rot=(math.pi / 2, 0.0, 0.0))
    # Coral engine cowl nose ring
    add_cone("Engine_Cowl", 0.175, 0.20, 0.22, (0.0, -0.52, 0.0), coral, verts=14, rot=(math.pi / 2, 0.0, 0.0))
    add_cyl("Spinner", 0.075, 0.12, (0.0, -0.66, 0.0), metal, verts=12, rot=(math.pi / 2, 0.0, 0.0))

    # Top wing (exact wingspan 2.10) + leading accent trim
    add_box("Wing_Top", (2.10, 0.34, 0.055), (0.0, -0.14, 0.29), vermilion, bevel=0.022)
    add_box("Wing_Top_Stripe", (2.11, 0.08, 0.06), (0.0, -0.24, 0.29), coral, bevel=0.01)
    # Bottom wing (slightly narrower, overlapping fuselage cleanly)
    add_box("Wing_Bottom", (1.66, 0.30, 0.05), (0.0, -0.10, -0.09), vermilion, bevel=0.02)
    # Contrasting tips and postal roundels on the upper wing.
    for side in (-1, 1):
        add_box("TipBand", (0.07, 0.338, 0.058), (side * 0.96, -0.14, 0.29), cream, bevel=0.004)
        add_box("LowerBand", (0.07, 0.294, 0.053), (side * 0.74, -0.10, -0.09), cream, bevel=0.004)
        for radius, z, paint in [(0.109, 0.317, cream), (0.067, 0.321, vermilion), (0.032, 0.325, coral)]:
            add_cyl("Roundel", radius, 0.006, (side * 0.76, -0.105, z), paint, verts=20, bevel=0)
        add_box("Chevron", (0.07, 0.263, 0.058), (side * 0.39, -0.102, 0.29), cream, bevel=0.003, rot=(0, 0, side * 0.38))

    # Wing struts (4 outer + 2 cabane center struts, deeply overlapping)
    for sx in (-0.64, 0.64):
        for sy in (-0.20, -0.04):
            add_cyl(f"Strut_{sx}_{sy}", 0.017, 0.42, (sx, sy, 0.10), wood, verts=6, bevel=0.0)
    for sx in (-0.16, 0.16):
        add_cyl(f"Cabane_{sx}", 0.015, 0.24, (sx, -0.12, 0.15), wood, verts=6, bevel=0.0)

    # Tailplane & vertical fin
    add_box("Tail_H", (0.76, 0.22, 0.042), (0.0, 0.84, 0.06), vermilion, bevel=0.014)
    add_box("Tail_H_Trim", (0.76, 0.06, 0.046), (0.0, 0.91, 0.06), coral, bevel=0.008)
    add_box("Tail_V", (0.045, 0.24, 0.34), (0.0, 0.84, 0.21), cream, bevel=0.014)
    add_box("Tail_V_Trim", (0.05, 0.07, 0.34), (0.0, 0.92, 0.21), coral, bevel=0.008)
    for z in (0.175, 0.30):
        add_box("RudderStripe", (0.049, 0.168, 0.051), (0, 0.807, z), vermilion, bevel=0.004)
    for side in (-1, 1):
        add_box("StabilizerBand", (0.055, 0.21, 0.045), (0.29 * side, 0.84, 0.06), cream, bevel=0.004)

    # Cockpit windshield + pilot head + scarf
    add_box("Windshield", (0.20, 0.04, 0.12), (0.0, 0.04, 0.22), glass, bevel=0.008, rot=(-0.45, 0.0, 0.0))
    add_sphere("Pilot_Head", 0.095, (0.0, 0.18, 0.22), wood, segs=10, rings=8)
    add_sphere("Pilot_Goggles", 0.068, (0.0, 0.12, 0.24), metal, scale=(1.2, 0.55, 0.45), segs=10, rings=6)
    add_box("Pilot_Scarf", (0.085, 0.44, 0.025), (0.03, 0.41, 0.21), scarf, bevel=0.008, rot=(0.08, 0.0, -0.14))
    add_sphere("LeatherHelmet", 0.101, (0.0, 0.18, 0.254), rubber, scale=(1.0, 1.0, 0.78))
    for side in (-1, 1):
        add_sphere("EarPad", 0.046, (side * 0.092, 0.179, 0.241), wood, scale=(0.48, 1, 1))
    add_box("ScarfTail", (0.053, 0.35, 0.018), (-0.045, 0.35, 0.22), scarf, bevel=0.007, rot=(0.18, 0, 0.25))

    # Landing gear struts + rubber tires + axle
    add_cyl("Gear_Axle", 0.016, 0.56, (0.0, -0.22, -0.32), metal, verts=8, rot=(0.0, math.pi / 2, 0.0), bevel=0.0)
    for sx in (-0.27, 0.27):
        add_cyl(f"Gear_Leg_{sx}", 0.018, 0.26, (sx * 0.72, -0.20, -0.21), wood, verts=6, rot=(0.1, sx * 0.55, 0.0), bevel=0.0)
        add_cyl(f"Wheel_{sx}", 0.105, 0.065, (sx, -0.22, -0.32), rubber, verts=12, rot=(0.0, math.pi / 2, 0.0), bevel=0.012)
        add_cyl(f"Hub_{sx}", 0.048, 0.072, (sx, -0.22, -0.32), metal, verts=8, rot=(0.0, math.pi / 2, 0.0), bevel=0.004)
    # Tail skid
    add_cyl("Tail_Wheel", 0.042, 0.03, (0.0, 0.86, -0.09), rubber, verts=8, rot=(0.0, math.pi / 2, 0.0), bevel=0.004)

    # Named Propeller parented around pivot (0, -0.64, 0) so Three.js rotates it cleanly!
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.64, 0.0))
    prop = bpy.context.active_object
    prop.name = "Propeller"
    prop.scale = (0.72, 0.025, 0.068)
    prop.data.materials.append(wood)
    finalize_mesh(prop, bevel_width=0.008)

    export_vehicle("biplane")


def build_boat() -> None:
    """Teal fishing trawler: length 1.74 along forward (-Y in Blender -> +Z in Three.js), waterline Z = 0."""
    reset_scene()
    teal = make_mat("Boat_HullTeal", (0.05, 0.42, 0.46), roughness=0.58)
    cream = make_mat("Boat_Cream", (0.95, 0.90, 0.76), roughness=0.52)
    wood = make_mat("Boat_Timber", (0.52, 0.34, 0.18), roughness=0.80)
    copper = make_mat("Boat_Copper", (0.72, 0.35, 0.16), roughness=0.35, metallic=1.0)
    window = make_mat("Boat_Window", (0.16, 0.26, 0.36), roughness=0.18)
    metal = make_mat("Boat_Metal", (0.78, 0.72, 0.42), roughness=0.32, metallic=1.0)
    rope = make_mat("Boat_Rope", (0.80, 0.68, 0.46), roughness=0.85)
    ring_red = make_mat("Boat_LifeRing", (0.92, 0.25, 0.18), roughness=0.55)
    lantern_glow = make_mat("Boat_Lantern", (1.0, 0.88, 0.46), roughness=0.25, emission=2.2)

    # Sculpted curved hull with bmesh for a proper boat silhouette (pointed bow at -Y, rounded stern at +Y)
    mesh = bpy.data.meshes.new("HullMesh")
    obj = bpy.data.objects.new("Boat_Hull", mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    # Cross-section stations along Y: (-0.87 bow -> +0.87 stern), (half_beam_top, half_beam_bot, z_bot, z_top)
    stations = [
        (-0.87, 0.03, 0.01, 0.04, 0.28),
        (-0.56, 0.34, 0.20, -0.06, 0.24),
        (-0.15, 0.44, 0.30, -0.08, 0.20),
        (0.35, 0.43, 0.30, -0.08, 0.19),
        (0.74, 0.35, 0.23, -0.06, 0.21),
        (0.87, 0.24, 0.15, -0.03, 0.22),
    ]
    rings = []
    for y, wt, wb, zb, zt in stations:
        v0 = bm.verts.new((-wt, y, zt))
        v1 = bm.verts.new((wt, y, zt))
        v2 = bm.verts.new((wb, y, zb))
        v3 = bm.verts.new((-wb, y, zb))
        rings.append((v0, v1, v2, v3))
    for i in range(len(rings) - 1):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[i + 1]
        bm.faces.new((a0, a1, b1, b0))  # deck
        bm.faces.new((a1, a2, b2, b1))  # starboard
        bm.faces.new((a2, a3, b3, b2))  # bottom
        bm.faces.new((a3, a0, b0, b3))  # port
    bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.data.materials.append(teal)
    finalize_mesh(obj, bevel_width=0.018)

    # Cream gunwale trim + timber plank deck
    add_box("Trim_Left", (0.055, 0.98, 0.055), (-0.40, 0.08, 0.22), cream, bevel=0.01)
    add_box("Trim_Right", (0.055, 0.98, 0.055), (0.40, 0.08, 0.22), cream, bevel=0.01)
    add_box("Deck_Wood", (0.64, 1.12, 0.045), (0.0, 0.14, 0.20), wood, bevel=0.01)
    for sy in (-0.34, -0.20, -0.06, 0.54, 0.64):
        add_box(f"Deck_Plank_{sy}", (0.60, 0.10, 0.022), (0.0, sy, 0.235), wood, bevel=0.005)

    # Cream bow railing following the hull edge
    for sx in (-1.0, 1.0):
        for bx, by in ((0.38, -0.34), (0.34, -0.55), (0.16, -0.74)):
            add_cyl(f"Rail_Post_{sx}_{by}", 0.013, 0.30, (sx * bx, by, 0.37), cream, verts=6, bevel=0.0)
        add_box(f"Rail_BowA_{sx}", (0.022, 0.24, 0.022), (sx * 0.36, -0.445, 0.51), cream, bevel=0.004, rot=(0.0, 0.0, -sx * 0.19))
        add_box(f"Rail_BowB_{sx}", (0.022, 0.28, 0.022), (sx * 0.25, -0.645, 0.50), cream, bevel=0.004, rot=(0.0, 0.0, -sx * 0.76))

    # Cozy wheelhouse cabin with copper roof and chimney
    add_box("Cabin_Base", (0.50, 0.48, 0.42), (0.0, 0.22, 0.39), cream, bevel=0.018)
    add_box("Cabin_TrimBand", (0.52, 0.50, 0.035), (0.0, 0.22, 0.595), cream, bevel=0.008)
    add_box("Cabin_Roof", (0.58, 0.56, 0.075), (0.0, 0.22, 0.62), copper, bevel=0.02)
    add_box("Cabin_RoofRidge", (0.10, 0.60, 0.035), (0.0, 0.22, 0.675), copper, bevel=0.012)
    add_box("Cabin_Chimney", (0.075, 0.075, 0.20), (0.16, 0.34, 0.71), copper, bevel=0.01)
    add_box("Window_Front", (0.34, 0.05, 0.16), (0.0, -0.02, 0.44), window, bevel=0.008)
    add_box("Window_Left", (0.05, 0.24, 0.15), (-0.25, 0.22, 0.44), window, bevel=0.008)
    add_box("Window_Right", (0.05, 0.24, 0.15), (0.25, 0.22, 0.44), window, bevel=0.008)

    # Mast + yardarm + bow brass lantern
    add_cyl("Mast", 0.03, 0.92, (0.0, -0.18, 0.62), wood, verts=8, bevel=0.004)
    add_cyl("Yardarm", 0.02, 0.48, (0.0, -0.22, 0.94), wood, verts=6, rot=(0.0, math.pi / 2, 0.0), bevel=0.004)
    add_cyl("Lantern_Cap", 0.055, 0.04, (0.0, -0.68, 0.50), metal, verts=8, bevel=0.004)
    add_cyl("Lantern_Pole", 0.018, 0.36, (0.0, -0.62, 0.34), wood, verts=6, rot=(0.35, 0.0, 0.0), bevel=0.0)
    add_sphere("Lantern_Bulb", 0.068, (0.0, -0.68, 0.43), lantern_glow, segs=10, rings=8)

    # Angled fishing rod peeking forward off starboard bow (clear of lantern)
    add_cyl("Fishing_Rod", 0.014, 0.92, (0.30, -0.58, 0.44), wood, verts=6, rot=(1.02, 0.0, -0.34), bevel=0.0)
    # Cream stern rail, life rings visible astern, and mooring rope coils on plank deck
    for sx in (-0.30, 0.30):
        add_cyl(f"Rail_SternPost_{sx}", 0.013, 0.30, (sx, 0.80, 0.35), cream, verts=6, bevel=0.0)
    add_cyl("Rail_SternTop", 0.016, 0.60, (0.0, 0.80, 0.49), cream, verts=6, rot=(0.0, math.pi / 2, 0.0), bevel=0.0)
    for sx in (-0.20, 0.20):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.024, location=(sx, 0.78, 0.37), rotation=(math.pi / 2, 0.0, 0.0))
        ring = bpy.context.active_object
        ring.name = f"LifeRing_{'Port' if sx < 0 else 'Stbd'}"
        ring.data.materials.append(ring_red)
        finalize_mesh(ring, bevel_width=0.0)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.072, minor_radius=0.018, location=(sx, 0.58, 0.260))
        coil = bpy.context.active_object
        coil.name = f"Mooring_Rope_{'Port' if sx < 0 else 'Stbd'}"
        coil.data.materials.append(rope)
        finalize_mesh(coil, bevel_width=0.0)
        add_cyl(f"Mooring_Cleat_{sx}", 0.022, 0.09, (sx, 0.72, 0.25), metal, verts=8, bevel=0.004)
        add_cyl(f"Mooring_Line_{sx}", 0.014, 0.12, (sx, 0.68, 0.244), rope, verts=6, rot=(math.pi / 2, 0.0, 0.0), bevel=0.0)

    export_vehicle("boat")


def build_carpet() -> None:
    """Flying carpet: length 1.62 along forward (-Y in Blender -> +Z in Three.js), deck Z = 0."""
    reset_scene()
    purple = make_mat("Carpet_Purple", (0.44, 0.22, 0.72), roughness=0.72)
    gold = make_mat("Carpet_Gold", (0.98, 0.72, 0.14), roughness=0.42, metallic=0.0, emission=0.14)
    cyan = make_mat("Carpet_Cyan", (0.34, 0.92, 0.98), roughness=0.25, emission=1.1)
    cloak = make_mat("Rider_Cloak", (0.86, 0.56, 0.34), roughness=0.78)
    scarf = make_mat("Rider_Scarf", (0.95, 0.85, 0.58), roughness=0.7)
    skin = make_mat("Rider_Skin", (0.92, 0.74, 0.58), roughness=0.68)
    hood = make_mat("Rider_Hood", (0.26, 0.16, 0.38), roughness=0.8)

    # Gently rippled carpet mesh
    add_box("Carpet_Base", (1.06, 1.62, 0.055), (0.0, 0.0, 0.0), gold, bevel=0.015)
    add_box("Carpet_Inner", (0.88, 1.42, 0.068), (0.0, 0.0, 0.004), purple, bevel=0.012)
    # Center cyan diamond medallion
    add_box("Carpet_Diamond", (0.34, 0.34, 0.08), (0.0, 0.0, 0.012), cyan, bevel=0.01, rot=(0.0, 0.0, math.pi / 4))
    # Subtle side stripe bands
    for sy in (-0.48, 0.48):
        add_box(f"Carpet_Band_{sy}", (0.86, 0.07, 0.074), (0.0, sy, 0.008), gold, bevel=0.006)

    # 4 corner tassels dangling outward & slightly down (all oriented cleanly)
    for sx in (-0.52, 0.52):
        for sy in (-0.82, 0.82):
            tilt = 1.25 if sy > 0 else -1.25
            add_cone(f"Tassel_{sx}_{sy}", 0.022, 0.052, 0.20, (sx, sy * 1.07, -0.04), gold, verts=8, rot=(tilt, 0.0, 0.0))

    # Cozy hooded rider sitting cross-legged near center (no head/hood clipping)
    add_cone("Rider_Torso", 0.23, 0.14, 0.42, (0.0, 0.06, 0.23), cloak, verts=10)
    add_sphere("Rider_Legs", 0.22, (0.0, -0.02, 0.10), hood, scale=(1.22, 0.95, 0.44), segs=10, rings=8)
    add_box("Rider_Scarf", (0.27, 0.16, 0.075), (0.0, 0.06, 0.42), scarf, bevel=0.02)
    add_sphere("Rider_Head", 0.115, (0.0, 0.02, 0.55), skin, segs=12, rings=10)
    add_cone("Rider_Hood", 0.19, 0.045, 0.30, (0.0, 0.08, 0.67), hood, verts=10, rot=(-0.32, 0.0, 0.0))

    export_vehicle("carpet")


def render_preview(name: str) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 800
    scene.render.resolution_y = 560
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("PreviewWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.48, 0.64, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    # Studio 3-point lighting
    bpy.ops.object.light_add(type="SUN", location=(4, -4, 6))
    sun = bpy.context.active_object
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(48), math.radians(15), math.radians(35))

    bpy.ops.object.light_add(type="AREA", location=(-3.5, 2.5, 3.0))
    rim = bpy.context.active_object
    rim.data.energy = 120.0
    rim.data.color = (0.65, 0.9, 1.0)

    bpy.ops.object.camera_add(location=(2.6, -2.8, 1.9))
    cam = bpy.context.active_object
    direction = Vector((0.0, 0.05, 0.16)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    out = os.path.join(PREVIEW_DIR, f"{name}_preview.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)


def export_vehicle(name: str) -> None:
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
    bpy.ops.export_scene.fbx(
        filepath=fbx_path,
        use_selection=False,
        apply_unit_scale=True,
        bake_space_transform=True,
        object_types={"MESH"},
    )
    render_preview(name)
    size_kb = os.path.getsize(glb_path) / 1024
    print(f"EXPORTED {name}: glb={size_kb:.1f} KB -> {glb_path}")


if __name__ == "__main__":
    build_biplane()
    build_boat()
    print("BIPLANE + BOAT GENERATED (carpet via build_carpet.py)")
