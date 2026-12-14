-- The cut parts drawn as their design drawings show them (#758, Beda 14-12: "everything in its real shape", drawn from
-- the PDF + DXF, kept in the Planning library and changed in the app): one row = one flat plate of one piece of a cut
-- part, its outline and holes in a plane of an assembly's own frame (lib/domain/drawnShape.ts). The TR 3D view on Trace
-- draws a map line's cut parts from these rows. Expand only.

-- CreateTable
CREATE TABLE "LibShape3d" (
    "id" SERIAL NOT NULL,
    "ord" INTEGER NOT NULL,
    "modelId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "piece" INTEGER NOT NULL,
    "plate" INTEGER NOT NULL,
    "frame" TEXT NOT NULL,
    "plane" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "outline" TEXT NOT NULL,
    "holes" TEXT,
    "thkMm" DECIMAL(65,30) NOT NULL,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibShape3d_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LibShape3d_modelId_idx" ON "LibShape3d"("modelId");

-- CreateIndex
CREATE INDEX "LibShape3d_ord_idx" ON "LibShape3d"("ord");

-- CreateIndex
CREATE UNIQUE INDEX "LibShape3d_modelId_partId_piece_plate_key" ON "LibShape3d"("modelId", "partId", "piece", "plate");

-- What the screen checks, kept by the database too.
ALTER TABLE "LibShape3d" ADD CONSTRAINT "LibShape3d_check" CHECK ("piece" >= 1 AND "plate" >= 1 AND "thkMm" > 0 AND "frame" IN ('core') AND "plane" IN ('xy', 'xz', 'yz'));

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('LibShape3d', 'id');

-- The assistant may read the library (no person's data in it).
GRANT SELECT ON TABLE public."LibShape3d" TO ai_reader;

-- ---- the seed: 14002E13M13's core frame (the pilot Beda reviews first), read off 058-14002E13D13 rev 2 sheet 2 (#760) ----
-- Frame "core": x along the beams from their middle (HV end +), y up from the base feet's underside, z across from the
-- core's middle (LV front +); the webs sit on the yoke (203.04 wide), the flanges outward. The upper stiffeners' place
-- along the beam is not dimensioned: their rows say so. The rod angles and the tapchanger support rib are on no sheet of
-- the drawing: no rows (Beda's card).
INSERT INTO "LibShape3d" ("ord", "modelId", "partId", "piece", "plate", "frame", "plane", "at", "outline", "holes", "thkMm", "source", "updatedAt")
SELECT v.*, CURRENT_TIMESTAMP FROM (VALUES
  (1, '14002E13M13', '14002E13M13-CF-005', 1, 1, 'core', 'xy', '-595 22 -106.5', '0 0; 1190 0; 1190 135; 0 135', '110 35 18; 110 100 18; 1080 35 18; 1080 100 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (2, '14002E13M13', '14002E13M13-CF-005', 1, 2, 'core', 'xz', '-595 152 -201.5', '0 0; 1190 0; 1190 95; 0 95', '20 20 18; 402.5 20 18; 787.5 20 18; 1170 20 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (3, '14002E13M13', '14002E13M13-CF-005', 1, 3, 'core', 'xz', '-595 22 -171.5', '0 0; 1190 0; 1190 65; 0 65', '210 25 14; 980 25 14', 5, '058-14002E13D13 rev 2 sheet 2'),
  (4, '14002E13M13', '14002E13M13-CF-005', 2, 1, 'core', 'xy', '-595 22 101.5', '0 0; 1190 0; 1190 135; 0 135', '110 35 18; 110 100 18; 1080 35 18; 1080 100 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (5, '14002E13M13', '14002E13M13-CF-005', 2, 2, 'core', 'xz', '-595 152 106.5', '0 0; 1190 0; 1190 95; 0 95', '20 75 18; 402.5 75 18; 787.5 75 18; 1170 75 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (6, '14002E13M13', '14002E13M13-CF-005', 2, 3, 'core', 'xz', '-595 22 106.5', '0 0; 1190 0; 1190 65; 0 65', '210 40 14; 980 40 14', 5, '058-14002E13D13 rev 2 sheet 2'),
  (7, '14002E13M13', '14002E13M13-CF-007', 1, 1, 'core', 'yz', '-527.5 28 -106.5', '0 -15; 0 -60; 123 -90; 123 -15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (8, '14002E13M13', '14002E13M13-CF-007', 2, 1, 'core', 'yz', '-2.5 28 -106.5', '0 -15; 0 -60; 123 -90; 123 -15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (9, '14002E13M13', '14002E13M13-CF-007', 3, 1, 'core', 'yz', '522.5 28 -106.5', '0 -15; 0 -60; 123 -90; 123 -15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (10, '14002E13M13', '14002E13M13-CF-007', 4, 1, 'core', 'yz', '-527.5 28 106.5', '0 15; 0 60; 123 90; 123 15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (11, '14002E13M13', '14002E13M13-CF-007', 5, 1, 'core', 'yz', '-2.5 28 106.5', '0 15; 0 60; 123 90; 123 15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (12, '14002E13M13', '14002E13M13-CF-007', 6, 1, 'core', 'yz', '522.5 28 106.5', '0 15; 0 60; 123 90; 123 15; 108 0; 15 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (13, '14002E13M13', '14002E13M13-CF-003', 1, 1, 'core', 'xy', '-595 997 -106.5', '0 0; 1190 0; 1190 160; 0 160', '110 95 18; 110 30 18; 1080 95 18; 1080 30 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (14, '14002E13M13', '14002E13M13-CF-003', 1, 2, 'core', 'xz', '-595 997 -201.5', '0 0; 90 0; 90 95; 0 95', '30 20 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (15, '14002E13M13', '14002E13M13-CF-003', 1, 3, 'core', 'xz', '-285 997 -201.5', '0 0; 185 0; 185 95; 0 95', '92.5 20 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (16, '14002E13M13', '14002E13M13-CF-003', 1, 4, 'core', 'xz', '100 997 -201.5', '0 0; 185 0; 185 95; 0 95', '92.5 20 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (17, '14002E13M13', '14002E13M13-CF-003', 1, 5, 'core', 'xz', '505 997 -201.5', '0 0; 90 0; 90 95; 0 95', '60 20 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (18, '14002E13M13', '14002E13M13-CF-003', 1, 6, 'core', 'xz', '-595 1152 -101.5', '0 0; 1190 0; 1190 30; 0 30', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (19, '14002E13M13', '14002E13M13-CF-004', 1, 1, 'core', 'xy', '-595 997 101.5', '0 0; 1190 0; 1190 160; 0 160', '110 95 18; 110 30 18; 1080 95 18; 1080 30 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (20, '14002E13M13', '14002E13M13-CF-004', 1, 2, 'core', 'xz', '-595 997 106.5', '0 0; 90 0; 90 95; 0 95', '30 75 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (21, '14002E13M13', '14002E13M13-CF-004', 1, 3, 'core', 'xz', '-285 997 106.5', '0 0; 185 0; 185 95; 0 95', '92.5 75 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (22, '14002E13M13', '14002E13M13-CF-004', 1, 4, 'core', 'xz', '100 997 106.5', '0 0; 185 0; 185 95; 0 95', '92.5 75 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (23, '14002E13M13', '14002E13M13-CF-004', 1, 5, 'core', 'xz', '505 997 106.5', '0 0; 90 0; 90 95; 0 95', '60 75 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (24, '14002E13M13', '14002E13M13-CF-004', 1, 6, 'core', 'xz', '-595 1152 71.5', '0 0; 1190 0; 1190 30; 0 30', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (25, '14002E13M13', '14002E13M13-CF-010', 1, 1, 'core', 'yz', '-542.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (26, '14002E13M13', '14002E13M13-CF-010', 2, 1, 'core', 'yz', '-280.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (27, '14002E13M13', '14002E13M13-CF-010', 3, 1, 'core', 'yz', '-107.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (28, '14002E13M13', '14002E13M13-CF-010', 4, 1, 'core', 'yz', '102.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (29, '14002E13M13', '14002E13M13-CF-010', 5, 1, 'core', 'yz', '275.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (30, '14002E13M13', '14002E13M13-CF-010', 6, 1, 'core', 'yz', '537.5 1002 -106.5', '0 -10; 0 -85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (31, '14002E13M13', '14002E13M13-CF-010', 7, 1, 'core', 'yz', '-542.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (32, '14002E13M13', '14002E13M13-CF-010', 8, 1, 'core', 'yz', '-280.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (33, '14002E13M13', '14002E13M13-CF-010', 9, 1, 'core', 'yz', '-107.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (34, '14002E13M13', '14002E13M13-CF-010', 10, 1, 'core', 'yz', '102.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (35, '14002E13M13', '14002E13M13-CF-010', 11, 1, 'core', 'yz', '275.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (36, '14002E13M13', '14002E13M13-CF-010', 12, 1, 'core', 'yz', '537.5 1002 106.5', '0 10; 0 85; 50 0; 10 0', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (37, '14002E13M13', '14002E13M13-CF-008', 1, 1, 'core', 'yz', '-332.5 1002 -106.5', '0 -10; 0 -15; 150 -45; 150 -10; 140 0; 10 0', NULL, 5, '058 sheet 2: count and shape as drawn, place along the beam ≈ (not dimensioned)'),
  (38, '14002E13M13', '14002E13M13-CF-008', 2, 1, 'core', 'yz', '327.5 1002 -106.5', '0 -10; 0 -15; 150 -45; 150 -10; 140 0; 10 0', NULL, 5, '058 sheet 2: count and shape as drawn, place along the beam ≈ (not dimensioned)'),
  (39, '14002E13M13', '14002E13M13-CF-008', 3, 1, 'core', 'yz', '-332.5 1002 106.5', '0 10; 0 15; 150 45; 150 10; 140 0; 10 0', NULL, 5, '058 sheet 2: count and shape as drawn, place along the beam ≈ (not dimensioned)'),
  (40, '14002E13M13', '14002E13M13-CF-008', 4, 1, 'core', 'yz', '327.5 1002 106.5', '0 10; 0 15; 150 45; 150 10; 140 0; 10 0', NULL, 5, '058 sheet 2: count and shape as drawn, place along the beam ≈ (not dimensioned)'),
  (41, '14002E13M13', '14002E13M13-CF-002', 1, 1, 'core', 'xz', '-435 0 -260', '0 0; 100 0; 100 520; 0 520', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (42, '14002E13M13', '14002E13M13-CF-002', 1, 2, 'core', 'yz', '-435 0 -260', '0 0; 20 0; 20 520; 0 520', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (43, '14002E13M13', '14002E13M13-CF-002', 2, 1, 'core', 'xz', '335 0 -260', '0 0; 100 0; 100 520; 0 520', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (44, '14002E13M13', '14002E13M13-CF-002', 2, 2, 'core', 'yz', '430 0 -260', '0 0; 20 0; 20 520; 0 520', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (45, '14002E13M13', '14002E13M13-CF-006', 1, 1, 'core', 'xz', '-615 1187 -290', '0 0; 110 0; 110 580; 0 580', '55 20 18; 55 560 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (46, '14002E13M13', '14002E13M13-CF-006', 1, 2, 'core', 'yz', '-615 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (47, '14002E13M13', '14002E13M13-CF-006', 1, 3, 'core', 'yz', '-510 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (48, '14002E13M13', '14002E13M13-CF-006', 2, 1, 'core', 'xz', '505 1187 -290', '0 0; 110 0; 110 580; 0 580', '55 20 18; 55 560 18', 5, '058-14002E13D13 rev 2 sheet 2'),
  (49, '14002E13M13', '14002E13M13-CF-006', 2, 2, 'core', 'yz', '505 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (50, '14002E13M13', '14002E13M13-CF-006', 2, 3, 'core', 'yz', '610 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (51, '14002E13M13', '14002E13M13-CF-001', 1, 1, 'core', 'xz', '-417.5 1157 -156.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (52, '14002E13M13', '14002E13M13-CF-001', 1, 2, 'core', 'xy', '-417.5 1162 -161.5', '0 0; 60 0; 60 60; 0 60', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (53, '14002E13M13', '14002E13M13-CF-001', 1, 3, 'core', 'xz', '-417.5 1222 -191.5', '0 0; 60 0; 60 35; 0 35', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (54, '14002E13M13', '14002E13M13-CF-001', 1, 4, 'core', 'xy', '-417.5 1222 -196.5', '0 0; 60 0; 60 55; 0 55', '30 30 10', 5, '058-14002E13D13 rev 2 sheet 2'),
  (55, '14002E13M13', '14002E13M13-CF-001', 2, 1, 'core', 'xz', '397.5 1157 -156.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (56, '14002E13M13', '14002E13M13-CF-001', 2, 2, 'core', 'xy', '397.5 1162 -161.5', '0 0; 60 0; 60 60; 0 60', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (57, '14002E13M13', '14002E13M13-CF-001', 2, 3, 'core', 'xz', '397.5 1222 -191.5', '0 0; 60 0; 60 35; 0 35', NULL, 5, '058-14002E13D13 rev 2 sheet 2'),
  (58, '14002E13M13', '14002E13M13-CF-001', 2, 4, 'core', 'xy', '397.5 1222 -196.5', '0 0; 60 0; 60 55; 0 55', '30 30 10', 5, '058-14002E13D13 rev 2 sheet 2')
) AS v(ord, "modelId", "partId", piece, plate, frame, plane, at, outline, holes, thk, source)
ON CONFLICT ("modelId", "partId", "piece", "plate") DO NOTHING;
