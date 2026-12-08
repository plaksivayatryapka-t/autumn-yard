"""Turn the "Walking Cat" sculpt (Lali3d, CC BY-NC-SA 4.0, printables.com/model/1453027)
into the game's rigged cat.

Run:  blender -b --python tools/make_cat_sculpt.py -- walkingcat.stl public/models/cat.glb [stage]

The sculpt is frozen mid-stride, so the cat is rebuilt symmetric from its neutral limbs:
  front half  <- left side (its front-left leg is straight) mirrored to the right
  rear half   <- right side (its hind-right leg is straight) mirrored to the left
The raised, curled tail is cut off and replaced by a straight tube the runtime can bend.
Pieces are fused with a voxel remesh, seams smoothed, eye sockets carved for the runtime
eyes, then decimated, rigged with the same bone names as tools/make_cat.py and exported.

Sculpt coordinates are millimetres: x = left, y = back (nose at -47), z = up (ground 1.2).
Game coordinates are metres: x = left, y = up, z = forward. Blender is Z-up / -Y forward.
"""
import sys, json, math
import bpy, bmesh
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[0], args[1]
stage = args[2] if len(args) > 2 else 'all'

K = 0.0068          # metres per sculpt millimetre (nose-to-tail-base ~0.5 m)
GROUND = 1.2        # sculpt z of the paw soles


def G(sx, sy, sz):  # sculpt mm -> game metres
    return Vector((sx * K, (sz - GROUND) * K, -sy * K - 0.0254))


def B(x, y, z):  # game -> blender
    return Vector((x, -z, y))


def SB(sx, sy, sz):
    return B(*G(sx, sy, sz))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def remesh(o, size):
    activate(o)
    o.data.remesh_voxel_size = size
    o.data.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()


# ---------------- import + convert to game scale ----------------
bpy.ops.wm.stl_import(filepath=src)
cat = bpy.context.selected_objects[0]
cat.name = 'CatBody'
for v in cat.data.vertices:
    v.co = SB(*v.co)
remesh(cat, 0.0012)  # watertight, so plane cuts can be capped
print('REMESHED', len(cat.data.polygons))


def piece(name, cuts, mirror):
    """Copy of the cat cut by half-spaces [(point, normal)] (normal side removed), caps filled."""
    me = cat.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    for co, no in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                               plane_co=co, plane_no=Vector(no).normalized(), clear_outer=True)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    if mirror:
        for v in bm.verts:
            v.co.x = -v.co.x
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


YCUT = SB(0, -5, 0).y          # front/rear split, just behind the front legs
OV = 0.0015                     # overlap so the pieces fuse
tail_p0 = SB(0, 24, 41.5)       # tail root: top junction with the back ...
tail_n = Vector((0, 6.5, 7.0))  # ... plane normal pointing into the tail (sculpt y,z == blender y,z directions)
front = [(Vector((-OV, 0, 0)), (-1, 0, 0)), (Vector((0, YCUT + OV, 0)), (0, 1, 0))]
rear = [(Vector((OV, 0, 0)), (1, 0, 0)), (Vector((0, YCUT - OV, 0)), (0, -1, 0)), (tail_p0, tail_n)]
parts = [piece('fL', front, False), piece('fR', front, True), piece('rR', rear, False), piece('rL', rear, True)]
bpy.data.objects.remove(cat)

# ---------------- new tail: straight tapered tube along the runtime's rest direction ----------------
TB = G(0, 27.5, 35.5)
TD = Vector((0, -0.5, -0.866)).normalized()
TL = 0.30
tail_pts = [TB + TD * (TL * i / 10) for i in range(11)]
tail_r = [0.029, 0.027, 0.026] + [0.026 - 0.0006 * i for i in range(3, 11)]
tbm = bmesh.new()
for i, p in enumerate(tail_pts):
    m = __import__('mathutils').Matrix.Translation(B(*p))
    bmesh.ops.create_uvsphere(tbm, u_segments=32, v_segments=16, radius=tail_r[i], matrix=m)
for i in range(10):
    a, b = B(*tail_pts[i]), B(*tail_pts[i + 1])
    d = b - a
    geom = bmesh.ops.create_cone(tbm, cap_ends=True, cap_tris=False, segments=32,
                                 radius1=tail_r[i], radius2=tail_r[i + 1], depth=d.length)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    for v in geom['verts']:
        v.co = q @ v.co + (a + b) / 2
tme = bpy.data.meshes.new('tail')
tbm.to_mesh(tme)
tbm.free()
tail = bpy.data.objects.new('tail', tme)
scene.collection.objects.link(tail)
parts.append(tail)

bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
cat = bpy.context.view_layer.objects.active
cat.name = 'CatBody'
remesh(cat, 0.0012)  # union of the overlapping pieces

# ---------------- smooth only the seams ----------------
tb_bl = B(*TB)


def smooth_where(weight, kind, iters, factor):
    vg = cat.vertex_groups.new(name='seam')
    for v in cat.data.vertices:
        w = weight(v.co)
        if w > 0:
            vg.add([v.index], min(1.0, w), 'REPLACE')
    m = cat.modifiers.new('seam', kind)
    m.iterations = iters
    if kind == 'SMOOTH':
        m.factor = factor
    else:
        m.lambda_factor = factor
        m.use_volume_preserve = True
    m.vertex_group = 'seam'
    activate(cat)
    bpy.ops.object.modifier_apply(modifier='seam')
    cat.vertex_groups.clear()


smooth_where(lambda c: 1 - abs(c.x) / 0.006, 'LAPLACIANSMOOTH', 10, 0.6)        # mirror plane
smooth_where(lambda c: max(1 - abs(c.y - YCUT) / 0.03,                          # front/rear split
                           1 - (c - tb_bl).length / 0.07), 'SMOOTH', 60, 0.9)   # tail root

bpy.ops.object.shade_smooth()
print('SYM FACES', len(cat.data.polygons))
if stage == 'mesh':
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False, export_materials='NONE')
    print('MESH EXPORTED', out)
    sys.exit(0)

# ---------------- landmarks (sculpt mm, read off orthographic renders) ----------------
HEADC = Vector((0, 0.281, 0.222))  # coat shader's head frame: eyes at ~(+-0.026, 0.004, 0.042)
EYE_R = float(args[3]) if len(args) > 3 else 0.0085
from mathutils.bvhtree import BVHTree
_bvh = BVHTree.FromObject(cat, bpy.context.evaluated_depsgraph_get())


def surf(p, d):
    """First surface point hit by a ray coming from far along game direction d towards game point p."""
    d = Vector(d).normalized()
    hit = _bvh.ray_cast(B(*(p + d * 0.2)), B(*(-d)))[0]
    assert hit is not None, p
    return Vector((hit.x, hit.z, -hit.y))  # blender -> game


# eyeballs sit behind the sculpted eye bulges (measured in front/side renders), looking
# forward and a little outward; the bulge itself is carved away below
EYE_DIR = [Vector((s * 0.16, 0.05, 1)).normalized() for s in (1, -1)]
EYE_SURF = [surf(G(s * 3.44, -40, 43.0), EYE_DIR[i]) for i, s in enumerate((1, -1))]
EYES = [EYE_SURF[i] - EYE_DIR[i] * (EYE_R * 1.0) for i in range(2)]
NOSE = surf(G(0, -40, 39.4), (0, 0, 1))
MOUTH = surf(G(0, -40, 36.9), (0, 0, 1))
WHISK = [surf(G(s * 2.1, -40, 38.2), (s * 0.3, 0, 1)) for s in (1, -1)]
print('EYE SURF', [tuple(round(c, 4) for c in e) for e in EYE_SURF], 'NOSE', tuple(round(c, 4) for c in NOSE))


def leg_x(y0, y1, z0, z1):
    """Mean |x| of the surface in a box (sculpt mm), i.e. the leg's centre line."""
    lo, hi = G(0, y1, z0), G(0, y0, z1)
    xs = [abs(v.co.x) for v in cat.data.vertices
          if lo.y < v.co.z < hi.y and lo.z < -v.co.y < hi.z]
    return sum(xs) / max(1, len(xs)) / K


FX = leg_x(-20, -10, 6, 14)
HX = leg_x(18, 30, 6, 12)
print('LEG X mm', round(FX, 2), round(HX, 2))

# ---------------- eye sockets for the runtime eyes ----------------
dec = cat.modifiers.new('dec', 'DECIMATE')
dec.ratio = 90000 / len(cat.data.polygons)
activate(cat)
bpy.ops.object.modifier_apply(modifier='dec')
# bone-heat weighting fails on the boolean-cut mesh: weight a clean copy, transfer later
clean = cat.copy()
clean.data = cat.data.copy()
scene.collection.objects.link(clean)
for e in EYES:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=EYE_R * 1.02, location=B(*e))
    sph = bpy.context.active_object
    bo = cat.modifiers.new('eye', 'BOOLEAN')
    bo.operation = 'DIFFERENCE'
    bo.solver = 'EXACT'
    bo.object = sph
    activate(cat)
    bpy.ops.object.modifier_apply(modifier='eye')
    bpy.data.objects.remove(sph)

dec = cat.modifiers.new('dec', 'DECIMATE')
dec.ratio = 30000 / len(cat.data.polygons)
activate(cat)
bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.shade_smooth()
print('CAT FACES', len(cat.data.polygons), 'VERTS', len(cat.data.vertices))

# ---------------- armature (same names/conventions as tools/make_cat.py) ----------------
arm_data = bpy.data.armatures.new('CatRig')
rig = bpy.data.objects.new('CatRig', arm_data)
scene.collection.objects.link(rig)
activate(rig)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def bone(name, head, tail, parent=None, connect=False):
    b = eb.new(name)
    b.head = B(*head)
    b.tail = B(*tail)
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    b.align_roll(Vector((0, -1, 0)) if abs(b.vector.normalized().z) > 0.7 else Vector((0, 0, 1)))
    return b


bone('root', (0, 0, 0), (0, 0, 0.08))
bone('hips', G(0, 22, 34), G(0, 0, 35.5), 'root')
bone('spine', G(0, 0, 35.5), G(0, -20, 36), 'hips', True)
bone('neck', G(0, -21, 35), G(0, -32, 40.5), 'spine')
bone('head', G(0, -32, 40.5), G(0, -44.5, 42), 'neck', True)
for side, s in (('L', 1), ('R', -1)):
    bone(f'ear_{side}', G(s * 5.4, -36.2, 48.2), G(s * 6.6, -35, 54), 'head')
for side, s in (('L', 1), ('R', -1)):
    fx, hx = s * FX, s * HX
    bone(f'upperarm_{side}', G(fx, -20, 29), G(fx, -14, 21.5), 'spine')
    bone(f'forearm_{side}', G(fx, -14, 21.5), G(fx, -14.5, 5.5), f'upperarm_{side}', True)
    bone(f'fpaw_{side}', G(fx, -14.5, 5.5), G(fx, -18.5, 2), f'forearm_{side}', True)
    bone(f'thigh_{side}', G(hx, 22, 31), G(hx, 15, 21), 'hips')
    bone(f'shin_{side}', G(hx, 15, 21), G(hx, 24.5, 13.5), f'thigh_{side}', True)
    bone(f'foot_{side}', G(hx, 24.5, 13.5), G(hx, 21.5, 3.5), f'shin_{side}', True)
    bone(f'toes_{side}', G(hx, 21.5, 3.5), G(hx, 18, 2), f'foot_{side}', True)
prev = 'hips'
for i in range(10):
    bone(f'tail_{i}', tail_pts[i], tail_pts[i + 1], prev, i > 0)
    prev = f'tail_{i}'
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
clean.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('CLEAN unweighted', sum(1 for v in clean.data.vertices if not v.groups))
for vg in clean.vertex_groups:
    cat.vertex_groups.new(name=vg.name)
dt = cat.modifiers.new('dt', 'DATA_TRANSFER')
dt.object = clean
dt.use_vert_data = True
dt.data_types_verts = {'VGROUP_WEIGHTS'}
dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'
dt.layers_vgroup_select_dst = 'NAME'
activate(cat)
bpy.ops.object.modifier_apply(modifier='dt')
bpy.data.objects.remove(clean)
bpy.ops.object.select_all(action='DESELECT')
cat.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE')
print('CAT VERTEX GROUPS', len(cat.vertex_groups), 'unweighted',
      sum(1 for v in cat.data.vertices if not v.groups))

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=True, export_animations=False,
    export_skins=True, export_yup=True, export_apply=False, export_materials='NONE',
)
meta = {
    'source': 'Walking Cat by Lali3d (printables.com/model/1453027), CC BY-NC-SA 4.0; modified',
    'headCenter': list(HEADC),
    'eyes': [list(e) for e in EYES],
    'eyeR': EYE_R,
    'eyeDir': [list(d) for d in EYE_DIR],
    'nose': list(NOSE),
    'mouth': list(MOUTH),
    'tailBase': list(TB),
    'whiskers': [list(w) for w in WHISK],
    'headScale': 1.0,
}
with open(out.replace('.glb', '.json'), 'w') as f:
    json.dump(meta, f, indent=1)
print('CAT EXPORTED', out)
