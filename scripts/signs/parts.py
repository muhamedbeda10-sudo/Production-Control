# The parts, people and machines drawn small in heads, rows and cards (22 to 34 px): few large shapes.
# parts.py <out dir> <px> <samples> metal <name,..|all> rest
from kit import *
from signs import orders
F = (UP, 0, 0)   # an axis towards the reader
S = (0, UP, 0)   # an axis to the side

def bushing(M, x, y, z, s=1.0, m='china'):
    p = [(0, 0), (.3, 0)]
    for k in range(3): p += [(.18, .1+k*.24), (.33, .17+k*.24), (.33, .22+k*.24), (.18, .29+k*.24)]
    lathe([(r*s, h*s) for r, h in p+[(.15, .85), (0, .85)]], (x, y, z), M[m]); cyl(.12*s, .4*s, (x, y, z+1.0*s), M['warm'], b=.04)

def core(M):
    for z in (-.95, .95): box((2.5, .62, .42), (0, 0, z), M['steel'], .06)
    for x in (-.84, 0, .84):
        cyl(.385, 1.42, (x, 0, 0), M['warm'], b=.08)
        for z in (-.36, 0, .36): ring(.385, .035, (x, 0, z), M['ink'])

def cover(M):
    box((2.6, 1.5, .24), (0, 0, -.6), M['main'], .08)
    for x in (-.85, 0, .85): bushing(M, x, 0, -.48, 1.12)

def tank(M):
    w, d, h, t = 2.2, 1.5, 1.5, .1
    box((w, d, .1), (0, 0, -h/2), M['deep'], .03)
    for y in (-1, 1): box((w, t, h), (0, y*(d-t)/2, 0), M['main'], .04)
    for x in (-1, 1): box((t, d, h), (x*(w-t)/2, 0, 0), M['main'], .04)
    for y in (-1, 1): box((w+.4, .24, .16), (0, y*(d/2+.06), h/2), M['steel'], .04)
    for x in (-1, 1): box((.24, d-.12, .16), (x*(w/2+.08), 0, h/2), M['steel'], .04)
    cyl(.17, .24, (-.65, -.82, -.42), M['warm'], F)

def cable(M):
    box((2.0, .16, 2.2), (0, .5, .2), M['steel'], .05); box((1.5, .95, 1.75), (0, -.02, .2), M['main'], .1); box((1.12, .1, 1.2), (0, -.5, .26), M['deep'], .06)
    for x in (-.42, .42): cyl(.24, .24, (x, -.05, -.76), M['steel']); cyl(.155, .6, (x, -.05, -1.1), M['ink'])

def mono(M):
    box((.95, .85, 2.5), (0, 0, 0), M['main'], .08); box((1.12, 1.02, .2), (0, 0, 1.3), M['steel'], .05); box((1.12, 1.02, .2), (0, 0, -1.3), M['steel'], .05); box((.6, .1, .75), (0, -.44, .5), M['deep'], .05)

def arrester(M):
    box((2.6, .7, .2), (0, -.1, -.95), M['main'], .05); box((2.6, .18, .95), (0, .32, -.55), M['main'], .05)
    for x in (-.85, 0, .85):
        p = [(0, 0), (.24, 0)]
        for k in range(4): p += [(.2, .1+k*.32), (.37, .17+k*.32), (.37, .23+k*.32), (.2, .32+k*.32)]
        lathe(p+[(.16, 1.45), (0, 1.45)], (x, -.12, -.85), M['china']); cyl(.13, .34, (x, -.12, .72), M['warm'])

def fins(M):
    for k in range(6): box((.15, 1.35, 1.9), (-1.0+k*.4, 0, 0), M['main'], .07)
    for z in (-.66, .66): cyl(.17, 2.5, (0, -.3, z), M['steel'], S)

def case(M):
    box((1.5, 1.0, 2.6), (0, 0, .05), M['main'], .06); box((1.6, 1.1, .18), (0, 0, -1.33), M['ink'], .04); box((1.24, .1, 2.16), (0, -.52, .08), M['paper'], .05)
    box((.12, .14, .6), (.42, -.6, 0), M['ink'], .04)
    for k in range(3): box((.62, .06, .09), (-.12, -.57, .86-k*.2), M['deep'], .02)

def skid(M):
    for y in (-.62, .62):
        for z, h in ((-.24, .1), (.24, .1)): box((2.7, .42, h), (0, y, z), M['steel'], .03)
        box((2.7, .14, .44), (0, y, 0), M['steel'], .02)
    for x in (-1.0, 0, 1.0): box((.32, 1.1, .34), (x, 0, 0), M['main'], .04)

def meter(M):
    box((1.75, .85, 2.3), (0, 0, 0), M['main'], .1); box((1.5, .1, 2.04), (0, -.45, 0), M['main'], .06)
    box((1.16, .12, .92), (0, -.49, .42), M['ink'], .06); box((.94, .1, .7), (0, -.54, .42), M['blue'], .05); cyl(.13, .14, (.5, -.54, -.5), M['warm'], F)

def door(M):
    box((1.6, .16, 2.4), (0, 0, 0), M['main'], .06); box((1.16, .1, 1.9), (0, -.08, 0), M['deep'], .06)
    for z in (-.8, .8): cyl(.13, .5, (-.86, -.04, z), M['steel'])
    box((.34, .14, .62), (.56, -.16, 0), M['steel'], .05); cyl(.11, .16, (.56, -.26, .1), M['warm'], F)

def inner(M):
    box((1.7, .14, 2.3), (0, 0, 0), M['plate'], .05)
    for z in (.52, -.12): box((1.16, .08, .36), (0, -.07, z), M['ink'], .04)
    for x in (-.32, .32): cyl(.1, .1, (x, -.1, -.78), M['ink'], F)

def bottom(M):
    box((2.5, 1.7, .14), (0, 0, 0), M['main'], .05)
    for y in (-.78, .78): box((2.5, .14, .4), (0, y, .16), M['main'], .04)
    for x in (-1.18, 1.18): box((.14, 1.7, .4), (x, 0, .16), M['main'], .04)
    for x in (-.55, .55): cyl(.3, .1, (x, 0, .06), M['ink'])

def hinge(M):
    r = (0, .5, 0); a = Matrix.Rotation(.5, 4, 'Y'); P = lambda x, y, z: a @ Vector((x, y, z))
    box((.62, .16, 2.8), P(0, 0, 0), M['main'], .06, r); box((.16, .5, 2.8), P(.28, .18, 0), M['main'], .05, r); cyl(.15, 2.8, P(-.34, 0, 0), M['steel'], r)
    for z in (-.95, 0, .95): cyl(.13, .12, P(.02, -.1, z), M['ink'], F)

def glass(M):
    for x in (-.86, .86): box((.36, .3, 1.9), (x, 0, 0), M['main'], .06)
    for z in (-.77, .77): box((1.5, .26, .32), (0, 0, z), M['main'], .06)
    box((1.5, .08, 1.3), (0, .02, 0), M['blue'], .02)
    for x in (-.86, .86):
        for z in (-.77, .77): cyl(.1, .1, (x, -.17, z), M['steel'], F)

def sheet(M):
    for k, (x, y) in enumerate([(.16, .14), (0, 0), (-.16, -.14)]): box((2.2, 1.6, .13), (x, y, -.3+k*.3), M['press' if k != 1 else 'paper'], .03)

def people(M):
    def one(x, y, m, h):
        lathe([(0, -1.3), (.62, -1.3), (.66, -1.1), (.62, -.45), (.45, -.12), (.2, 0), (0, 0)], (x, y, 0), M[m]); lathe([(0, .0), (.2, .02), (.36, .2), (.4, .42), (.36, .62), (0, .8)], (x, y, 0), M['skin'])
        lathe([(0, .46), (.52, .46), (.52, .53), (.43, .56), (.4, .74), (.27, .92), (0, .98)], (x, y, 0), M[h])
    one(.62, .45, 'blue', 'paper'); one(-.5, -.35, 'main', 'helmet')

def laser(M):
    box((2.6, 1.8, .55), (0, 0, -.85), M['ink'], .07); box((2.36, 1.56, .1), (0, 0, -.54), M['plate'], .02)
    for x in (-1.2, 1.2): box((.24, .6, 1.5), (x, .3, .1), M['main'], .05)
    box((2.75, .64, .56), (0, .3, .85), M['main'], .08); box((.7, .5, .85), (.1, -.2, .75), M['paper'], .08); lathe([(0, 0), (.08, 0), (.24, .42), (0, .42)], (.1, -.2, -.08), M['warm'])
    cyl(.07, .4, (.1, -.2, -.28), M['spark']); lathe([(0, 0), (.42, 0), (0, .16)], (.1, -.2, -.49), M['spark'])

def punch(M):
    box((.8, 1.16, 2.56), (.87, 0, -.05), M['main'], .1); box((2.2, 1.1, .72), (0, 0, .9), M['main'], .1); box((2.2, 1.1, .6), (0, 0, -.95), M['main'], .1)
    cyl(.42, .3, (-.55, -.05, .42), M['steel']); cyl(.2, .5, (-.55, -.05, .1), M['warm']); box((1.9, 1.5, .1), (-.55, -.05, -.42), M['steel'], .02); cyl(.24, .04, (-.55, -.05, -.36), M['ink'])

def press(M):
    for x in (-1.2, 1.2): box((.3, 1.1, 2.4), (x, 0, 0), M['main'], .07)
    box((2.2, .5, .95), (0, -.05, .75), M['main'], .07); flat([(-.16, 0), (.16, 0), (0, -.42)], 2.1, (0, -.05, .3), M['steel'], (UP, 0, UP), .01)
    box((2.2, .7, .75), (0, -.05, -.95), M['ink'], .06)
    for y, r in ((-.42, -.6), (.32, .6)): box((2.0, .85, .1), (0, y, -.18), M['warm'], .02, (r, 0, 0))

def welding(M):
    box((2.4, 1.6, .2), (0, 0, -1.0), M['steel'], .03); box((2.4, .2, 1.3), (0, .3, -.3), M['steel'], .03)
    d = Vector((-.55, -.5, .85)).normalized(); q = d.to_track_quat('Z', 'Y').to_euler(); tip = Vector((.1, .02, -.75)); P = lambda k: tip+d*k
    lathe([(0, 0), (.13, 0), (.2, .55), (0, .55)], P(.25), M['warm'], q); cyl(.22, 1.1, P(1.3), M['ink'], q, .08); cyl(.24, .25, P(1.0), M['main'], q)
    lathe([(0, -.24), (.17, -.17), (.24, 0), (.17, .17), (0, .24)], tip, M['spark'])
    for k in range(9): a = k*2*math.pi/9; v = Vector((math.cos(a), -.45, math.sin(a))); l = .42 if k % 2 else .62; lathe([(0, 0), (.07, 0), (0, l)], tip+v.normalized()*.16, M['spark'], v.to_track_quat('Z', 'Y').to_euler())

def shot(M):
    N = (0, -UP, 0)
    box((.24, 1.8, 2.3), (-1.0, .1, 0), M['plate'], .04)
    lathe([(0, 0), (.4, 0), (.4, .5), (.22, .95), (.22, 1.2), (.15, 1.2), (0, 1.1)], (1.5, 0, 0), M['main'], N); cyl(.3, .3, (1.5, 0, 0), M['ink'], S)
    for x, y, z, r in ((.02, 0, .04, .17), (-.36, -.2, .38, .19), (-.38, .1, -.32, .18), (-.7, -.4, .02, .19), (-.68, .3, .62, .18), (-.7, 0, -.72, .18)):
        lathe([(r*math.sin(t*math.pi/12), -r*math.cos(t*math.pi/12)) for t in range(13)], (x, y, z), M['warm'])

def painting(M):
    box((.2, 1.9, 2.3), (-1.1, .1, 0), M['plate'], .04); cyl(.72, .1, (-.97, .05, .25), M['main'], S)
    cyl(.26, 1.2, (.75, 0, .3), M['ink'], S, .08); cyl(.17, .3, (.02, 0, .3), M['warm'], S); box((.32, .32, 1.05), (1.1, 0, -.32), M['ink'], .08, (0, -.25, 0)); box((.12, .18, .45), (.62, 0, -.1), M['warm'], .03, (0, -.2, 0))
    lathe([(0, 0), (.22, 0), (.44, .22), (.44, .7), (.38, .78), (0, .78)], (.6, 0, .5), M['main'])
    lathe([(0, 0), (.07, 0), (.38, .62), (0, .62)], (-.14, 0, .3), M['mist'], (0, -UP, 0))

MODELS = dict(core=core, cover=cover, tank=tank, cable=cable, mono=mono, arrester=arrester, fins=fins, case=case, skid=skid, box=meter, door=door, inner=inner,
              bottom=bottom, hinge=hinge, glass=glass, sheet=sheet, transformer=orders, people=people, laser=laser, punch=punch, press=press, welding=welding, shot=shot, painting=painting)
if __name__ == '__main__':
    if sys.argv[5] == 'all': sys.argv[5] = ','.join(MODELS)
    render(MODELS)
