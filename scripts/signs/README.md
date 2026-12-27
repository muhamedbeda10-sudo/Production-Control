# The menu's models and the opening

Modelled and lit in Blender, by code: painted steel, copper, porcelain. Rendered ahead, so a page only shows a picture.

| File | Gives |
|---|---|
| `kit.py` | Nothing itself: the shapes, materials, light and camera the models share |
| `signs.py` | One picture a model, at rest and lit, in three materials: `metal` (used), `glass`, `soft` |
| `logo.py`, `letters.json` | The logo's three letters (points of `public/brand/atc-logo-horizontal.svg`) coming to their place, 27 pictures at 30 a second |
| `parts.py` | The parts, people and machines drawn small in heads, rows and cards, one picture a name, `metal` only |

```
python3 -m venv v && v/bin/pip install bpy          # Blender 5.3 as a package
v/bin/python signs.py out 320 32 metal today,orders,plans,report,setup rest,lit
v/bin/python parts.py p 216 16 metal all rest
v/bin/python logo.py lo 800 20
```

Then with ffmpeg, into `components/pages/signs/`:

- `signs.webp`: the ten pictures at 144 px on one sheet, five across in the order of `SIGNS` (`components/NavBits.tsx`), at rest above and lit below (`xstack`, `libwebp`, quality 88).
- `opens.webp`: the 27 pictures at 560 px across, 33 ms each, played once (Pillow: `save_all`, `loop=1`, `quality=70`, `alpha_quality=40`, `method=6`).

Another material for the whole menu: render with its name and replace `signs.webp`; nothing else changes. A new page: a function by its id in `signs.py`, its id in `SIGNS`, and the share in `.nav-sign` (`app/(app)/pages.css`).

The parts go on `public/brand/parts.webp` at 108 px a cell (34 px at 3x), six across, in the order of `public/brand/parts.json` (name to column and row, from 0). A new part: a function in `parts.py`, its name in `MODELS`, a cell at the end of the map.
