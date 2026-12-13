# The assistant reads files and saves a BoM's parts on one card

Builds on ADR 0061 (the assistant changes data on cards) and ADR 0043 (the Planning library).

Beda 13-12: the drawings of a BoM come as a PDF, its parts lists as workbooks; the assistant should read them and register the parts quickly, and "the cards should not multiply". Until now the chat took a photo only, and the library took one row per card: a BoM of 38 cut parts was 38 approvals before its parts map could be seeded.

## Decision

1. **A file goes with a question** (#586): a PDF, an `.xlsx` workbook or a CSV, at most 10 MB, its kind read from its bytes (`lib/domain/chatFiles.ts`). It's kept as the chat's file (`AiFile`) and sent to the model with that question only, like a photo: a PDF as a document (the model reads its pages, drawings included), a workbook or CSV as its sheets' text with the sheets' own row numbers, cut at 150,000 characters with a note (`lib/server/ai/chatFiles.ts`). The kept chat names it by file # and name, so a later question doesn't send it again. Its card has to be made in the same answer.
2. **A BoM's whole cut-parts list is one card**: `propose_library_parts` (access `planLibrary.edit`, TR) adds the parts beside the BoM's or replaces all of them. Every part goes through the library screen's row check (`rowOfCells`); a blank part id is numbered `<model>-<group>-NNN` after the group's highest (`numberParts`). The save (`saveLibraryParts`, `lib/server/planLibrary.ts`) is one transaction that runs only while the BoM's parts read as reviewed. The audit triggers keep every row in the Change history, by the person through the assistant. With `propose_parts_map_seed` that makes two cards for a BoM.
3. **Nothing is guessed**: a part the file names but doesn't draw (a standard bracket, a cable box design) is copied from a BoM of the library that has it, or left out and named (guide `records`).

`propose_library_change` stays for one row. LV and MB have no cut parts in the library, so this doesn't apply to them.

## Considered Options

- Many `propose_library_change` cards: one approval per part, the complaint itself.
- An import of a parts file on Admin › Planning library: the screen still reads one row at a time. The bulk save is a `lib/server` function a screen can call later.
- Keeping the file in every later question: a PDF of drawings costs tens of thousands of tokens a question.
