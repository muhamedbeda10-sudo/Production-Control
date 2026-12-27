# The opening's pictures: logo.py <out dir> <px across> <samples> [frames, ..]
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix
out, W, spp = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
ONLY = [int(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None
import json
D = bpy.data

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return tuple(x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in c) + (1,)

def mat(name, hexc, metal=0, rough=.35, coat=0, trans=0, emit=0, ior=1.45):
    m = D.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; i = b.inputs
    i['Base Color'].default_value = lin(hexc); i['Metallic'].default_value = metal; i['Roughness'].default_value = rough
    i['Coat Weight'].default_value = coat; i['Coat Roughness'].default_value = .06; i['Transmission Weight'].default_value = trans; i['IOR'].default_value = ior
    if emit: i['Emission Color'].default_value = lin(hexc); i['Emission Strength'].default_value = emit
    return m

def obj(me, m, loc=(0,0,0), rot=(0,0,0), bevel=0, seg=4, smooth=True):
    o = D.objects.new('o', me); bpy.context.scene.collection.objects.link(o); o.location = loc; o.rotation_euler = rot
    me.materials.append(m)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = .6; b.harden_normals = True
    o.parent = ROOT; return o

def box(d, loc, m, bevel=.05, rot=(0,0,0)):
    me = D.meshes.new('m'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=d, verts=bm.verts); bm.to_mesh(me); bm.free()
    return obj(me, m, loc, rot, min(bevel, min(d)*.49))

def lathe(prof, loc, m, rot=(0,0,0), n=64):
    """prof: (radius, height) from the foot up"""
    me = D.meshes.new('m'); V = []; F = []
    for r, z in prof:
        V += [(r*math.cos(2*math.pi*k/n), r*math.sin(2*math.pi*k/n), z) for k in range(n)]
    for a in range(len(prof)-1):
        for k in range(n): F.append((a*n+k, a*n+(k+1)%n, (a+1)*n+(k+1)%n, (a+1)*n+k))
    me.from_pydata(V, [], F); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = obj(me, m, loc, rot); e = o.modifiers.new('e', 'EDGE_SPLIT'); e.split_angle = .7; return o

def cyl(r, h, loc, m, rot=(0,0,0), b=.04, n=64):
    b = min(b, r*.45, h*.45); arc = [(r-b+b*math.sin(t*math.pi/10), b-b*math.cos(t*math.pi/10)) for t in range(6)]
    p = [(0, 0)] + arc + [(x, h-z) for x, z in reversed(arc)] + [(0, h)]
    return lathe([(x, z-h/2) for x, z in p], loc, m, rot, n)

def ring(R, r, loc, m, rot=(0,0,0)):
    return lathe([(R+r*math.cos(t*math.pi/12), r*math.sin(t*math.pi/12)) for t in range(25)], loc, m, rot, 80)

def flat(pts, h, loc, m, rot=(0,0,0), bevel=.04):
    me = D.meshes.new('m'); bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y, -h/2)) for x, y in pts])
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0, h), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return obj(me, m, loc, rot, bevel, 3)


# The opening: the logo's three letters, cut from thick steel, come out of the depth and stand as the logo is.
FRAMES = 27; FPS = 30
bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene
ROOT = D.objects.new('root', None); s.collection.objects.link(ROOT)
face = mat('face', '#1a8150', .15, .32, .8); K = 1/160
L = [];
for pts in json.load(open(__file__.replace('logo.py', 'letters.json'))):
    P = [((x-833)*K, (318-y)*K) for x, y in pts]; cx = sum(p[0] for p in P)/len(P)
    if sum(P[i-1][0]*P[i][1]-P[i][0]*P[i-1][1] for i in range(len(P))) < 0: P.reverse()
    o = flat([(x-cx, y) for x, y in P], .9, (cx, 0, 0), face, (math.pi/2, 0, 0), .07); L.append((o, cx))
def ease(t): t = max(0, min(1, t)); c = 1.25; return 1+(c+1)*(t-1)**3+c*(t-1)**2
FROM = [((-3.4, 2, -.6), (.35, -1.7)), ((.3, 1.5, 3.6), (1.5, 0)), ((3.4, 2, -.6), (.35, 1.7))]
s.render.engine = 'CYCLES'; c = s.cycles; c.samples = spp; c.use_denoising = True; c.max_bounces = 6; s.render.use_persistent_data = True
s.render.film_transparent = True; s.render.resolution_x = W; s.render.resolution_y = W//2; s.view_settings.view_transform = 'Khronos PBR Neutral'; s.render.image_settings.color_mode = 'RGBA'
w = D.worlds.new('w'); s.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']
tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
e = ramp.color_ramp.elements; e[0].color = (.3, .33, .35, 1); e[1].position = .75; e[1].color = (.8, .85, .9, 1); bg.inputs[1].default_value = .8
def lamp(loc, size, power, col=(1, 1, 1)):
    l = D.lights.new('l', 'AREA'); l.size = size; l.energy = power; l.color = col; o = D.objects.new('l', l); s.collection.objects.link(o); o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
lamp((-7, -9, 8), 4, 2300, (1, .97, .92)); lamp((8, 3, 6), 3, 2200, (.8, .95, 1)); lamp((0, 6, -5), 5, 1500, (.3, 1, .6))
shine = D.lights.new('s', 'AREA'); shine.shape = 'RECTANGLE'; shine.size = .9; shine.size_y = 9; shine.energy = 1500; so = D.objects.new('s', shine); s.collection.objects.link(so)
cam = D.cameras.new('c'); co = D.objects.new('c', cam); s.collection.objects.link(co); s.camera = co; cam.sensor_width = 36; cam.lens = 60
for f in (ONLY or range(FRAMES)):
    t = f/(FRAMES-1)
    for i, (o, cx) in enumerate(L):
        k = ease((t-i*.09)/.8); (dx, dy, dz), (rx, rz) = FROM[i]; q = 1-k
        o.location = (cx+dx*q, dy*q, dz*q); o.rotation_euler = (math.pi/2+rx*q, 0, rz*q)
    # the eye comes round to the front, a little above it so that the thickness stays seen
    a = ease(t); co.location = Vector((-2.6*(1-a)-1.1*a, -22, 4*(1-a)+2.3*a)); co.rotation_euler = (Vector((0, 0, 0))-co.location).to_track_quat('-Z', 'Y').to_euler()
    x = -14+28*max(0, min(1, (t-.35)/.65)); so.location = (x, -9, 1); so.rotation_euler = (Vector((x*.55, 0, 0))-so.location).to_track_quat('-Z', 'Y').to_euler()  # a gleam runs over the faces
    s.render.filepath = f'{out}/{f:03d}.png'; bpy.ops.render.render(write_still=True)
