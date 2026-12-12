# A unit is made of its key parts; a paper's quantity is pieces

Formerly D098, D154 and D200.

A component counts as a whole unit when all its **key parts** are done (Parts Map column "Key part"; a unit = the smallest of key-part pieces / pieces per unit). Secondary parts (for example Core Frame pressing-beam stiffeners, Tank frame angles) never hold a unit back and show only as pieces. A quantity on a part line of a paper is pieces of that part, as operators record it. Counting every part made units wait on small parts the floor does not treat as blocking.

## Consequences

- When a model + component has no key part flagged, every part counts.
- LV panels and meter boxes follow the same rule once their Parts Map has the flags.
- A grouped line applies its quantity to each distinct number. Ten each of parts 1–6 contributes 60 pieces. Recording the same six numbers individually gives the same total. The original line and its quantity stay intact. A repeated number within one line counts once. Overlap across lines with the same identifiers and quantity triggers a review warning because legitimate repeat work is possible.
- The shared parser in `lib/domain/rules/partNumbers.ts` accepts spaces between numbers, Arabic digits and ranges. Oversized lists are rejected at intake before a partial list can be recorded.
