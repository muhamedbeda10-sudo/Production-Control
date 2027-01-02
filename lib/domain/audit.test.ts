import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import { auditLine, restoreData, restoreRefusal, VIA_RESTORE, type AuditRow } from "./audit";

const row = (over: Partial<AuditRow>): AuditRow => ({
  id: 1, atISO: "2026-11-12T08:30:00.000Z", table: "HandoverEntry", rowId: "9", action: "insert",
  actorName: "Mona", via: null, subject: "MO-1", changed: [], before: null, after: null, ...over,
});
const ledger = { id: 9, mo: "MO-1", bom: "B", item: "TN", dept: "Welding", qty: 3, date: "2026-11-12T00:00:00" };

describe("auditLine — the floor's records", () => {
  it("says what was recorded, and a minus as taken back", () => {
    expect(auditLine(row({ after: ledger }))).toMatchObject({ who: "Mona", what: "Recorded 3 × TN at Welding", tone: "add", changes: [] });
    expect(auditLine(row({ after: { ...ledger, qty: -2 } })).what).toBe("Took back 2 × TN at Welding");
  });

  it("lists a change field by field, before and after", () => {
    const line = auditLine(row({ action: "update", changed: ["date", "qty"], before: ledger, after: { ...ledger, qty: 5, date: "2026-11-10T00:00:00" } }));
    expect(line.what).toBe("Changed the record of 3 × TN at Welding");
    expect(line.tone).toBe("edit");
    expect(line.changes).toEqual([{ label: "Date", from: "Thu 12 Nov", to: "Tue 10 Nov" }, { label: "Qty", from: "3", to: "5" }]);
  });

  it("keeps a deleted record's pieces and day", () => {
    expect(auditLine(row({ action: "delete", before: ledger }))).toMatchObject({ what: "Deleted the record of 3 × TN at Welding (Thu 12 Nov)", tone: "remove" });
  });
});

describe("auditLine — orders, the Closing page, returns", () => {
  const order = { id: 1, mo: "MO-1", planQty: 10, status: "open", holdAt: null, remarks: null, urgent: false };

  it("names an order's close, reopen and hold", () => {
    expect(auditLine(row({ table: "MasterOrder", action: "update", changed: ["closedAt", "status"], before: order, after: { ...order, status: "closed" } })).what).toBe("Closed the order");
    expect(auditLine(row({ table: "MasterOrder", action: "update", changed: ["status"], before: { ...order, status: "closed" }, after: order })).what).toBe("Reopened the order");
    expect(auditLine(row({ table: "MasterOrder", action: "update", changed: ["holdAt", "holdNote"], before: order, after: { ...order, holdAt: "2026-11-12T08:00:00.000", holdNote: "steel short" } })).what).toBe("Put the order on hold");
  });

  it("shows an order's other changes with their own names, empty as a dash, a tick as Yes or No", () => {
    const line = auditLine(row({ table: "MasterOrder", action: "update", changed: ["planQty", "remarks", "urgent"], before: order, after: { ...order, planQty: 12, remarks: "rush", urgent: true } }));
    expect(line.what).toBe("Changed the order");
    expect(line.changes).toEqual([{ label: "Order qty", from: "10", to: "12" }, { label: "Remarks", from: "—", to: "rush" }, { label: "Urgent", from: "No", to: "Yes" }]);
  });

  it("reads a close-out row, a note and a return", () => {
    expect(auditLine(row({ table: "CloseoutEntry", action: "delete", before: { product: "Tank", qty: 3 } })).what).toBe("Deleted the Closing row — Tank × 3");
    expect(auditLine(row({ table: "CloseoutNote", after: { text: "waiting for steel" } })).what).toBe("Added a closing note: “waiting for steel”");
    const ret = { qty: 2, item: "TN", fromDept: "Painting", toDept: "Welding", status: "open" };
    expect(auditLine(row({ table: "ReturnEntry", after: ret })).what).toBe("Returned 2 × TN from Painting to Welding");
    expect(auditLine(row({ table: "ReturnEntry", action: "update", changed: ["status"], before: ret, after: { ...ret, status: "resolved" } })).what).toBe("Re-delivered the return — 2 × TN from Painting to Welding");
  });
});

describe("auditLine — accounts", () => {
  it("names a password change without a value, and any column it has no name for by its own", () => {
    const user = { id: 2, email: "a@b.c", name: "Ali", perms: "cut.edit", someNewColumn: 1 };
    const line = auditLine(row({ table: "User", subject: "a@b.c", action: "update", changed: ["passwordHash", "perms", "someNewColumn"], before: user, after: { ...user, perms: "cut.edit,welding.edit", someNewColumn: 2 } }));
    expect(line.what).toBe("Changed the account a@b.c");
    expect(line.changes).toEqual([
      { label: "Password", from: "", to: "changed" },
      { label: "Permissions", from: "cut.edit", to: "cut.edit,welding.edit" },
      { label: "Some New Column", from: "1", to: "2" },
    ]);
  });

  it("still reads the lines kept on roles, which the app no longer has", () => {
    const gone = auditLine(row({ table: "Role", subject: "Store keeper", action: "delete", before: { id: 3, name: "Store keeper", perms: "stores.edit" } }));
    expect(gone).toMatchObject({ what: "Deleted the role Store keeper", kind: "Role", tone: "remove" });
    const user = { id: 2, email: "a@b.c", name: "Ali", roleId: 3 };
    const moved = auditLine(row({ table: "User", subject: "a@b.c", action: "update", changed: ["roleId"], before: user, after: { ...user, roleId: null } }));
    expect(moved.changes).toEqual([{ label: "Role", from: "3", to: "—" }]);
  });

  it("says when nobody is named, and when the assistant did it", () => {
    expect(auditLine(row({ actorName: null, after: ledger })).who).toBe("Not named");
    expect(auditLine(row({ actorName: "Mona (AI)", via: "ai", after: ledger })).byAssistant).toBe(true);
  });
});

describe("putting a deleted row back", () => {
  it("offers it for the Closing page's rows and notes — not an account, a return's rows or a role", () => {
    expect(restoreRefusal("CloseoutEntry", { id: 4 })).toBeNull();
    expect(restoreRefusal("CloseoutNote", { id: 5, entryId: 4 })).toBeNull();
    expect(restoreRefusal("CloseoutEntry", null)).not.toBeNull();
    expect(restoreRefusal("User", { id: 2 })).not.toBeNull();
    expect(restoreRefusal("Role", { id: 3, name: "Store keeper" })).not.toBeNull();
    expect(restoreRefusal("ReturnEntry", { id: 2 })).not.toBeNull();
  });

  it("puts nothing back into the old app's retired tables (the Daily log's records, the Orders Registry's orders)", () => {
    expect(restoreRefusal("HandoverEntry", { ...ledger, source: "manual" })).toMatch(/retired/);
    expect(restoreRefusal("MasterOrder", { id: 1, mo: "MO-1" })).toMatch(/retired/);
    expect(restoreRefusal("MasterOrder", null)).toMatch(/retired/);
  });

  it("writes a logged row back with the table's own columns, a moment as a date", () => {
    const fields = [{ name: "id", date: false }, { name: "date", date: true }, { name: "createdAt", date: true }, { name: "note", date: false }, { name: "addedLater", date: false }];
    const data = restoreData(fields, { id: 9, date: "2026-11-12T00:00:00", createdAt: "2026-11-12T08:30:15.123", note: null, dropped: "x" });
    expect(data).toEqual({ id: 9, date: new Date("2026-11-12T00:00:00Z"), createdAt: new Date("2026-11-12T08:30:15.123Z"), note: null });
  });

  it("says a row was put back, not recorded anew, and carries what the list needs", () => {
    const back = auditLine(row({ after: ledger, via: VIA_RESTORE }));
    expect(back).toMatchObject({ what: "Put back the record of 3 × TN at Welding (Thu 12 Nov)", byAssistant: false, kind: "Daily log record", subject: "MO-1", restorable: false });
    expect(auditLine(row({ table: "MasterOrder", after: { id: 1, mo: "MO-1", planQty: 4 }, via: VIA_RESTORE })).what).toBe("Put the order back");
    expect(auditLine(row({ action: "delete", before: ledger, restorable: true })).restorable).toBe(true);
  });
});

describe("auditLine — the order a row is about", () => {
  it("names a record's MO, else its code — what its link opens on the Plan Tracker", () => {
    expect(auditLine(row({ after: ledger })).order).toEqual({ mo: "MO-1" });
    expect(auditLine(row({ action: "delete", before: { ...ledger, mo: null } })).order).toEqual({ bom: "B" });
    expect(auditLine(row({ table: "ReturnEntry", after: { mo: " MO-3 ", bom: "B", item: "TN", qty: 1, fromDept: "Welding", toDept: "Cut" } })).order).toEqual({ mo: "MO-3" });
    expect(auditLine(row({ table: "MasterOrder", after: { mo: "MO-2", status: "open" } })).order).toEqual({ mo: "MO-2" });
  });

  it("names a close-out log row's parent order, else its sales order — never the ERP's own MO", () => {
    expect(auditLine(row({ table: "CloseoutEntry", after: { orderMo: "MO-4", closeoutMo: "SF01/MO/9", soi: "SOI-1" } })).order).toEqual({ mo: "MO-4" });
    expect(auditLine(row({ table: "CloseoutEntry", after: { orderMo: null, closeoutMo: "SF01/MO/9", soi: "SOI-1" } })).order).toEqual({ soi: "SOI-1" });
    expect(auditLine(row({ table: "CloseoutEntry", after: { orderMo: null, closeoutMo: "SF01/MO/9", soi: "" } })).order).toBeNull();
  });

  it("names none for an account, a setting or a note", () => {
    expect(auditLine(row({ table: "User", subject: "a@b.c", after: { email: "a@b.c", name: "A" } })).order).toBeNull();
    expect(auditLine(row({ table: "Settings", subject: null, after: { leadCut: 4 } })).order).toBeNull();
    expect(auditLine(row({ table: "CloseoutNote", subject: "12", after: { entryId: 12, text: "late" } })).order).toBeNull();
  });
});

describe("auditLine — #289: reason, line and the tables logged since", () => {
  const base: AuditRow = { id: 1, atISO: "2026-12-14T08:00:00.000Z", table: "Worker", rowId: "4", action: "update", actorName: "Mona", via: null, subject: "Ali", changed: ["usualShift"], before: { usualShift: "S9" }, after: { usualShift: "S11" } };
  it("reads the reason and the line off the row, and names the change in words", () => {
    expect(auditLine({ ...base, reason: "Moved to nights", line: "LV" })).toMatchObject({
      who: "Mona", kind: "Worker", what: "Changed the worker Ali", reason: "Moved to nights", line: "LV",
      changes: [{ label: "Usual shift", from: "Day", to: "Night" }],
    });
    expect(auditLine(base)).toMatchObject({ reason: "", line: null });
    expect(auditLine({ ...base, line: "XX" }).line).toBeNull();
  });
  it("keeps an acronym in a sentence", () => {
    expect(auditLine({ ...base, table: "AiSettings", subject: null, changed: ["maxCalls"], before: { maxCalls: 14 }, after: { maxCalls: 9 } }).what).toBe("Changed the AI settings");
    expect(auditLine({ ...base, table: "AiAccess", action: "insert", subject: "sam@x.test", changed: [], before: null, after: { enabled: true } }).what).toBe("Added the AI allowance sam@x.test");
  });
  it("an older recorded row kept its reason inside after; a newer one in the column", () => {
    const tr = { ...base, table: "TrackRow", subject: "SF01/MO/1", changed: ["voided"], before: { cells: [] }, after: { cells: [], voided: true, reason: "twice" } };
    expect(auditLine(tr).reason).toBe("twice");
    expect(auditLine({ ...tr, after: { cells: [], voided: true }, reason: "dup" }).reason).toBe("dup");
  });
});
