-- MTR items (Planning library › Factory settings): a pair part, and the MTR sheet's names mapped (ADR 0108, #804 #805).
-- Beda's card 15-12: an HV and an LV cable box are one Cable Box (a pair): items of one component with a pair part make a
-- unit together. 'Accessory' = an item that is no plan component, kept apart from the names not mapped. The engine reads
-- an item without case, dashes, underscores or runs of spaces ('HV-Cable Box' = 'hv cable box'). Adds a column and rows;
-- nothing is changed or removed (the table's statement trigger moves TrackMeta.importedAt, so the next figures count them).
ALTER TABLE "LibMtrItem" ADD COLUMN "setPart" TEXT NOT NULL DEFAULT '';

INSERT INTO "LibMtrItem" ("item", "component", "setPart", "sortOrder", "updatedAt")
SELECT v.item, v.component, v.set_part, (SELECT COALESCE(MAX("sortOrder"), 0) FROM "LibMtrItem") + v.n, now()
FROM (VALUES
  -- the pair: one HV + one LV box = one Cable Box
  ('hv cable box', 'Cable Box', 'HV', 1),
  ('lv cable box', 'Cable Box', 'LV', 2),
  ('cable box hv', 'Cable Box', 'HV', 3),
  ('cable box lv', 'Cable Box', 'LV', 4),
  -- the components as the sheet also writes them
  ('to cover', 'Top Cover', '', 5),
  ('mono block frame', 'Mono Frame', '', 6),
  ('drain valve box', 'Drain Valve', '', 7),
  ('d.v box', 'Drain Valve', '', 8),
  ('d. v box', 'Drain Valve', '', 9),
  ('dv box', 'Drain Valve', '', 10),
  ('arrester bracket assembly_33kv (dual)', 'Arrester Bracket', '', 11),
  ('arrester bracket assembly_13.8kv (dual)', 'Arrester Bracket', '', 12),
  ('arrester bracket assembly_33kv (single)', 'Arrester Bracket', '', 13),
  ('arrester bracket assembly_13.8kv (single)', 'Arrester Bracket', '', 14),
  -- accessories: supplied, no plan component
  ('top cover support', 'Accessory', '', 15),
  ('inspection cover', 'Accessory', '', 16),
  ('inspection hole cover', 'Accessory', '', 17),
  ('bushing plate', 'Accessory', '', 18),
  ('hv bushing plate', 'Accessory', '', 19),
  ('top cover gland plate', 'Accessory', '', 20),
  ('galnd plate', 'Accessory', '', 21),
  ('top cover fixing plate', 'Accessory', '', 22),
  ('tap changer', 'Accessory', '', 23),
  ('tap changer support', 'Accessory', '', 24),
  ('marshalling box', 'Accessory', '', 25),
  ('marshaling box', 'Accessory', '', 26),
  ('marshalling box support', 'Accessory', '', 27),
  ('marshaling box support', 'Accessory', '', 28),
  ('marshaling box support for_box_with_10_gland', 'Accessory', '', 29),
  ('marshalling box - 400x250x120mm (lxwxh)_sm', 'Accessory', '', 30),
  ('conservator', 'Accessory', '', 31),
  ('conservator assembly', 'Accessory', '', 32),
  ('conservator assembly (650x1220)_sm', 'Accessory', '', 33),
  ('oil level indicator for conservator', 'Accessory', '', 34),
  ('df buchholz relay', 'Accessory', '', 35),
  ('wti support', 'Accessory', '', 36),
  ('wti support support', 'Accessory', '', 37),
  ('prd pipe 4"', 'Accessory', '', 38),
  ('flange valve', 'Accessory', '', 39),
  ('lifting stiffener', 'Accessory', '', 40),
  ('toggle arrangement assembly', 'Accessory', '', 41),
  ('sec qr code plate', 'Accessory', '', 42),
  ('flat bar', 'Accessory', '', 43),
  ('liquid paint', 'Accessory', '', 44),
  ('jali', 'Accessory', '', 45),
  ('jail', 'Accessory', '', 46)
) AS v(item, component, set_part, n)
ON CONFLICT ("item") DO NOTHING;
