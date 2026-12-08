"""Model yard props in Blender (headless) and export GLBs.

Run:  blender -b --python tools/make_props.py -- public/models

Exports bench.glb and moto.glb. Authoring is in "game" coords (x, up, forward(z));
B() converts to Blender (Z up, -Y forward) so glTF export (+Y up) lands back in game coords.
Material names (Concrete, Wood, Paint, Chrome, Rubber, Black, Leather, Glass, Amber, Red,
Metal) are matched in the game and replaced with its own materials.
"""
import sys, os, math
import bpy, bmesh
from mathutils import Vector, Matrix

outdir = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'


def B(x, y, z):
    return Vector((x, -z, y))


MATS = {}


def mat(name, color, metal=0.0, rough=0.5):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metal
        bsdf.inputs['Roughness'].default_value = rough
        MATS[name] = m
    return MATS[name]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def link(obj, m):
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(m)
    return obj


def mesh_from_bm(bm, name, m):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me), m)


def add_mod(obj, kind, **kw):
    md = obj.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(md, k, v)
    return md


def smooth(obj, angle=0.6):
    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        obj.data.set_sharp_from_angle(angle=angle)
    except Exception:
        pass


def box(name, center, size, m, bevel=0.0, segs=2, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))  # game (w,h,d) -> blender (x, y=depth, z=h)
    o = mesh_from_bm(bm, name, m)
    if rot:
        o.rotation_euler = rot
    o.location = B(*center)
    if bevel:
        add_mod(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE')
    smooth(o)
    return o


def cyl(name, a, b, r, m, verts=20, r2=None):
    a, b = B(*a), B(*b)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=d.length)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    for v in bm.verts:
        v.co = q @ v.co + (a + b) / 2
    o = mesh_from_bm(bm, name, m)
    smooth(o, 0.8)
    return o


def sphere(name, c, r, m, seg=24):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * r[0], v.co.y * r[2], v.co.z * r[1])) + B(*c)
    o = mesh_from_bm(bm, name, m)
    smooth(o, 1.5)
    return o


def torus(name, c, R, r, m, axis='z', arc=1.0, seg=40, ring=12, start=0.0):
    """Torus around a game axis ('x','y','z'), optionally only an arc fraction."""
    bm = bmesh.new()
    n = int(seg * arc) + 1
    rings = []
    for i in range(n):
        a = start + 2 * math.pi * arc * i / (n - 1 if arc < 1 else n)
        ring_v = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            # in a local frame: circle in XY plane, tube normal
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            zz = r * math.sin(b)
            if axis == 'z':
                g = (x, y, zz)
            elif axis == 'x':
                g = (zz, y, x)
            else:
                g = (x, zz, y)
            ring_v.append(bm.verts.new(B(c[0] + g[0], c[1] + g[1], c[2] + g[2])))
        rings.append(ring_v)
    count = len(rings) if arc >= 1 else len(rings) - 1
    for i in range(count):
        r0, r1 = rings[i], rings[(i + 1) % len(rings)]
        for j in range(ring):
            bm.faces.new((r0[j], r0[(j + 1) % ring], r1[(j + 1) % ring], r1[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_from_bm(bm, name, m)
    smooth(o, 1.5)
    return o


def tube(name, pts, r, m, res=12):
    """Bezier-ish poly tube through game-space points (curve with bevel -> mesh)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        v = B(*p)
        sp.points[i].co = (v.x, v.y, v.z, 1)
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(pts))
    sp.resolution_u = res
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def profile_extrude(name, pts2d, width, m, bevel=0.0, segs=3, zc=0.0):
    """Side profile (x forward, y up) extruded across game z (width), centred at zc."""
    bm = bmesh.new()
    vs = [bm.verts.new(B(x, y, zc - width / 2)) for x, y in pts2d]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co += B(0, 0, width) - B(0, 0, 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_from_bm(bm, name, m)
    if bevel:
        add_mod(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE', angle_limit=0.5)
    smooth(o)
    return o


def uv_project(objs):
    for o in objs:
        if o.type != 'MESH':
            continue
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.cube_project(cube_size=1.0)
        bpy.ops.object.mode_set(mode='OBJECT')


def export(path):
    # convert curves to meshes so everything exports
    bpy.ops.object.select_all(action='DESELECT')
    for o in list(bpy.context.scene.objects):
        if o.type == 'CURVE':
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
    if bpy.context.selected_objects:
        bpy.ops.object.convert(target='MESH')
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_animations=False, export_yup=True)
    print('EXPORTED', path)


# =====================================================================
# Bench: two cast-concrete legs with an arch cut-out, four wooden slats
# =====================================================================
reset()
CON = mat('Concrete', (0.78, 0.76, 0.72), rough=0.95)
WOOD = mat('Wood', (0.36, 0.2, 0.14), rough=0.7)
MET = mat('Metal', (0.25, 0.25, 0.25), metal=0.8, rough=0.4)
arch = []
for i in range(13):
    a = math.pi * i / 12
    arch.append((-0.15 * math.cos(a), 0.18 * math.sin(a) + 0.0))
leg_profile = [(-0.235, 0.0)] + [(x, y) for x, y in arch] + [(0.235, 0.0), (0.235, 0.36), (0.25, 0.4), (-0.25, 0.4), (-0.235, 0.36)]
objs = []
for sx in (-0.78, 0.78):
    # profile is in (depth, height); author as x=depth then rotate so depth runs along game z
    o = profile_extrude('leg', leg_profile, 0.16, CON, bevel=0.012, segs=3)
    o.rotation_euler = (0, 0, math.pi / 2)
    o.location = B(sx, 0, 0)
    objs.append(o)
for i in range(4):
    z = -0.17 + i * 0.113
    o = box('slat', (0, 0.425, z), (2.05, 0.045, 0.1), WOOD, bevel=0.012, segs=3)
    objs.append(o)
    for sx in (-0.78, 0.78):
        objs.append(cyl('bolt', (sx, 0.447, z), (sx, 0.452, z), 0.009, MET, verts=10))
uv_project(objs)
export(os.path.join(outdir, 'bench.glb'))

# =====================================================================
# Vintage motorcycle with sidecar (generic). Bike forward = +x, sidecar on +z.
# =====================================================================
reset()
PAINT = mat('Paint', (0.95, 0.42, 0.03), rough=0.25)
CHROME = mat('Chrome', (0.9, 0.9, 0.9), metal=1.0, rough=0.12)
RUB = mat('Rubber', (0.03, 0.03, 0.03), rough=0.85)
BLK = mat('Black', (0.02, 0.02, 0.02), rough=0.45)
LEA = mat('Leather', (0.02, 0.02, 0.025), rough=0.4)
GL = mat('Glass', (0.9, 0.95, 1.0), rough=0.05)
AMB = mat('Amber', (1.0, 0.5, 0.05), rough=0.2)
RED = mat('Red', (0.7, 0.02, 0.02), rough=0.2)
ENG = mat('Metal', (0.55, 0.56, 0.58), metal=0.85, rough=0.35)


def wheel(cx, cz, R=0.3):
    torus('tyre', (cx, R, cz), R - 0.05, 0.05, RUB, axis='z', ring=14)
    torus('rim', (cx, R, cz), R - 0.1, 0.012, CHROME, axis='z', ring=8)
    cyl('hub', (cx, R, cz - 0.06), (cx, R, cz + 0.06), 0.075, ENG, verts=24)
    for i in range(28):
        a = 2 * math.pi * i / 28
        side = 0.04 if i % 2 else -0.04
        cyl('spoke', (cx, R, cz + side), (cx + math.cos(a) * (R - 0.1), R + math.sin(a) * (R - 0.1), cz), 0.0025, CHROME, verts=4)


# --- bike ---
wheel(0.72, 0.0)
wheel(-0.68, 0.0)
tube('frame_top', [(0.52, 0.98, 0), (0.1, 0.9, 0), (-0.35, 0.8, 0), (-0.68, 0.6, 0)], 0.022, BLK)
tube('frame_down', [(0.52, 0.98, 0), (0.42, 0.55, 0), (0.2, 0.3, 0), (-0.35, 0.3, 0), (-0.68, 0.32, 0)], 0.02, BLK)
for sz in (-0.08, 0.08):
    tube('fork', [(0.5, 1.02, sz), (0.62, 0.66, sz), (0.72, 0.31, sz)], 0.018, CHROME)
    tube('shock', [(-0.42, 0.78, sz * 1.3), (-0.66, 0.36, sz * 1.3)], 0.022, CHROME)
# engine: crankcase + finned cylinders
box('crank', (0.08, 0.42, 0), (0.42, 0.24, 0.26), ENG, bevel=0.03)
for sz in (-0.07, 0.07):
    for k in range(9):
        y = 0.55 + k * 0.022
        cyl('fin', (0.16, y, sz), (0.16, y + 0.012, sz), 0.07 - k * 0.002, ENG, verts=20)
    cyl('head', (0.16, 0.75, sz), (0.16, 0.8, sz), 0.055, ENG, verts=16)
# exhausts
for sz in (-0.16, 0.16):
    tube('exhaust', [(0.22, 0.6, sz * 0.5), (0.3, 0.45, sz), (0.1, 0.25, sz), (-0.3, 0.28, sz), (-0.75, 0.33, sz)], 0.028, CHROME)
# tank, seat, fairing, fenders, bars, lights
sphere('tank', (0.18, 0.93, 0), (0.33, 0.13, 0.15), PAINT)
box('seat', (-0.38, 0.88, 0), (0.62, 0.08, 0.26), LEA, bevel=0.035, segs=4)
sphere('fairing', (0.6, 1.0, 0), (0.16, 0.22, 0.32), PAINT)
sphere('headlight', (0.74, 0.95, 0), (0.05, 0.08, 0.08), CHROME)
sphere('lens', (0.785, 0.95, 0), (0.012, 0.065, 0.065), GL)
torus('fender_f', (0.72, 0.3, 0), 0.34, 0.045, PAINT, axis='z', arc=0.38, start=0.25 * math.pi)
torus('fender_r', (-0.68, 0.3, 0), 0.34, 0.05, PAINT, axis='z', arc=0.42, start=0.45 * math.pi)
tube('bars', [(0.5, 1.15, -0.36), (0.48, 1.12, -0.18), (0.5, 1.1, 0), (0.48, 1.12, 0.18), (0.5, 1.15, 0.36)], 0.012, CHROME)
for sz in (-0.36, 0.36):
    cyl('grip', (0.5, 1.15, sz), (0.5, 1.15, sz + (0.1 if sz > 0 else -0.1)), 0.016, RUB, verts=10)
tube('mirror_arm', [(0.48, 1.13, -0.3), (0.45, 1.3, -0.33)], 0.006, CHROME)
sphere('mirror', (0.45, 1.33, -0.34), (0.015, 0.045, 0.06), CHROME)
# windscreen: curved thin plate
bm = bmesh.new()
rows = []
for i in range(7):
    t = i / 6
    row = []
    for j in range(9):
        u = (j / 8) * 2 - 1
        x = 0.62 + t * -0.08 - (u * u) * 0.06
        y = 1.12 + t * 0.42
        z = u * 0.26 * (1 - 0.15 * t)
        row.append(bm.verts.new(B(x, y, z)))
    rows.append(row)
for i in range(6):
    for j in range(8):
        bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
ws = mesh_from_bm(bm, 'windscreen', GL)
add_mod(ws, 'SOLIDIFY', thickness=0.006)
sphere('taillight', (-0.98, 0.62, 0), (0.03, 0.035, 0.05), RED)

# --- sidecar (boat body, profile extruded across z and heavily bevelled) ---
SZ = 0.95
boat = [(-0.8, 0.32), (-0.82, 0.78), (-0.74, 0.88), (0.28, 0.88), (0.62, 0.8), (0.82, 0.58), (0.78, 0.42), (0.58, 0.32)]
tub = profile_extrude('sidecar', boat, 0.62, PAINT, bevel=0.11, segs=6, zc=SZ)
box('cover', (-0.22, 0.905, SZ), (1.12, 0.04, 0.6), BLK, bevel=0.015)
box('cover_hump', (-0.42, 0.93, SZ), (0.5, 0.05, 0.5), BLK, bevel=0.02, segs=3)
for y in (0.52, 0.64):
    box('strip', (-0.02, y, SZ), (1.5, 0.018 if y > 0.6 else 0.03, 0.75), CHROME if y > 0.6 else BLK, bevel=0.006)
tube('backrest', [(-0.62, 0.92, SZ - 0.24), (-0.66, 1.25, SZ - 0.22), (-0.66, 1.42, SZ), (-0.66, 1.25, SZ + 0.22), (-0.62, 0.92, SZ + 0.24)], 0.02, BLK)
tube('rack', [(-0.78, 0.9, SZ - 0.22), (-0.95, 0.9, SZ - 0.22), (-0.95, 0.9, SZ + 0.22), (-0.78, 0.9, SZ + 0.22)], 0.01, CHROME)
# sidecar windscreen
bm = bmesh.new()
rows = []
for i in range(5):
    t = i / 4
    row = []
    for j in range(7):
        u = (j / 6) * 2 - 1
        row.append(bm.verts.new(B(0.4 - t * 0.05 - u * u * 0.07, 0.9 + t * 0.26, SZ + u * 0.27)))
    rows.append(row)
for i in range(4):
    for j in range(6):
        bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
sws = mesh_from_bm(bm, 'sidecar_screen', GL)
add_mod(sws, 'SOLIDIFY', thickness=0.006)
wheel(-0.3, SZ + 0.42, 0.28)
torus('fender_s', (-0.3, 0.29, SZ + 0.42), 0.33, 0.05, PAINT, axis='z', arc=0.42, start=0.3 * math.pi)
for x, z in ((0.7, SZ - 0.33), (0.7, SZ + 0.33)):
    sphere('indicator', (x, 0.62, z), (0.04, 0.035, 0.035), AMB)
sphere('side_tail', (-0.86, 0.62, SZ + 0.3), (0.02, 0.03, 0.04), RED)
# chassis links bike <-> sidecar
for x in (-0.5, 0.3):
    tube('link', [(x, 0.35, 0.05), (x, 0.36, SZ - 0.2)], 0.02, BLK)
box('step', (0.0, 0.26, SZ - 0.32), (0.3, 0.03, 0.12), RUB, bevel=0.008)
export(os.path.join(outdir, 'moto.glb'))
