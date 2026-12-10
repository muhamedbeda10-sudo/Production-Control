# Domain docs

Single context: one `GLOSSARY.md` at the repo root, and the ADRs in `docs/adr/`.

## Before exploring, read these

- **`GLOSSARY.md`**: the factory's terms (lines, orders, stages, recording, planning, nesting). Use its words in issue titles, code names and test names; don't drift to the synonyms it lists under _Avoid_.
- **`docs/adr/`**: the ADRs that touch the area you are about to change. If your change contradicts one, say so and write a new ADR that supersedes it (see `docs/adr/README.md`).

## Writing them

- A term is settled while planning (grilling): add or sharpen it in `GLOSSARY.md` there and then. A glossary entry says what a thing *is*, with no file paths or code.
- Write an ADR only for a decision that is hard to reverse, surprising without context, and a real trade-off. Next number = highest in `docs/adr/` + 1.
- A `D123` in older code is the retired decision log: `grep -r D123 docs/adr`, else git history (`docs/adr/README.md`).
