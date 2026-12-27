# The menu's signs, modelled and rendered: signs.py <out dir> <px> <samples> <style,..> <sign,..> <rest|lit,..>
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix
out, px, spp, styles, names, states = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), *[a.split(',') for a in sys.argv[4:7]]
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

UP = math.pi/2
def today(M):
    t = -.2; R = lambda x, y, z: Matrix.Rotation(t, 4, 'X') @ Vector((x, y, z)); T = (t, 0, 0)
    P = lambda d, l, m, b=.05: box(d, R(*l), m, b, T)
    P((2.3, .34, 2.1), (0, .06, 0), M['deep'], .13); P((2.1, .2, 1.9), (0, -.14, -.03), M['paper'], .08)
    P((2.3, .44, .56), (0, -.06, .83), M['main'], .12)
    for x in (-.62, .62):
        P((.16, .1, .2), (x, -.29, .83), M['deep'], .04); ring(.2, .062, R(x, -.12, 1.1), M['warm'], (0, UP, 0))
    for r in range(3):
        for c in range(4):
            on = (r, c) == (1, 2); x, z = -.69+c*.46, .22-r*.46
            if on: P((.46, .2, .46), (x, -.3, z), M['glow'], .09)
            else: P((.32, .1, .32), (x, -.25, z), M['main'] if r*4+c < 6 else M['cell'], .06)

def orders(M):
    box((2.3, .22, .24), (0, -.42, -1.12), M['deep'], .04); box((2.3, .22, .24), (0, .42, -1.12), M['deep'], .04)
    box((2.0, 1.15, 1.45), (0, 0, -.28), M['main'], .1)
    for k in range(6): box((.13, .34, 1.16), (-.78+k*.312, -.7, -.3), M['main'], .05)
    for k in range(3): box((.34, .13, 1.16), (1.12, -.36+k*.36, -.3), M['main'], .05)
    for z in (.12, -.72): box((1.8, .07, .09), (0, -.8, z), M['deep'], .03)
    box((2.24, 1.42, .17), (0, 0, .5), M['deep'], .06)
    prof = [(0, 0), (.19, 0)]
    for k in range(4): prof += [(.12, .07+k*.17), (.225, .12+k*.17), (.225, .15+k*.17), (.12, .2+k*.17)]
    prof += [(.1, .78), (0, .78)]
    for x in (-.66, 0, .66):
        cyl(.22, .1, (x, -.32, .62), M['steel']); lathe(prof, (x, -.32, .64), M['china']); cyl(.075, .3, (x, -.32, 1.52), M['warm'], b=.03)
    cyl(.27, 1.8, (0, .42, 1.02), M['main'], (0, UP, 0), .12)
    for x in (-.55, .55): box((.12, .3, .4), (x, .42, .72), M['deep'], .03)
    cyl(.18, .07, (.93, .42, 1.02), M['glow'], (0, UP, 0), .02)

def plans(M):
    box((2.5, .2, 2.0), (0, 0, .12), M['steel'], .1); box((2.24, .12, 1.74), (0, -.07, .12), M['board'], .06)
    for x in (-.85, .85): box((.18, .8, .16), (x, 0, -1.08), M['steel'], .06); box((.16, .14, .3), (x, 0, -.95), M['steel'], .04)
    for i, (x, w, m) in enumerate([(-.5, 1.0, 'main'), (-.12, 1.24, 'warm'), (.32, .92, 'blue'), (.52, .8, 'main')]):
        z = .73-i*.41; box((w, .24, .29), (x, -.2, z), M[m], .1); cyl(.065, .08, (x-w/2+.15, -.34, z), M['paper'], (UP, 0, 0), .02)
    box((.07, .1, 1.86), (.2, -.36, .12), M['glow'], .03); cyl(.14, .14, (.2, -.36, 1.1), M['glow'], (UP, 0, 0), .05)

def report(M):
    F = (UP, 0, 0)
    cyl(.16, .5, (0, .05, -1.1), M['steel']); lathe([(0, 0), (.62, 0), (.66, .04), (.66, .12), (.6, .17), (.22, .24), (0, .24)], (0, .05, -1.35), M['deep'])
    cyl(1.16, .5, (0, .1, .12), M['main'], F, .12); ring(1.05, .12, (0, -.17, .12), M['steel'], F); cyl(1.0, .1, (0, -.13, .12), M['paper'], F, .02)
    def arc(a, b, m, r0=.62, r1=.86):
        n = 20; A = [math.radians(a+(b-a)*k/n) for k in range(n+1)]
        flat([(r1*math.cos(t), r1*math.sin(t)) for t in A]+[(r0*math.cos(t), r0*math.sin(t)) for t in reversed(A)], .08, (0, -.21, .12), M[m], F, .025)
    arc(212, 152, 'warm'); arc(146, 88, 'main'); arc(82, -32, 'main'); 
    a = math.radians(48); flat([(.8*math.cos(a), .8*math.sin(a)), (.1*math.cos(a+1.7), .1*math.sin(a+1.7)), (.24*math.cos(a+math.pi), .24*math.sin(a+math.pi)), (.1*math.cos(a-1.7), .1*math.sin(a-1.7))], .08, (0, -.31, .12), M['ink'], F, .02)
    cyl(.17, .18, (0, -.33, .12), M['glow'], F, .06); box((.5, .06, .17), (0, -.2, -.36), M['cell'], .03)

def gear(R, n, h, loc, m, turn=0, hole=.38):
    F = (UP, 0, 0); pts = []; d = R*.2
    for k in range(n):
        for f, r in ((-.31, R-d), (-.19, R), (.19, R), (.31, R-d)):
            a = 2*math.pi*(k+f)/n+turn; pts.append((r*math.cos(a), r*math.sin(a)))
    return flat(pts, h, loc, m, F, .05)

def setup(M):
    F = (UP, 0, 0)
    gear(1.12, 9, .46, (-.28, 0, .2), M['main'], .1); ring(.68, .07, (-.28, -.23, .2), M['deep'], F)
    cyl(.5, .6, (-.28, -.02, .2), M['steel'], F, .08); cyl(.3, .66, (-.28, -.03, .2), M['deep'], F, .05); cyl(.17, .72, (-.28, -.04, .2), M['glow'], F, .05)
    gear(.66, 8, .4, (.86, -.1, -.78), M['warm'], .28); cyl(.3, .54, (.86, -.1, -.78), M['steel'], F, .06); cyl(.13, .6, (.86, -.11, -.78), M['ink'], F, .03)

def materials(style, lit):
    g = 1.7 if lit else .45
    if style == 'metal':  # painted steel, copper, porcelain
        M = dict(main=mat('main', '#12a95e', .15, .3, 1), deep=mat('deep', '#0c5c39', .2, .35, .8), warm=mat('warm', '#f5a56c', 1, .3), steel=mat('steel', '#d5dbdd', 1, .24),
            paper=mat('paper', '#f7f7f4', 0, .45, .3), cell=mat('cell', '#b9c2c0', 0, .4, .3), china=mat('china', '#fbf5ea', 0, .12, 1), board=mat('board', '#22282a', .2, .45, .3), blue=mat('blue', '#2f7fd0', .2, .3, 1), ink=mat('ink', '#1c2322', .2, .3, .6))
    elif style == 'glass':  # clear green glass with light inside, silver, copper
        T = dict(trans=1, coat=1); M = dict(main=mat('main', '#7dffbe', 0, .06, ior=1.22, emit=.16, **T), deep=mat('deep', '#2fc381', 0, .1, ior=1.22, emit=.05, **T), warm=mat('warm', '#ffbd8a', 1, .1), steel=mat('steel', '#f1f7f5', 1, .08),
            paper=mat('paper', '#e2fff1', 0, .3, ior=1.12, **T), cell=mat('cell', '#ffffff', 0, .2, ior=1.2, emit=.12, **T), china=mat('china', '#ffffff', 0, .05, ior=1.3, emit=.12, **T), board=mat('board', '#8fdcb8', 0, .25, ior=1.12, **T), blue=mat('blue', '#8fcaff', 0, .08, ior=1.2, emit=.3, **T), ink=mat('ink', '#073322', 0, .2, coat=1))
        g *= 1.4
    else:  # soft: satin, one full colour
        M = dict(main=mat('main', '#12b564', 0, .5, .15), deep=mat('deep', '#0b7a45', 0, .5, .15), warm=mat('warm', '#ff9a4d', 0, .5, .15), steel=mat('steel', '#e9efed', 0, .5, .15),
            paper=mat('paper', '#ffffff', 0, .55, .1), cell=mat('cell', '#cfdbd6', 0, .55), china=mat('china', '#ffffff', 0, .45, .2), board=mat('board', '#dfe9e5', 0, .55), blue=mat('blue', '#3f97f0', 0, .5, .15), ink=mat('ink', '#24443a', 0, .5))
    M['glow'] = mat('glow', '#46f08e', 0, .3, .4, emit=g); return M

for style in styles:
    for lit in [s == 'lit' for s in states]:
        for name in names:
            bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene
            ROOT = D.objects.new('root', None); s.collection.objects.link(ROOT)
            globals()[name](materials(style, lit)); ROOT.rotation_euler = (0, 0, math.radians(-32))
            s.render.engine = 'CYCLES'; c = s.cycles; c.samples = spp; c.use_denoising = True; c.max_bounces = 10; c.transmission_bounces = 8; c.caustics_reflective = False; c.caustics_refractive = False
            s.render.film_transparent = True; c.film_transparent_glass = style == 'glass'; s.render.resolution_x = s.render.resolution_y = px
            s.view_settings.view_transform = 'Khronos PBR Neutral'; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
            w = D.worlds.new('w'); s.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']
            tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
            nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
            e = ramp.color_ramp.elements; e[0].position = .0; e[0].color = (.30, .33, .35, 1); e[1].position = .75; e[1].color = (.75, .8, .85, 1); bg.inputs[1].default_value = .75
            def lamp(loc, size, power, col=(1, 1, 1)):
                l = D.lights.new('l', 'AREA'); l.size = size; l.energy = power; l.color = col; o = D.objects.new('l', l); s.collection.objects.link(o); o.location = loc
                o.rotation_euler = (Vector((0, 0, 0))-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
            lamp((-4.5, -4, 5.5), 2.6, 620, (1, .97, .92)); lamp((4.5, 2.5, 4), 1.6, 480, (.8, .92, 1)); lamp((2.5, -6, .5), 5, 190)
            if lit: lamp((0, -3.5, -3.2), 3, 200, (.25, 1, .55)); lamp((3.5, 3.5, 0), 2, 320, (.3, 1, .6))
            cam = D.cameras.new('c'); cam.lens = 110; co = D.objects.new('c', cam); s.collection.objects.link(co); s.camera = co
            co.location = (0, -11.5, 5.0); co.rotation_euler = (Vector((0, 0, 0))-co.location).to_track_quat('-Z', 'Y').to_euler()
            # the sign fills its square: the frame is moved and sized to the model
            bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); inv = co.matrix_world.inverted(); X = []; Y = []
            for o in list(s.objects):
                if o.type == 'MESH':
                    ev = o.evaluated_get(dg); me = ev.to_mesh()
                    for v in me.vertices: q = inv @ (o.matrix_world @ v.co); X.append(q.x/-q.z); Y.append(q.y/-q.z)
                    ev.to_mesh_clear()
            span = max(max(X)-min(X), max(Y)-min(Y))*1.05; cam.sensor_width = 36; cam.lens = 36/span
            cam.shift_x = (max(X)+min(X))/2/span; cam.shift_y = (max(Y)+min(Y))/2/span
            s.render.filepath = f'{out}/{style}-{name}-{"lit" if lit else "rest"}.png'; bpy.ops.render.render(write_still=True)
