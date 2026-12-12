# MTR supply counts on the MOs of its model

Formerly D140 ("RULE 3").

An MTR supply line counts on the MOs of its project (SOI) whose BoM is the model (MSN) written on the line, oldest first (the order's queue, ADR 0049). Fallbacks: a project with one BoM takes it; an MSN exactly one character off exactly one BoM of the project is read as that BoM (a typo); otherwise the line fills the project's MOs in queue order after every BoM took its own. Supply no plan MO needs is counted nowhere. Counting by project alone closed MOs of one model with another model's supply.
