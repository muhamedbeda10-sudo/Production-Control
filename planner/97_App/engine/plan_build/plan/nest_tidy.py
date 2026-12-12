# #450 (Beda 12-12, W50 8 mm review: "why is one piece dropped far away?"): the operator keeps the pieces of one part
# together on a sheet (a row or a block, touching = common line, D061). The nest (Nestbolt) and the pull-ahead put a piece
# in any free place that fits, so a part's pieces can end up split (#83 182 x 45: a pair 300 mm away from its row). Once a
# sheet is final this pass moves each split-off group of a part next to the part's main group:
#   * a piece moves only to a place touching the main group (the shape and turn of the piece it touches), inside the sheet
#     edge (Bin.m), part gap kept (nest_sparrow.clash, D068);
#   * all the pieces of the split-off group move and join the main group, or none move;
#   * a #431 pair moves as one; the pieces of an operator program (D164) and a piece in another piece's hole never move;
#   * pieces of one part are one group when their boxes touch (a row of angled pairs placed box to box);
#   * the sheet keeps its pieces and its use; its free rectangles (pull-ahead / remnants) are worked out again.
# Deterministic: the same sheet gives the same result, so repeated sheets stay one layout. Pure geometry, no I/O.
import collections
import shapely
from shapely import affinity
from shapely.geometry import Polygon, box

import nest_engine as ne
import nest_sparrow as NS

TOUCH_MM = 0.5          # two pieces (their boxes) this close are one group (the operator's touching pieces: 0 mm)
SLIDE_STEPS = 18        # bisection steps of the slide back toward the anchor (to touching)
SHARED_MM = 0.1         # an edge within this of a neighbour's edge is shared (nest_modes.cut_metrics, D209)


def _shape(p):
    g = getattr(p, 'geom', None)
    return g if g is not None else box(p.x, p.y, p.x + p.w, p.y + p.h)


class _Sheet:
    def __init__(self, b):
        self.gap = ne.GAP
        self.near = max(self.gap - 0.05, 0.0)               # boxes further apart than this cannot clash
        self.join = TOUCH_MM + max(self.gap, 0.0)           # a piece moved next to its group sits one part gap away
        self.shapes = [_shape(p) for p in b.placed]
        self.inside = box(b.m - 1e-6, b.m - 1e-6, b.W - b.m + 1e-6, b.H - b.m + 1e-6)

    def hull(self, u):
        """the unit's box: pieces of a part placed box to box (a row of angled pairs) are one group"""
        B = [self.shapes[i].bounds for i in u]
        return box(min(b[0] for b in B), min(b[1] for b in B), max(b[2] for b in B), max(b[3] for b in B))

    def groups(self, units):
        """units -> groups whose boxes are within `join` (lists of units, in order), biggest first, then lowest (y, x)"""
        H = [self.hull(u) for u in units]; parent = list(range(len(units)))

        def root(i):
            while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
            return i
        for a in range(len(units)):
            for b in range(a + 1, len(units)):
                if root(a) != root(b) and H[a].distance(H[b]) < self.join: parent[root(a)] = root(b)
        out = collections.defaultdict(list)
        for i in range(len(units)): out[root(i)].append(i)
        order = sorted(out.values(), key=lambda g: (-sum(len(units[i]) for i in g), min(H[i].bounds[1::-1] for i in g)))
        return [[units[i] for i in g] for g in order]

    def free(self, gs, skip):
        """the shapes gs fit: inside the sheet edge, clear of every piece but those in `skip`"""
        d = self.near
        for g in gs:
            if not self.inside.contains(g): return False
            gx0, gy0, gx1, gy1 = g.bounds
            for j, o in enumerate(self.shapes):
                if j in skip: continue
                ox0, oy0, ox1, oy1 = o.bounds
                if ox0 >= gx1 + d or ox1 <= gx0 - d or oy0 >= gy1 + d or oy1 <= gy0 - d: continue     # boxes apart
                if NS.clash(g, o, self.gap): return False
        return True

    def spot(self, u, anchors, same):
        """best place for unit u (a piece, or a #431 pair) touching one of `anchors` (units of the same part, kind and shape
        state): (shapes, anchor) or None. A place = the anchor's shapes moved one box over (x or y, either way), then slid
        back toward the anchor until they touch."""
        best = None; skip = set(u)
        for a in anchors:
            ga = [self.shapes[i] for i in a]; x0, y0, x1, y1 = self.hull(a).bounds
            mv = lambda f, dx, dy: [affinity.translate(g, dx * f, dy * f) for g in ga]
            w, h = x1 - x0 + self.gap, y1 - y0 + self.gap
            for dx, dy in ((w, 0.0), (-w, 0.0), (0.0, h), (0.0, -h)):
                if not self.free(mv(1.0, dx, dy), skip): continue
                lo, hi = 0.0, 1.0                                    # hi = a free fraction of the move, lo = not free (on the anchor)
                for _ in range(SLIDE_STEPS):
                    mid = (lo + hi) / 2
                    if self.free(mv(mid, dx, dy), skip): hi = mid
                    else: lo = mid
                gs = mv(hi, dx, dy); gb = box(*shapely.union_all(gs).bounds)
                touch = sum(1 for v in same if v != u and gb.distance(self.hull(v)) < self.join)
                sc = (-touch, round(gb.bounds[1], 3), round(gb.bounds[0], 3))
                if best is None or sc < best[0]: best = (sc, gs, a)
        return None if best is None else best[1:]


def _units(b, fixed, shapes):
    """the pieces of sheet b that may move, as units: a #431 pair = its two pieces (they share one tag), else one piece;
    not the first `fixed` (an operator program's own) nor a piece whose centre is in another piece's hole.
    -> {key: [unit]} (a unit = tuple of indices into b.placed)"""
    holes = [(k, Polygon(h)) for k, g in enumerate(shapes) for h in getattr(g, 'interiors', [])]
    in_hole = {i for i, g in enumerate(shapes) if any(k != i and h.contains(g.centroid) for k, h in holes)}
    seen, by = {}, collections.defaultdict(list)
    for i, p in enumerate(b.placed[fixed:], fixed):
        if i in in_hole: continue
        t = getattr(p, 'pair', None)
        if t is not None:
            if id(t) in seen: seen[id(t)].append(i); continue
            seen[id(t)] = [i]; by[p.key].append(seen[id(t)])
        else:
            by[p.key].append([i])
    return {k: [tuple(u) for u in us] for k, us in by.items()}


def _kind(b, u):
    """the shape state of a unit: its piece count and which pieces carry a true shape (a piece takes its anchor's shape)"""
    return tuple(getattr(b.placed[i], 'geom', None) is not None for i in u)


def tidy(b):
    """b = one nested sheet (nest_engine.Bin / SBin). Moves split-off groups of a part next to its main group (see the
    header) -> the number of pieces moved. b is changed in place only where pieces move."""
    fixed = int(getattr(b, 'program_n', 0) or 0) if getattr(b, 'program', None) else 0
    if len(b.placed) - fixed < 2: return 0
    S = _Sheet(b)
    moved = 0
    for _, same in sorted(_units(b, fixed, S.shapes).items(), key=lambda kv: str(kv[0])):
        if len(same) < 2: continue
        tried = set()                                                  # split-off groups that could not join (all or none)
        G = S.groups(same)
        while True:
            rest = [g for g in G[1:] if tuple(g) not in tried]
            if not rest: break
            grp = rest[-1]                                             # the smallest split-off group first
            main = list(G[0])                                          # anchors: the main group only (+ what joins it)
            shapes, moves = list(S.shapes), []
            for u in sorted(grp, key=lambda u: S.hull(u).bounds[1::-1]):
                f = S.spot(u, [a for a in main if _kind(b, a) == _kind(b, u)], same)
                if f is None: break
                gs, a = f
                for i, j, g in zip(u, a, gs): S.shapes[i] = g; moves.append((i, j))
                main.append(u)
            G2 = S.groups(same) if len(moves) == sum(len(u) for u in grp) else G
            if len(G2) < len(G):                                       # all of it moved and joined: apply to the pieces
                for i, j in moves:
                    p, pa, g = b.placed[i], b.placed[j], S.shapes[i]; gx0, gy0, gx1, gy1 = g.bounds
                    if getattr(p, 'geom', None) is not None:
                        p.geom = g; p.x, p.y, p.w, p.h = gx0, gy0, gx1 - gx0, gy1 - gy0
                        if hasattr(p, 'area'): p.area = g.area
                    else:
                        p.x, p.y, p.w, p.h = gx0, gy0, pa.w, pa.h
                    p.rot = pa.rot
                moved += len(moves); G = G2
            else:
                S.shapes = shapes; tried.add(tuple(grp))
    if moved: _refree(b)
    return moved


def _refree(b):
    """the free rectangles of b again from its pieces' boxes, registered as the nest does (box + one part gap)"""
    placed = b.placed
    b.free = [(0.0, 0.0, b.W - 2 * b.m + ne.GAP, b.H - 2 * b.m + ne.GAP)]; b.placed = []
    for p in placed:
        x0, y0, x1, y1 = _shape(p).bounds
        b.put(p.key, x0 - b.m, y0 - b.m, (x1 - x0) + ne.GAP, (y1 - y0) + ne.GAP, False)
    b.placed = placed


def common_line(shapes):
    """shapes = the pieces of one sheet as cut -> (length in mm of the edges two pieces share, the same rule as
    nest_modes.cut_metrics' shared_mm: cut once, D061; those edges over 5 mm long [LineString], to draw)"""
    tree = shapely.STRtree(shapes); total, out = 0.0, []
    for i, g in enumerate(shapes):
        for j in tree.query(g.buffer(SHARED_MM)):
            if j > i:
                s = g.boundary.intersection(shapes[j].buffer(SHARED_MM)); total += s.length
                out += [ln for ln in getattr(s, 'geoms', [s]) if ln.geom_type == 'LineString' and ln.length > 5]
    return total, out
