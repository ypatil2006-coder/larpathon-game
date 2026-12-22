"""
Dedicated high-craft iteration for the Flying Carpet hero model (Blender 5.3.1).

Upgrades over v1:
  - Baked 512x512 woven geometric tapestry texture (royal plum/magenta, sapphire border,
    antique gold diamond frame, center medallion, subtle loom weave grain) mapped via clean UVs
  - Billowing S-wave bmesh cloth with curled upturned nose & pinched waist silhouette
  - 4 knotted gold corner tassels angled gracefully back with the slipstream + gold trim piping
  - Rebuilt cozy hooded traveler: rounded shoulders, draped back cape, folded knees,
    double fluttering scarf tails, soft rounded hood (no sharp cone!), zero clipping
  - Renders 4-angle turntable sheet + updates public/models/carpet.glb,
    assets-src/blender/carpet.blend, and assets-src/blender/carpet.fbx

Run:
  blender --background --python assets-src/blender/build_carpet.py
"""

from __future__ import annotations

import math
import os
import struct
import zlib
import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_DIR = os.path.join(ROOT, "assets-src", "blender")
GLB_DIR = os.path.join(ROOT, "public", "models")
PREVIEW_DIR = os.path.join(ROOT, "artifacts", "blender")
TEX_PATH = os.path.join(BLEND_DIR, "carpet_weave.png")
os.makedirs(PREVIEW_DIR, exist_ok=True)


def write_png(path: str, width: int, height: int, pixels: bytearray) -> None:
    """Zero-dependency RGBA PNG writer using stdlib zlib + struct."""
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(pixels[y * stride : (y + 1) * stride])

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def generate_tapestry_texture(path: str, size: int = 512) -> None:
    """Paints a rich stylized woven carpet texture: gold frame, sapphire lattice, central medallion."""
    buf = bytearray(size * size * 4)

    def mix(c1, c2, t):
        return (
            c1[0] + (c2[0] - c1[0]) * t,
            c1[1] + (c2[1] - c1[1]) * t,
            c1[2] + (c2[2] - c1[2]) * t,
        )

    c_plum = (112, 32, 92)
    c_plum_dark = (74, 18, 64)
    c_crimson = (146, 36, 80)
    c_indigo = (42, 62, 134)
    c_gold = (244, 192, 66)
    c_gold_hi = (255, 224, 128)
    c_teal = (78, 214, 226)
    c_cream = (250, 232, 190)

    for y in range(size):
        v = y / (size - 1)  # 0..1 along length
        dy = abs(v - 0.5) * 2.0  # 0 center .. 1 edge
        for x in range(size):
            u = x / (size - 1)  # 0..1 across width
            dx = abs(u - 0.5) * 2.0  # 0 center .. 1 edge
            edge = max(dx, dy)

            # Base woven royal plum field with subtle vignette
            col = mix(c_crimson, c_plum_dark, min(1.0, edge * 0.9))

            # Subtle inner diamond lattice in the field
            if edge < 0.72:
                lu = (u * 6.0) % 1.0 - 0.5
                lv = (v * 9.0) % 1.0 - 0.5
                ld = abs(lu) + abs(lv)
                if 0.38 < ld < 0.48:
                    col = mix(col, c_gold, 0.28)
                elif ld < 0.14:
                    col = mix(col, c_teal, 0.35)

            # Border bands (from inner to outer edge)
            if 0.72 <= edge < 0.76:
                col = c_gold
            elif 0.76 <= edge < 0.88:
                col = c_indigo
                # Repeating geometric stepped diamond border motifs
                t_u = (u * 10.0) % 1.0 - 0.5
                t_v = (v * 14.0) % 1.0 - 0.5
                bd = abs(t_u) + abs(t_v)
                if bd < 0.26:
                    col = c_gold_hi if bd > 0.13 else c_teal
                elif 0.36 < bd < 0.43:
                    col = c_cream
            elif 0.88 <= edge < 0.925:
                col = c_gold_hi
            elif edge >= 0.925:
                col = c_plum_dark
                # Outer scalloped gold stitch ticks
                if ((int(u * 32) + int(v * 44)) % 2) == 0 and edge < 0.975:
                    col = c_gold

            # Center compass-star medallion (elongated slightly to match rug aspect)
            mx = dx * 1.45
            my = dy * 1.95
            md = mx + my
            mr = math.hypot(mx, my)
            if md < 0.56:
                col = c_gold
            if md < 0.48:
                col = c_indigo
            if mr < 0.34:
                ang = math.atan2(my, mx)
                petal = 0.22 + 0.08 * math.cos(ang * 8.0)
                if mr < petal:
                    col = c_gold_hi if mr > petal * 0.6 else c_teal
            if md < 0.12:
                col = c_cream

            # Decorative corner diamond rosettes
            for cx, cy in ((0.22, 0.18), (0.78, 0.18), (0.22, 0.82), (0.78, 0.82)):
                cd = abs(u - cx) * 1.3 + abs(v - cy) * 1.85
                if cd < 0.12:
                    col = c_gold
                if cd < 0.07:
                    col = c_teal

            # Luminous constellation: gold stars threaded by teal filaments in the field
            if edge < 0.70:
                for su, sv, ssz in (
                    (0.300, 0.235, 1.00), (0.440, 0.175, 0.78), (0.665, 0.245, 0.92),
                    (0.245, 0.400, 0.72), (0.755, 0.415, 0.82), (0.390, 0.775, 0.86),
                    (0.620, 0.800, 0.74),
                ):
                    sdx = (u - su) * 1.30
                    sdy = (v - sv) * 1.85
                    sd = abs(sdx) + abs(sdy)
                    sr = math.hypot(sdx, sdy)
                    if sr < 0.011 * ssz:
                        col = c_cream
                    elif sd < 0.033 * ssz:
                        col = c_gold_hi
                    elif sr < 0.056 * ssz:
                        col = c_teal
                    elif (abs(sdx) < 0.0045 and sr < 0.105 * ssz) or (abs(sdy) < 0.0045 and sr < 0.105 * ssz):
                        col = mix(col, c_gold, 0.65)

                for ax, ay, bx, by in (
                    (0.300, 0.235, 0.440, 0.175), (0.440, 0.175, 0.665, 0.245),
                    (0.665, 0.245, 0.755, 0.415), (0.300, 0.235, 0.245, 0.400),
                    (0.390, 0.775, 0.620, 0.800), (0.245, 0.400, 0.390, 0.775),
                ):
                    px = u - ax
                    py = (v - ay) * 1.42
                    ex = bx - ax
                    ey = (by - ay) * 1.42
                    el = ex * ex + ey * ey
                    tp = 0.0 if el <= 1e-9 else max(0.0, min(1.0, (px * ex + py * ey) / el))
                    qx = px - ex * tp
                    qy = py - ey * tp
                    if qx * qx + qy * qy < 0.000012:
                        col = mix(col, c_teal, 0.62)

            # Teal scrolling vine trim woven over the indigo border band
            if 0.752 <= edge < 0.888:
                vu = (u * 9.0) % 1.0 - 0.5
                vv = (v * 12.0) % 1.0 - 0.5
                vine = vv - 0.26 * math.sin(vu * 7.4)
                if abs(vine) < 0.042:
                    col = c_teal
                elif abs(vine) < 0.082:
                    col = mix(col, c_gold_hi, 0.80)
                curl = math.hypot(vu - 0.30, vine - 0.17)
                if curl < 0.070:
                    col = c_gold
                elif curl < 0.108:
                    col = mix(col, c_teal, 0.55)

            # Subtle loom cross-weave texture so it looks genuinely tactile
            weave = (math.sin(x * 1.57) * math.cos(y * 1.57)) * 7.5
            r = max(0, min(255, int(col[0] + weave)))
            g = max(0, min(255, int(col[1] + weave)))
            b = max(0, min(255, int(col[2] + weave)))

            idx = (y * size + x) * 4
            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = 255

    write_png(path, size, size, buf)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgb: tuple[float, float, float], roughness: float = 0.68, metallic: float = 0.0, emission: float = 0.0) -> bpy.types.Material:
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


def make_woven_mat(tex_path: str) -> bpy.types.Material:
    mat = bpy.data.materials.new(name="Carpet_Tapestry")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    tex_node = nodes.new(type="ShaderNodeTexImage")
    img = bpy.data.images.load(tex_path, check_existing=False)
    img.pack()
    tex_node.image = img
    links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.35
    return mat


def cloth_height(nx: float, ny: float) -> float:
    """
    Smooth aerodynamic flying-carpet wave (nx in [-1, 1], ny in [-1, 1], -1 = front nose).
    """
    # Subtle S-curve arching cleanly under the seated rider + upturned nose!
    s_wave = math.sin(ny * 2.2 + 0.5) * 0.058
    nose_lift = max(0.0, -ny - 0.38) ** 1.6 * 0.24
    # Corner flutter lifts front corners higher and lets side edges billow softly
    side_curl = (nx * nx) * (0.048 + 0.04 * math.sin(ny * 2.8))
    # Slight saddle dip right at center seat so rider nestles organically
    seat_dip = -0.025 * math.exp(-(nx * nx * 2.6 + (ny + 0.05) ** 2 * 3.0))
    return s_wave + nose_lift + side_curl + seat_dip


def build_carpet_cloth(mat: bpy.types.Material) -> tuple[bpy.types.Object, list[tuple[float, float, float, int]]]:
    """Builds curved billowing bmesh rug (width 1.12, length 1.68) with exact UVs & corner coordinates."""
    nx_segs = 14
    ny_segs = 20
    half_w = 0.56
    half_l = 0.84

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []

    for iy in range(ny_segs + 1):
        v = iy / ny_segs
        ny = v * 2.0 - 1.0  # -1 front .. +1 back
        # Subtle pinched waist silhouette (wider at corners like classic storybook carpets!)
        waist = 0.90 + 0.14 * (ny * ny)
        row = []
        for ix in range(nx_segs + 1):
            u = ix / nx_segs
            nx = u * 2.0 - 1.0
            x = nx * half_w * waist
            y = ny * half_l
            z = cloth_height(nx, ny)
            row.append((bm.verts.new((x, y, z)), u, v))
        grid.append(row)

    for iy in range(ny_segs):
        for ix in range(nx_segs):
            v00, u00, w00 = grid[iy][ix]
            v10, u10, w10 = grid[iy][ix + 1]
            v11, u11, w11 = grid[iy + 1][ix + 1]
            v01, u01, w01 = grid[iy + 1][ix]
            face = bm.faces.new((v00, v10, v11, v01))
            for loop, (uu, vv) in zip(face.loops, ((u00, w00), (u10, w10), (u11, w11), (u01, w01))):
                loop[uv_layer].uv = (uu, vv)

    # Extract exact 4 corner positions BEFORE bm.free()
    corners = []
    for sy_idx in (0, ny_segs):
        for sx_idx, sx_sign in ((0, -1), (nx_segs, 1)):
            vert = grid[sy_idx][sx_idx][0]
            corners.append((vert.co.x, vert.co.y, vert.co.z, sx_sign))

    mesh = bpy.data.meshes.new("CarpetClothMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Carpet_Cloth", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    solid = obj.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = 0.048
    solid.offset = 0.0
    bpy.ops.object.shade_smooth()
    obj.select_set(False)

    return obj, corners


def build_tassels(corners: list[tuple[float, float, float, int]], gold_mat: bpy.types.Material, cord_mat: bpy.types.Material) -> None:
    """Knotted gold corner tassels with long fanned strands swept naturally back in the slipstream."""
    for i, (cx, cy, cz, sx_sign) in enumerate(corners):
        is_front = cy < 0
        # Knot bead seated tightly onto corner edge
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.05, location=(cx + sx_sign * 0.015, cy + (0.015 if is_front else 0.025), cz + 0.012))
        knot = bpy.context.active_object
        knot.name = f"Tassel_Knot_{i}"
        knot.data.materials.append(cord_mat)
        bpy.ops.object.shade_smooth()

        # Subtle collar band around tassel base, hugging the corner
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.036,
            minor_radius=0.011,
            location=(cx + sx_sign * 0.035, cy + 0.03, cz - 0.005),
            rotation=(math.pi * 0.44, sx_sign * 0.18, 0.0),
        )
        collar = bpy.context.active_object
        collar.name = f"Tassel_Collar_{i}"
        collar.data.materials.append(cord_mat)
        bpy.ops.object.shade_smooth()

        # Three long tapered strands fanning backward and down, joined into one physical tuft
        bpy.ops.object.select_all(action="DESELECT")
        strands = []
        for s in range(3):
            length = 0.40 + 0.045 * (s % 2) + (0.03 if not is_front else 0.0)
            d = Vector((sx_sign * 0.12 + (s - 1) * 0.16, 0.90, -0.22 - 0.04 * s)).normalized()
            base = Vector((cx + sx_sign * 0.035 + (s - 1) * 0.020, cy + 0.03, cz - 0.01))
            bpy.ops.mesh.primitive_cone_add(
                vertices=8,
                radius1=0.030,
                radius2=0.007,
                depth=length,
                location=base + d * (length * 0.5),
                rotation=d.to_track_quat("Z", "Y").to_euler(),
            )
            strand = bpy.context.active_object
            strand.data.materials.append(gold_mat)
            bpy.ops.object.shade_smooth()
            strands.append(strand)
        bpy.ops.object.select_all(action="DESELECT")
        for strand in strands:
            strand.select_set(True)
        bpy.context.view_layer.objects.active = strands[0]
        bpy.ops.object.join()
        tuft = bpy.context.active_object
        tuft.name = f"Tassel_Tuft_{i}"
        tuft.select_set(False)


def smooth_sphere(name: str, radius: float, loc, scale, mat, segs=16, rings=12, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


def smooth_box(name: str, size, loc, mat, bevel=0.02, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    o.data.materials.append(mat)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    b = o.modifiers.new("Bevel", "BEVEL")
    b.width = bevel
    b.segments = 2
    b.limit_method = "ANGLE"
    bpy.ops.object.shade_smooth()
    o.select_set(False)
    return o


def build_ribbon(name: str, points: list[tuple[float, float, float, float]], thickness: float, mat: bpy.types.Material) -> bpy.types.Object:
    """Builds a smooth curved solidified cloth strip from (x, y, z, half_width) spine stations."""
    bm = bmesh.new()
    rows = []
    for x, y, z, hw in points:
        rows.append((bm.verts.new((x - hw, y, z)), bm.verts.new((x + hw, y, z))))
    for i in range(len(rows) - 1):
        l0, r0 = rows[i]
        l1, r1 = rows[i + 1]
        bm.faces.new((l0, r0, r1, l1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    solid = obj.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = thickness
    solid.offset = 0.0
    bpy.ops.object.shade_smooth()
    obj.select_set(False)
    return obj


def build_traveler() -> None:
    """Rich hooded traveler: layered cloak, long streaming scarf tails, leather satchel readable in chase."""
    cloak = make_mat("Traveler_Cloak", (0.76, 0.30, 0.24), roughness=0.78)
    cloak_deep = make_mat("Traveler_Cloak_Deep", (0.50, 0.17, 0.20), roughness=0.82)
    hood_mat = make_mat("Traveler_Hood", (0.28, 0.16, 0.38), roughness=0.80)
    scarf_mat = make_mat("Traveler_Scarf", (0.98, 0.80, 0.32), roughness=0.66, emission=0.16)
    skin_mat = make_mat("Traveler_Skin", (0.90, 0.72, 0.56), roughness=0.66)
    satchel = make_mat("Traveler_Satchel", (0.34, 0.20, 0.11), roughness=0.62)
    brass = make_mat("Traveler_Brass", (0.74, 0.56, 0.22), roughness=0.30, metallic=1.0)
    glow = make_mat("Traveler_Lantern", (1.0, 0.90, 0.56), roughness=0.25, emission=2.0)
    trim = make_mat("Traveler_Trim", (0.13, 0.72, 0.74), roughness=0.38, metallic=1.0, emission=0.10)

    seat_z = cloth_height(0.0, -0.04) + 0.02

    # Folded cross-legged knees draped naturally on rug (slightly forward -Y)
    smooth_sphere("Legs_Base", 0.24, (0.0, -0.06, seat_z + 0.08), (1.28, 0.98, 0.44), hood_mat)
    smooth_sphere("Knee_L", 0.125, (-0.19, -0.14, seat_z + 0.11), (1.05, 1.15, 0.72), cloak)
    smooth_sphere("Knee_R", 0.125, (0.19, -0.14, seat_z + 0.11), (1.05, 1.15, 0.72), cloak)

    # Layered cloak skirt flaring over the rug for a richer airborne silhouette
    smooth_sphere("Cloak_Skirt", 0.26, (0.0, 0.035, seat_z + 0.16), (1.32, 1.04, 0.50), cloak_deep, rot=(0.10, 0.0, 0.0))

    # Rounded torso leaning slightly into the breeze (-Y forward)
    smooth_sphere("Torso", 0.22, (0.0, 0.0, seat_z + 0.29), (1.06, 0.86, 1.18), cloak, rot=(0.14, 0.0, 0.0))
    # Rounded shoulders / cozy cloak mantle
    smooth_sphere("Mantle", 0.25, (0.0, 0.01, seat_z + 0.39), (1.14, 0.82, 0.48), hood_mat, rot=(0.16, 0.0, 0.0))

    # Smooth curved cloak flowing organically down from shoulders to hug the rug wave behind!
    cape_pts = []
    for i in range(10):
        t = i / 9.0
        cy = 0.06 + t * 0.58
        rug_z = cloth_height(0.0, cy / 0.84) + 0.036
        cz = (seat_z + 0.40) * (1.0 - t) ** 1.35 + rug_z * (1.0 - (1.0 - t) ** 1.35) + math.sin(t * math.pi) * 0.055
        hw = 0.20 + t * 0.16
        cape_pts.append((0.0, cy, cz, hw))
    build_ribbon("Cape_Draped", cape_pts, 0.038, cloak)

    # Resting cozy sleeves/hands near knees
    smooth_sphere("Arm_L", 0.075, (-0.21, -0.10, seat_z + 0.24), (0.85, 1.65, 0.78), cloak, rot=(-0.45, 0.2, 0.3))
    smooth_sphere("Arm_R", 0.075, (0.21, -0.10, seat_z + 0.24), (0.85, 1.65, 0.78), cloak, rot=(-0.45, -0.2, -0.3))

    # Warm wrapped scarf collar + two long tails streaming far back in the slipstream
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.142,
        minor_radius=0.046,
        location=(0.0, -0.02, seat_z + 0.48),
        rotation=(0.18, 0.0, 0.0),
    )
    collar = bpy.context.active_object
    collar.name = "Scarf_Collar"
    collar.data.materials.append(scarf_mat)
    bpy.ops.object.shade_smooth()

    tail_a = []
    for i in range(13):
        t = i / 12.0
        tail_a.append((
            -0.05 - t * 0.15 + math.sin(t * 4.4) * 0.075,
            0.07 + t * 1.04,
            seat_z + 0.50 + math.sin(t * 5.0 + 0.5) * 0.070 - t * 0.15,
            0.050 * (1.0 - t) + 0.014,
        ))
    tail_b = []
    for i in range(12):
        t = i / 11.0
        tail_b.append((
            0.07 + t * 0.13 + math.cos(t * 4.1) * 0.065,
            0.06 + t * 0.92,
            seat_z + 0.455 + math.cos(t * 5.4) * 0.060 - t * 0.13,
            0.042 * (1.0 - t) + 0.012,
        ))
    build_ribbon("Scarf_Tail_A", tail_a, 0.016, scarf_mat)
    build_ribbon("Scarf_Tail_B", tail_b, 0.014, scarf_mat)

    # Rounded head clearly peeking forward + rich drooping hood with teal trim rim (zero face clipping!)
    smooth_sphere("Head", 0.118, (0.0, -0.085, seat_z + 0.60), (0.96, 0.96, 1.0), skin_mat, segs=14, rings=10)
    smooth_sphere("Hood_Crown", 0.162, (0.0, 0.035, seat_z + 0.65), (1.04, 1.10, 1.02), hood_mat, segs=14, rings=10, rot=(-0.20, 0.0, 0.0))
    smooth_sphere("Hood_Tail", 0.105, (0.0, 0.19, seat_z + 0.61), (0.86, 1.48, 0.68), hood_mat, segs=12, rings=8, rot=(-0.44, 0.0, 0.0))

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.128,
        minor_radius=0.020,
        location=(0.0, -0.095, seat_z + 0.605),
        rotation=(math.pi * 0.5, 0.0, 0.0),
    )
    hood_rim = bpy.context.active_object
    hood_rim.name = "Hood_Rim"
    hood_rim.data.materials.append(trim)
    bpy.ops.object.shade_smooth()

    # Rich leather satchel slung on the right hip — clearly readable from the chase camera
    body = smooth_box("Satchel", (0.25, 0.16, 0.23), (0.16, 0.20, seat_z + 0.30), satchel, bevel=0.030, rot=(0.10, 0.0, -0.14))
    flap = smooth_box("Satchel_Flap", (0.255, 0.105, 0.060), (0.16, 0.225, seat_z + 0.400), satchel, bevel=0.020, rot=(0.28, 0.0, -0.14))
    buckle = smooth_box("Satchel_Buckle", (0.040, 0.030, 0.034), (0.16, 0.292, seat_z + 0.340), brass, bevel=0.008)
    strap_pts = []
    for i in range(9):
        t = i / 8.0
        strap_pts.append((
            -0.17 + t * 0.35,
            0.015 + t * 0.16 + math.sin(t * math.pi) * 0.07,
            seat_z + 0.47 - t * 0.14,
            0.026,
        ))
    strap = build_ribbon("Satchel_Strap", strap_pts, 0.020, satchel)

    # Physically merge flap + buckle into the satchel body (keeps body origin, multi-material)
    bpy.ops.object.select_all(action="DESELECT")
    for part in (flap, buckle):
        bpy.context.view_layer.objects.active = part
        part.select_set(True)
        for mod in list(part.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        part.select_set(False)
    flap.select_set(True)
    buckle.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "Satchel"
    body.select_set(False)

    # Warm brass lantern hanging cleanly behind the left shoulder
    smooth_sphere("Mini_Lantern", 0.052, (-0.20, 0.25, seat_z + 0.27), (1.0, 1.0, 1.15), glow, segs=10, rings=8)


def render_4_angle_sheet() -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 420
    scene.world = bpy.data.worlds.new("StudioWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.12, 0.30, 0.46, 1.0)
        bg.inputs["Strength"].default_value = 0.95

    bpy.ops.object.light_add(type="SUN", location=(4, -4, 6))
    sun = bpy.context.active_object
    sun.data.energy = 3.6
    sun.rotation_euler = (math.radians(46), math.radians(16), math.radians(32))

    bpy.ops.object.light_add(type="AREA", location=(-3.2, 3.0, 2.8))
    rim = bpy.context.active_object
    rim.data.energy = 150.0
    rim.data.color = (0.72, 0.88, 1.0)

    bpy.ops.object.light_add(type="AREA", location=(0.0, -3.5, 1.4))
    fill = bpy.context.active_object
    fill.data.energy = 70.0
    fill.data.color = (1.0, 0.90, 0.72)

    views = [
        ("front34", (2.1, -2.35, 1.45), (0.0, 0.0, 0.26)),
        ("rear_chase", (0.25, 2.65, 1.38), (0.0, -0.05, 0.28)),
        ("top", (0.01, 0.0, 3.25), (0.0, 0.0, 0.0)),
        ("side", (2.75, 0.0, 0.55), (0.0, 0.0, 0.22)),
    ]
    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    scene.camera = cam

    for name, loc, tgt in views:
        cam.location = loc
        direction = Vector(tgt) - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"carpet_v2_{name}.png")
        bpy.ops.render.render(write_still=True)


def main() -> None:
    generate_tapestry_texture(TEX_PATH, size=512)
    reset_scene()

    woven_mat = make_woven_mat(TEX_PATH)
    # Woven luminosity: constellation stars and trim read as light woven into the wool
    woven_bsdf = woven_mat.node_tree.nodes.get("Principled BSDF")
    woven_tex = next((n for n in woven_mat.node_tree.nodes if n.type == "TEX_IMAGE"), None)
    if woven_bsdf is not None and woven_tex is not None:
        woven_mat.node_tree.links.new(woven_tex.outputs["Color"], woven_bsdf.inputs["Emission Color"])
        woven_bsdf.inputs["Emission Strength"].default_value = 0.20

    gold_mat = make_mat("Carpet_Gold_Tassel", (0.98, 0.74, 0.16), roughness=0.34, metallic=1.0, emission=0.10)
    cord_mat = make_mat("Carpet_Gold_Cord", (0.86, 0.58, 0.12), roughness=0.40, metallic=1.0)

    _, corners = build_carpet_cloth(woven_mat)
    build_tassels(corners, gold_mat, cord_mat)
    build_traveler()

    # Assembly pass: each named part is one physical mesh with Bevel + Weighted Normal
    for obj in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if not any(m.type == "BEVEL" for m in obj.modifiers):
            bev = obj.modifiers.new("Bevel", "BEVEL")
            bev.width = 0.006
            bev.segments = 1
            bev.limit_method = "ANGLE"
            bev.angle_limit = math.radians(50.0)
            bev.use_clamp_overlap = True
        if not any(m.type == "WEIGHTED_NORMAL" for m in obj.modifiers):
            wn = obj.modifiers.new("Weighted Normal", "WEIGHTED_NORMAL")
            if hasattr(wn, "keep_sharp"):
                wn.keep_sharp = True
        obj.select_set(False)

    blend_path = os.path.join(BLEND_DIR, "carpet.blend")
    glb_path = os.path.join(GLB_DIR, "carpet.glb")
    fbx_path = os.path.join(BLEND_DIR, "carpet.fbx")

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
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
    render_4_angle_sheet()
    print(f"EXPORTED carpet v2: glb={os.path.getsize(glb_path) / 1024:.1f} KB, tex={os.path.getsize(TEX_PATH) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
