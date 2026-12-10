# Architecture decisions

One file per decision: `NNNN-slug.md`, numbered in order (take the highest number + 1). Write one only when the decision is hard to reverse, surprising without context, and a real trade-off; the format is a title and a paragraph, plus "Considered Options" or "Consequences" when they add something. When a decision changes, write a new ADR that names the old approach and delete the old file (git keeps it).

Older code comments and test names cite `D` numbers from the retired decision log: `grep -r D133 docs/adr` finds the ADR that replaced it; a D number with no ADR is in git history (`git show 6cb85a2:planner/01_Decisions_Log.csv`). See ADR 0001.
