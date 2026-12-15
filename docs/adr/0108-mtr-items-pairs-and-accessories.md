# The MTR items: a pair is one unit, an accessory is no component, a spelling is one item

Beda, 15-12 (card: "a pair = one Cable Box"; then "every name and type"). The MTR sheet sends the 10017 / 71xxx transformers' cable boxes as an **HV-Cable Box** line and an **LV-Cable Box** line, and writes one item many ways (`HV-Cable Box`, `HV- Cable Box`, `Cable Box HV`, `Cable  Box`). The engine mapped an item to a component by its exact lower-case name through Planning library › Factory settings › MTR items (`LibMtrItem`), which held 8 names. Every other line counted on nothing: on 14-12, 6 + 6 cable boxes of MOs 51661 / 44399 left their CB delivery empty.

Now one reading of the MTR sheet, `mtrCounted` in the engine's `mtr.ts`, feeds every count: the supply spread over the MOs (`mtrSupplyOf`), the week's PLAN vs SUPPLIED, the Dashboard's Delivery row and its Sources block.
- **A pair:** MTR items of one component with a **pair part** (`LibMtrItem.setPart`: HV, LV) make one unit together. Per project (SOI) + model (MSN) + component, a day counts the growth of the smallest part's running total. A pair counts once both boxes went out, on the day the second one did. An HV box alone counts nothing.
- **An accessory:** an item whose component is `Accessory` (Top Cover Support, Inspection Cover, Bushing Plate …) is supplied and counts on no component. It is kept apart from the names not mapped, so the names still to map stand out.
- **A spelling:** an item's key ignores case, dashes, underscores and runs of spaces.

The MTR tab's cards and its supplied list keep each line as written. Log › MTR › Reconciliation adds the accessories and the pairs' other boxes to its sum, which still adds up to the rows.

## Considered Options

- Each box half a Cable Box, or either box a whole one: not chosen (Beda's card). Half counts a transformer that is missing its LV box. Whole counts it twice.
- Mapping by the product code's family (FB-024 = Cable Box): not chosen. Accessories carry "No Code", and some codes are typed under another family.

## Consequences

- A name that is unclear stays not mapped until Beda says what it is (Log › MTR › Reconciliation lists them). One line that names two components (`Tank & Top Cover`) cannot be mapped.
- The rows go in with the migration `20270109090000_mtr_item_pairs`. Any later name is a row on MTR items, with no release.
