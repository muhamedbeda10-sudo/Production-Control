# Material (removed)

The Material tab (`/material`), the 🧱 beside each transformer order on the Plan Tracker and on Closing, Trace's Material
records, the material search hits and the assistant's material tools left the app on 11-12-2026 (Beda: not needed any more; #397).
An old `/material` link opens the Plan Tracker.

The data stays in the database, untouched: `MoMaterialBom`, `MoMaterialBomLine`, `MoMaterialSpec`, `MoMaterialEntry`,
`MoMaterialEntryLine`, `MaterialImport`, `MaterialRevision` (and their Change history). Dropping them is a later cleanup
migration, once nobody asks for them.

The rights `material.actual`, `material.remove` and `material.history` are gone from the catalogue; an account that still
stores one keeps it harmlessly (`parsePerms` drops it).
