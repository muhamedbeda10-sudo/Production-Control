# Domain docs

Single context: one `GLOSSARY.md` at the repo root, and the ADRs in `docs/adr/`.

## Before exploring, read these

- **`GLOSSARY.md`**: the factory's terms (lines, orders, stages, recording, planning, nesting). Use its words in issue titles, code names and test names; don't drift to the synonyms it lists under _Avoid_.
- **`docs/adr/`**: the ADRs that touch the area you are about to change. If your change contradicts one, say so and supersede it.

## Writing them

- A term is settled while planning (grilling): add or sharpen it in `GLOSSARY.md` there and then. A glossary entry says what a thing *is*, with no file paths or code.
- ADRs, and old `D` numbers in the code: `docs/adr/README.md`.
