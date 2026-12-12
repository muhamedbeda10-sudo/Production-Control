# #450 (Beda 12-12, W50 8 mm review: "why is one piece dropped far away?"): the operator keeps the pieces of one part
# together on a sheet (a row or a block, touching = common line, D061). Nestbolt puts a piece in any hole that fits, so a
# part's pieces can end up split (#83 182 x 45: a pair 300 mm away from its row). After a sheet is nested (and filled by
# pull-ahead) this pass moves each split-off group of a part next to the part's main group:
#   * a piece moves only to a place touching a piece of the same part (the same shape as that piece, the same turn), inside
#     the sheet edge (Bin.m) and with no overlap (D068: shared area <= OVERLAP_MM2; part gap > 0: kept);
#   * all the pieces of the split-off group move, or none (never splits a group further);
#   * a #431 pair moves as one (both pieces); the pieces of an operator program (D164) never move, the pieces a pull-ahead
#     put in its free space may;
#   * pieces of one part are one group when their boxes touch (a row of angled pairs placed box to box);
#   * the sheet keeps its pieces and its use; the free rectangles (pull-ahead / remnants) are worked out again.
# Deterministic: the same sheet gives the same result, so repeated sheets stay one layout. Pure geometry, no I/O.
import collections
import shapely
from shapely import affinity
from shapely.geometry import box

import nest_engine as ne

OVERLAP_MM2 = 0.01      # D068: two pieces may touch (common line), a shared area above this is an overlap
TOUCH_MM = 0.5          # two pieces (their boxes) this close are one group (the operator's touching pieces: 0 mm)
SLIDE_STEPS = 18        # bisection steps of the slide back toward the anchor (to touching)


def _shape(p):
    g = getattr(p, 'geom', None)
    return g if g is not None else box(p.x, p.y, p.x + p.w, p.y + p.h)


def _groups(units, shape):
    """units -> touching groups (lists of units, each in order), biggest first, then lowest (y, x)"""
    parent = list(range(len(units)))

    def root(i):
        while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
        return i
    for a in range(len(units)):
        for b in range(a + 1, len(units)):
            if root(a) != root(b) and shape(units[a]).distance(shape(units[b])) < TOUCH_MM: parent[root(a)] = root(b)
    out = collections.defaultdict(list)
    for i, u in enumerate(units): out[root(i)].append(u)
    return sorted(out.values(), key=lambda g: (-sum(len(u) for u in g), min((shape(u).bounds[1], shape(u).bounds[0]) for u in g)))


class _Sheet:
    def __init__(self, b, gap):
        self.b, self.gap = b, gap
        self.shapes = [_shape(p) for p in b.placed]
        m = b.m
        self.inside = box(m - 1e-6, m - 1e-6, b.W - m + 1e-6, b.H - m + 1e-6)

    def shape(self, u):
        return self.shapes[u[0]] if len(u) == 1 else shapely.union_all([self.shapes[i] for i in u])

    def hull(self, u):
        """the unit's box: pieces of a part placed box to box (a row of angled pairs) are one group"""
        return box(*self.shape(u).bounds)

    def free(self, gs, skip):
        """the shapes gs fit: inside the sheet edge, clear of every piece but those in `skip`"""
        for g in gs:
            if not self.inside.contains(g): return False
            for j, o in enumerate(self.shapes):
                if j in skip or not g.intersects(o.buffer(self.gap - 0.05) if self.gap > 0.05 else o): continue
                if self.gap > 0.05: return False
                if g.intersection(o).area > OVERLAP_MM2: return False
        return True

    def spot(self, u, anchors, same):
        """best place for unit u (a piece, or a #431 pair) touching one of `anchors` (units of the same part and kind):
        (shapes, anchor) or None. A place = the anchor's shapes moved one box over (x or y, either way), then slid back
        toward the anchor until they touch."""
        best = None; skip = set(u)
        for a in anchors:
            ga = [self.shapes[i] for i in a]; x0, y0, x1, y1 = self.shape(a).bounds
            mv = lambda f, dx, dy: [affinity.translate(g, dx * f, dy * f) for g in ga]
            for dx, dy in ((x1 - x0 + self.gap, 0.0), (-(x1 - x0) - self.gap, 0.0), (0.0, y1 - y0 + self.gap), (0.0, -(y1 - y0) - self.gap)):
                if not self.free(mv(1.0, dx, dy), skip): continue
                lo, hi = 0.0, 1.0                                    # hi = a free fraction of the move, lo = not free (on the anchor)
                for _ in range(SLIDE_STEPS):
                    mid = (lo + hi) / 2
                    if self.free(mv(mid, dx, dy), skip): hi = mid
                    else: lo = mid
                gs = mv(hi, dx, dy); gu = shapely.union_all(gs)
                touch = sum(1 for v in same if v != u and box(*gu.bounds).distance(self.hull(v)) < TOUCH_MM)
                sc = (-touch, round(gu.bounds[1], 3), round(gu.bounds[0], 3))
                if best is None or sc < best[0]: best = (sc, gs, a)
        return None if best is None else best[1:]


def _units(b, fixed):
    """the pieces of sheet b that may move, as units: a #431 pair = its two pieces (they share one tag), else one piece.
    -> {key: [unit]} (a unit = tuple of indices into b.placed)"""
    seen, by = {}, collections.defaultdict(list)
    for i, p in enumerate(b.placed):
        if i < fixed: continue
        t = getattr(p, 'pair', None)
        if t is not None:
            if id(t) in seen: seen[id(t)].append(i); continue
            seen[id(t)] = [i]; by[p.key].append(seen[id(t)])
        else:
            by[p.key].append([i])
    return {k: [tuple(u) for u in us] for k, us in by.items()}


def tidy(b, gap=None):
    """b = one nested sheet (nest_engine.Bin / SBin). Moves split-off groups of a part next to its main group (see the
    header) -> the number of pieces moved. b is changed in place. The pieces of an operator program (D164: the first
    program_n of the sheet) never move; pieces put in its free space later (pull-ahead) may."""
    fixed = int(getattr(b, 'program_n', 0) or 0) if getattr(b, 'program', None) else 0
    if len(b.placed) - fixed < 2: return 0
    S = _Sheet(b, ne.GAP if gap is None else gap)
    moved = 0
    for key, same in sorted(_units(b, fixed).items(), key=lambda kv: str(kv[0])):
        if len(same) < 2: continue
        done = set()
        while True:
            G = _groups(same, S.hull)
            rest = [g for g in G[1:] if tuple(g) not in done]
            if not rest: break
            grp = rest[-1]                                                # the smallest split-off group first
            done.add(tuple(grp))
            main = [u for u in same if u not in grp]
            keep = list(S.shapes); geo = [(p.x, p.y, p.w, p.h, p.rot, getattr(p, 'geom', None)) for p in b.placed]
            ok = True
            for u in sorted(grp, key=lambda u: (S.shape(u).bounds[1], S.shape(u).bounds[0])):
                f = S.spot(u, [a for a in main if len(a) == len(u)], same)
                if f is None: ok = False; break
                gs, a = f
                for i, j, g in zip(u, a, gs):
                    p, pa = b.placed[i], b.placed[j]; gx0, gy0, gx1, gy1 = g.bounds
                    if getattr(pa, 'geom', None) is not None:
                        p.geom = g; p.x, p.y, p.w, p.h = gx0, gy0, gx1 - gx0, gy1 - gy0
                        if hasattr(p, 'area'): p.area = g.area
                    else:
                        p.x, p.y, p.w, p.h = gx0, gy0, pa.w, pa.h
                    p.rot = pa.rot; S.shapes[i] = g
                main.append(u)
            if ok:
                moved += sum(len(u) for u in grp); done.clear()
            else:
                S.shapes = keep
                for p, (x, y, w, h, rot, geom) in zip(b.placed, geo):
                    p.x, p.y, p.w, p.h, p.rot = x, y, w, h, rot
                    if geom is not None:
                        p.geom = geom
                        if hasattr(p, 'area'): p.area = geom.area
    if moved: refree(b)
    return moved


def refree(b):
    """the free rectangles of b again from its pieces' boxes (as the nest registered them: box + one part gap)"""
    placed = b.placed
    b.free = [(0.0, 0.0, b.W - 2 * b.m + ne.GAP, b.H - 2 * b.m + ne.GAP)]; b.placed = []
    for p in placed:
        g = _shape(p); x0, y0, x1, y1 = g.bounds
        b.put(p.key, x0 - b.m, y0 - b.m, (x1 - x0) + ne.GAP, (y1 - y0) + ne.GAP, False)
    b.placed = placed


def common_line(b):
    """length (mm) of the edges two pieces of sheet b share (touching = cut once, D061) and those edges [LineString]"""
    shapes = [_shape(p) for p in b.placed]
    tree = shapely.STRtree(shapes); out = []
    for i, g in enumerate(shapes):
        for j in tree.query(g.buffer(TOUCH_MM)):
            if j > i and g.distance(shapes[j]) < 0.1:
                s = g.boundary.intersection(shapes[j].buffer(0.05))
                out += [ln for ln in getattr(s, 'geoms', [s]) if ln.geom_type == 'LineString' and ln.length > 5]
    return sum(ln.length for ln in out), out
