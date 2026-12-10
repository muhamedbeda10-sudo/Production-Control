// What is left of the production desk (Daily log → Record and Opening, the
// go-live desk of 5 Dec 2026, removed with the Daily log on 09 Dec, D210): the
// sources its rows carry in the ledger, which a take-back never lowers
// (lib/server/takeBack.ts).

/** The ledger sources the desk and the opening balance wrote. */
export const DESK_SOURCES = ["desk", "opening"] as const;
