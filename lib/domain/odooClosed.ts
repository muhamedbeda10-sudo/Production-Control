// The Closed (Odoo) figure an order's rows were once typed with on the Plan
// Tracker's "Edit order" (gone with the trackers' editing): the Close-out log
// rows it wrote are still read — a correction among them carries a quantity
// below zero and counts (lib/domain/trackerCloseout.ts).

/** `source` of a Close-out log row typed on the Plan Tracker — filed under
 *  its order (orderMo / orderItem), with no Daily log closing behind it. */
export const ODOO_TRACKER_SOURCE = "tracker";
