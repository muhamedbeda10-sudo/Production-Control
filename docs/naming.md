# Naming

1. `GLOSSARY.md` is the vocabulary; a new term enters it first (with its Arabic word).
2. Screens, Excel and AI answers show the glossary's display name only; codes (TX, CF, SHB) stay in code and data. Labels come from `lib/domain/fieldNames.ts` and, for the departments and stages, `lib/domain/terms.ts` (#287: `DEPT_LABELS`, `STAGE_SHORT`, `SHOT_BLAST`, `isShotBlastStage`).
3. One code, one meaning: MB = Meter box; Mono Box is never shortened to MB.
4. Lines on screen: TR, LV, MB (Transformers, LV panels, Meter boxes); the engine's `TX` is never shown.
5. Closing (not Close-out), Unit (not set), BoM, Shot blasting (one spelling; the screens still write `SHOT_BLAST` = "Shot Blast", renamed in `terms.ts` once). Database tables and permission keys may keep old names (`closeout`), said in a comment.
6. Each glossary term has one Arabic word that the assistant and the Arabic replies use.
7. Code: PascalCase types and components, camelCase functions and fields, UPPER_CASE constants; a file is named for what it holds.

## Enforced by

- `tests/guards/naming.test.ts`: a ratchet of the glossary's _Avoid_ terms (and TX) in text people read (JSX text and labels).
