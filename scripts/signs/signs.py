# The menu's signs, modelled and rendered: signs.py <out dir> <px> <samples> <style,..> <sign,..> <rest|lit,..>
from kit import *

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

if __name__ == '__main__': render(dict(today=today, orders=orders, plans=plans, report=report, setup=setup))
