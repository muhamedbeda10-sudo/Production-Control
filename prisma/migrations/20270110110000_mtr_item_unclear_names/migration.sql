-- MTR items (Planning library › Factory settings): the MTR sheet's old unclear names mapped (ADR 0108, #810).
-- Beda's card 15-12 "As I suggest": LV link boxes and Mono Block = Mono Box, Cable Box With Holes = Cable Box, the plates,
-- enclosures and MB Connection = Accessory. Names are in the engine's item key form (no case, dashes, underscores or runs
-- of spaces). Left not mapped: 'Tank & Top Cover' and 'HV/LV Cable Box' (one line = two components), '120', '10019E11M11'.
-- Adds rows only (the table's statement trigger moves TrackMeta.importedAt, so the next figures count them).
INSERT INTO "LibMtrItem" ("item", "component", "setPart", "sortOrder", "updatedAt")
SELECT v.item, v.component, '', (SELECT COALESCE(MAX("sortOrder"), 0) FROM "LibMtrItem") + v.n, now()
FROM (VALUES
  ('tx lv link box 630a monoblock sm', 'Mono Box', 1),
  ('tx lv link box 850a monoblock sm', 'Mono Box', 2),
  ('lv link box', 'Mono Box', 3),
  ('mono box lv link box', 'Mono Box', 4),
  ('mono block', 'Mono Box', 5),
  ('mono block sm', 'Mono Box', 6),
  ('mono block box', 'Mono Box', 7),
  ('cable box with holes', 'Cable Box', 8),
  ('top cover plate', 'Accessory', 9),
  ('cover plate', 'Accessory', 10),
  ('encloser', 'Accessory', 11),
  ('enclosure', 'Accessory', 12),
  ('dry type enclosure', 'Accessory', 13),
  ('dry enclosure', 'Accessory', 14),
  ('mb connection', 'Accessory', 15)
) AS v(item, component, n)
ON CONFLICT ("item") DO NOTHING;
