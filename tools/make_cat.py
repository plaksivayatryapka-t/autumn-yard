"""Build a rigged cat mesh in Blender (headless) and export it as GLB.

Run:  blender -b --python tools/make_cat.py -- public/models/cat.glb

Approach: union of ellipsoids / tapered limb chains -> voxel remesh (fuses into one
watertight surface) -> smoothing (softens the seams) -> decimate -> armature with
automatic (bone heat) weights. Coordinates below are "game" coords in metres:
x = left, y = up, z = forward. Blender is Z-up / -Y forward, converted by B().
"""
import sys, json, math
import bpy, bmesh
from mathutils import Vector, Matrix, Quaternion

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'cat.glb'


def B(x, y, z):  # game (x, up, fwd) -> blender (x, -fwd, up)
    return Vector((x, -z, y))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bm = bmesh.new()


def ellipsoid(c, r, rot=(0, 0, 0), seg=48):
    """c, r in game coords; rot = euler (pitch about x, yaw about up, roll about fwd) radians."""
    m = Matrix.Translation(B(*c))
    # rotations in game space -> blender: pitch about x stays x; yaw about up -> blender z;
    # roll about fwd -> blender -y
    m = m @ Matrix.Rotation(rot[1], 4, 'Z') @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(-rot[2], 4, 'Y')
    m = m @ Matrix.Diagonal((r[0], r[2], r[1], 1.0))
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0, matrix=m)


def chain(pts, radii, steps=None):
    """Tapered limb: a truncated cone per segment plus a sphere at every joint."""
    for i, p in enumerate(pts):
        ellipsoid(p, (radii[i],) * 3, seg=32)
    for i in range(len(pts) - 1):
        a, b = B(*pts[i]), B(*pts[i + 1])
        d = b - a
        geom = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32,
                                     radius1=radii[i], radius2=radii[i + 1], depth=d.length)
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        for v in geom['verts']:
            v.co = q @ v.co + (a + b) / 2


def catmull(table, t):
    """Catmull-Rom through evenly spaced samples, t in [0,1]."""
    n = len(table) - 1
    x = t * n
    i = min(int(x), n - 1)
    f = x - i
    p0, p1, p2, p3 = table[max(i - 1, 0)], table[i], table[i + 1], table[min(i + 2, n)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f ** 3)


def torso():
    """Lofted body tube from a side/top profile, superellipse cross-sections."""
    zs = [-0.215, -0.17, -0.12, -0.06, 0.0, 0.06, 0.11, 0.15, 0.18, 0.2]
    back = [0.29, 0.322, 0.336, 0.333, 0.331, 0.337, 0.346, 0.352, 0.34, 0.3]
    belly = [0.228, 0.18, 0.168, 0.176, 0.18, 0.174, 0.168, 0.172, 0.192, 0.232]
    half = [0.028, 0.058, 0.071, 0.066, 0.063, 0.071, 0.075, 0.068, 0.052, 0.026]
    rings, seg = 70, 56
    verts = []
    for k in range(rings + 1):
        t = k / rings
        z = catmull(zs, t); yt = catmull(back, t); yb = catmull(belly, t); w = catmull(half, t)
        yc, h = (yt + yb) / 2, (yt - yb) / 2
        ring = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            c, sn = math.cos(a), math.sin(a)
            e = 2.0 / 2.3
            x = w * math.copysign(abs(c) ** e, c)
            y = yc + h * math.copysign(abs(sn) ** e, sn)
            ring.append(bm.verts.new(B(x, y, z)))
        verts.append(ring)
    for k in range(rings):
        for j in range(seg):
            a, b2 = verts[k][j], verts[k][(j + 1) % seg]
            c2, d2 = verts[k + 1][(j + 1) % seg], verts[k + 1][j]
            bm.faces.new((a, b2, c2, d2))
    for ring in (verts[0], verts[-1]):
        bm.faces.new(ring if ring is verts[-1] else list(reversed(ring)))


def ear(base, tip, width, thick):
    """Flattened triangular ear: a 3-sided cone from base towards tip."""
    base, tip = Vector(base), Vector(tip)
    d = tip - base
    length = d.length
    geom = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=3, radius1=width / 2, radius2=0.002, depth=length)
    verts = geom['verts']
    # cone is along blender Z, centred at origin; flatten along blender Y (game fwd) then aim
    for v in verts:
        v.co.y *= thick / (width / 2)
        v.co.z += length / 2
    up = Vector((0, 0, 1))
    q = up.rotation_difference(B(*d).normalized())
    for v in verts:
        v.co = q @ v.co + B(*base)


# ---------------- body ----------------
torso()
ellipsoid((0, 0.235, 0.15), (0.05, 0.065, 0.05))          # chest front (bib)
for s in (-1, 1):
    ellipsoid((s * 0.04, 0.262, 0.1), (0.04, 0.075, 0.058), rot=(0.25, 0, 0))   # shoulder blade
    ellipsoid((s * 0.044, 0.215, -0.11), (0.042, 0.082, 0.072), rot=(-0.35, 0, 0))   # thigh muscle
chain([(0, 0.285, 0.11), (0, 0.322, 0.16), (0, 0.35, 0.196)], [0.074, 0.068, 0.058])  # neck

# ---------------- head ----------------
# head parts are authored around HO and placed at HN, scaled by HS (bigger head, shorter neck)
HO, HN, HS = Vector((0, 0.388, 0.245)), Vector((0, 0.368, 0.222)), 1.12


def hp(p):
    return tuple(HN + (Vector(p) - HO) * HS)


def hr(r):
    return tuple(x * HS for x in r)


HC = tuple(HN)
# head is built from metaballs (smooth natural blending), offsets relative to HN
HSC = 1.0  # overall head scale (photo: the head is fairly small next to the body)
# wedge-shaped face from the reference photo: narrow muzzle, moderate cheeks, long nose bridge
HEAD_PARTS = [
    ((0, 0.01, -0.006), (0.055, 0.05, 0.056)),       # cranium
    ((0, 0.012, -0.03), (0.047, 0.043, 0.04)),       # occiput
    ((0.029, -0.015, 0.012), (0.031, 0.026, 0.028)),  # cheeks
    ((-0.029, -0.015, 0.012), (0.031, 0.026, 0.028)),
    ((0, -0.022, 0.04), (0.02, 0.015, 0.024)),       # muzzle
    ((0.01, -0.025, 0.05), (0.011, 0.0105, 0.012)),  # whisker pads
    ((-0.01, -0.025, 0.05), (0.011, 0.0105, 0.012)),
    ((0, -0.002, 0.04), (0.012, 0.013, 0.022)),      # nose bridge
    ((0, -0.012, 0.053), (0.0085, 0.008, 0.012)),    # nose leather base
    ((0, -0.037, 0.036), (0.01, 0.007, 0.012)),      # chin
]
EYE_X, EYE_Y, EYE_Z = 0.025, 0.005, 0.04
# negative elements carve sockets so the eyes sit in the head instead of on it
EYE_SOCKETS = [((s * EYE_X, EYE_Y, EYE_Z + 0.008), (0.012, 0.0095, 0.011)) for s in (1, -1)]

# ---------------- legs ----------------
LEGS = {}
for s, side in ((1, 'L'), (-1, 'R')):
    fx, hx = s * 0.046, s * 0.052
    front = [(fx, 0.245, 0.12), (fx, 0.128, 0.098), (fx, 0.032, 0.115), (fx, 0.012, 0.14)]
    hind = [(hx, 0.235, -0.12), (hx, 0.142, -0.068), (hx, 0.07, -0.158), (hx, 0.014, -0.136), (hx, 0.01, -0.112)]
    chain(front[:3], [0.042, 0.029, 0.021])
    ellipsoid((fx, 0.017, 0.133), (0.025, 0.017, 0.03))     # front paw
    chain(hind[:4], [0.05, 0.033, 0.021, 0.018])
    ellipsoid((hx, 0.016, -0.118), (0.023, 0.016, 0.031))     # hind paw
    LEGS[side] = (front, hind)

# ---------------- tail ----------------
TB = Vector((0, 0.265, -0.195))
TD = Vector((0, -0.5, -0.866)).normalized()
TL = 0.34
tail_pts = [TB + TD * (TL * i / 10) for i in range(11)]
chain([tuple(p) for p in tail_pts], [0.033 - 0.0008 * i for i in range(11)])

me = bpy.data.meshes.new('CatBody')
bm.to_mesh(me)
bm.free()
body = bpy.data.objects.new('CatBody', me)
scene.collection.objects.link(body)
bpy.context.view_layer.objects.active = body
body.select_set(True)

mb = bpy.data.metaballs.new('HeadMB')
mb.resolution = 0.0018
mb.render_resolution = 0.0018
mb.threshold = 0.6
mbo = bpy.data.objects.new('HeadMB', mb)
scene.collection.objects.link(mbo)
for off, r in HEAD_PARTS:
    e = mb.elements.new()
    e.type = 'ELLIPSOID'
    e.co = B(*(HN + Vector(off) * HSC))
    m = max(r)
    e.radius = m * HSC / 0.672
    e.size_x, e.size_y, e.size_z = r[0] / m, r[2] / m, r[1] / m
    e.stiffness = 2.0
for off, r in EYE_SOCKETS:
    e = mb.elements.new()
    e.type = 'ELLIPSOID'
    e.use_negative = True
    e.co = B(*(HN + Vector(off) * HSC))
    m = max(r)
    e.radius = m * HSC / 0.672
    e.size_x, e.size_y, e.size_z = r[0] / m, r[2] / m, r[1] / m
    e.stiffness = 2.0
bpy.ops.object.select_all(action='DESELECT')
mbo.select_set(True)
bpy.context.view_layer.objects.active = mbo
bpy.ops.object.convert(target='MESH')
head_obj = bpy.context.view_layer.objects.active
bpy.ops.object.select_all(action='DESELECT')
head_obj.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
me = body.data

# fuse + smooth
me.remesh_voxel_size = 0.0025
me.remesh_voxel_adaptivity = 0.0
bpy.ops.object.voxel_remesh()
sm = body.modifiers.new('smooth', 'LAPLACIANSMOOTH')
sm.iterations = 25
sm.lambda_factor = 0.8
sm.use_volume_preserve = True
bpy.ops.object.modifier_apply(modifier='smooth')
cs = body.modifiers.new('csmooth', 'SMOOTH')
cs.factor = 0.5
cs.iterations = 6
bpy.ops.object.modifier_apply(modifier='csmooth')
dec = body.modifiers.new('dec', 'DECIMATE')
dec.ratio = min(1.0, 24000 / max(1, len(me.polygons)))
bpy.ops.object.modifier_apply(modifier='dec')


def make_ear(side):
    """Cupped ear plate with thickness, game coords, joined after smoothing."""
    em = bmesh.new()
    n = 10
    hw, h = 0.03, 0.076
    rows = []
    for i in range(n + 1):
        t = i / n
        w = hw * (1 - t) ** 0.9
        cx = 0.006 * t  # tip leans outward a little
        row = []
        for j in range(n + 1):
            u = (j / n) * 2 - 1
            x, y = cx + u * w, t * h
            z = 0.006 * (u * u) * (1 - t * 0.6)  # cupped: edges forward
            row.append(em.verts.new((x, y, z)))
        rows.append(row)
    for i in range(n):
        for j in range(n):
            em.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    emesh = bpy.data.meshes.new('ear')
    em.to_mesh(emesh)
    em.free()
    eo = bpy.data.objects.new('ear', emesh)
    scene.collection.objects.link(eo)
    sol = eo.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.008
    sol.offset = -1
    bpy.ops.object.select_all(action='DESELECT')
    eo.select_set(True)
    bpy.context.view_layer.objects.active = eo
    bpy.ops.object.modifier_apply(modifier='sol')
    sub = eo.modifiers.new('sub', 'SUBSURF')
    sub.levels = 1
    bpy.ops.object.modifier_apply(modifier='sub')
    # orient in game space then convert to blender space
    rot = (Matrix.Rotation(side * 0.32, 4, 'Y') @ Matrix.Rotation(-0.18, 4, 'X') @ Matrix.Rotation(-side * 0.24, 4, 'Z'))
    base = HN + Vector((side * 0.03, 0.036, -0.004)) * HSC
    if side < 0:
        for v in emesh.vertices:
            v.co.x = -v.co.x
        emesh.flip_normals()
    for v in emesh.vertices:
        g = rot @ v.co + base
        v.co = B(g.x, g.y, g.z)
    return eo


ears = [make_ear(1), make_ear(-1)]
bpy.ops.object.select_all(action='DESELECT')
for eo in ears:
    eo.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
me = body.data
bpy.ops.object.shade_smooth()
print('CAT FACES', len(me.polygons), 'VERTS', len(me.vertices))

# ---------------- armature ----------------
arm_data = bpy.data.armatures.new('CatRig')
rig = bpy.data.objects.new('CatRig', arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def bone(name, head, tail, parent=None, connect=False):
    b = eb.new(name)
    b.head = B(*head)
    b.tail = B(*tail)
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    # lateral axis = game x for every bone, so the runtime can bend in the sagittal plane
    b.align_roll(Vector((0, -1, 0)) if abs(b.vector.normalized().z) > 0.7 else Vector((0, 0, 1)))
    return b


bone('root', (0, 0, 0), (0, 0, 0.08))
bone('hips', (0, 0.255, -0.12), (0, 0.262, 0.0), 'root')
bone('spine', (0, 0.262, 0.0), (0, 0.272, 0.125), 'hips', True)
bone('neck', (0, 0.285, 0.12), tuple(HN + Vector((0, -0.02, -0.03))), 'spine')
bone('head', tuple(HN + Vector((0, -0.02, -0.03))), tuple(HN + Vector((0, 0.0, 0.06))), 'neck', True)
for side, sx in (('L', 1), ('R', -1)):
    eb_base = HN + Vector((sx * 0.03, 0.038, -0.004)) * HSC
    bone(f'ear_{side}', tuple(eb_base), tuple(eb_base + Vector((sx * 0.016, 0.064, -0.012))), 'head')
for side in ('L', 'R'):
    front, hind = LEGS[side]
    bone(f'upperarm_{side}', front[0], front[1], 'spine')
    bone(f'forearm_{side}', front[1], front[2], f'upperarm_{side}', True)
    bone(f'fpaw_{side}', front[2], front[3], f'forearm_{side}', True)
    bone(f'thigh_{side}', hind[0], hind[1], 'hips')
    bone(f'shin_{side}', hind[1], hind[2], f'thigh_{side}', True)
    bone(f'foot_{side}', hind[2], hind[3], f'shin_{side}', True)
    bone(f'toes_{side}', hind[3], hind[4], f'foot_{side}', True)
prev = 'hips'
for i in range(10):
    bone(f'tail_{i}', tuple(tail_pts[i]), tuple(tail_pts[i + 1]), prev, i > 0)
    prev = f'tail_{i}'
bpy.ops.object.mode_set(mode='OBJECT')

# skin with automatic weights
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
vg_ok = sum(1 for g in body.vertex_groups)
print('CAT VERTEX GROUPS', vg_ok)

# export
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=True, export_animations=False,
    export_skins=True, export_yup=True, export_apply=False, export_materials='NONE',
)
meta = {
    'headCenter': list(HC),
    'eyes': [list(HN + Vector((s * EYE_X, EYE_Y, EYE_Z)) * HSC) for s in (1, -1)],
    'nose': list(HN + Vector((0, -0.013, 0.0645)) * HSC),
    'mouth': list(HN + Vector((0, -0.03, 0.057)) * HSC),
    'tailBase': list(TB),
    'whiskers': [list(HN + Vector((s * 0.014, -0.025, 0.06)) * HSC) for s in (1, -1)],
    'headScale': HS,
}
with open(out.replace('.glb', '.json'), 'w') as f:
    json.dump(meta, f, indent=1)
print('CAT EXPORTED', out)
