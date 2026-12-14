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

-- ---- the seed: 14002E13M13's core frame (the pilot Beda reviews first), read off 058-14002E13D12 and 023-14002E13D13 ----
-- Frame "core": x along the beams from their middle (HV end +), y up from the base feet's underside, z across from the
-- core's middle (LV front +); the webs sit on the yoke (203.04 wide), the flanges outward. The supporting rod angles
-- and their ribs are not dimensioned on the drawing: their rows say so.
INSERT INTO "LibShape3d" ("ord", "modelId", "partId", "piece", "plate", "frame", "plane", "at", "outline", "holes", "thkMm", "source", "updatedAt")
SELECT v.*, CURRENT_TIMESTAMP FROM (VALUES
  (1, '14002E13M13', '14002E13M13-CF-005', 1, 1, 'core', 'xy', '-595 22 -106.5', '0 0; 1190 0; 1190 135; 0 135', '30 35 18; 30 100 18; 1160 35 18; 1160 100 18', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (2, '14002E13M13', '14002E13M13-CF-005', 1, 2, 'core', 'xz', '-595 22 -166.5', '0 0; 1190 0; 1190 65; 0 65', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (3, '14002E13M13', '14002E13M13-CF-005', 1, 3, 'core', 'xz', '-595 152 -196.5', '0 0; 1190 0; 1190 95; 0 95', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (4, '14002E13M13', '14002E13M13-CF-005', 2, 1, 'core', 'xy', '-595 22 101.5', '0 0; 1190 0; 1190 135; 0 135', '30 35 18; 30 100 18; 1160 35 18; 1160 100 18', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (5, '14002E13M13', '14002E13M13-CF-005', 2, 2, 'core', 'xz', '-595 22 101.5', '0 0; 1190 0; 1190 65; 0 65', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (6, '14002E13M13', '14002E13M13-CF-005', 2, 3, 'core', 'xz', '-595 152 101.5', '0 0; 1190 0; 1190 95; 0 95', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (7, '14002E13M13', '14002E13M13-CF-003', 1, 1, 'core', 'xy', '-595 997 -106.5', '0 0; 1190 0; 1190 160; 0 160', '30 40 18; 30 120 18; 1160 40 18; 1160 120 18', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (8, '14002E13M13', '14002E13M13-CF-003', 1, 2, 'core', 'xz', '-595 997 -196.5', '0 0; 1190 0; 1190 95; 0 95', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (9, '14002E13M13', '14002E13M13-CF-003', 1, 3, 'core', 'xz', '-595 1152 -151.5', '0 0; 1190 0; 1190 50; 0 50', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (10, '14002E13M13', '14002E13M13-CF-004', 1, 1, 'core', 'xy', '-595 997 101.5', '0 0; 1190 0; 1190 160; 0 160', '30 40 18; 30 120 18; 1160 40 18; 1160 120 18', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (11, '14002E13M13', '14002E13M13-CF-004', 1, 2, 'core', 'xz', '-595 997 101.5', '0 0; 1190 0; 1190 95; 0 95', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (12, '14002E13M13', '14002E13M13-CF-004', 1, 3, 'core', 'xz', '-595 1152 101.5', '0 0; 1190 0; 1190 50; 0 50', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (13, '14002E13M13', '14002E13M13-CF-007', 1, 1, 'core', 'yz', '-387.5 28 -106.5', '0 0; 123 0; 123 -90; 0 -60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (14, '14002E13M13', '14002E13M13-CF-007', 2, 1, 'core', 'yz', '-2.5 28 -106.5', '0 0; 123 0; 123 -90; 0 -60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (15, '14002E13M13', '14002E13M13-CF-007', 3, 1, 'core', 'yz', '382.5 28 -106.5', '0 0; 123 0; 123 -90; 0 -60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (16, '14002E13M13', '14002E13M13-CF-007', 4, 1, 'core', 'yz', '-387.5 28 106.5', '0 0; 123 0; 123 90; 0 60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (17, '14002E13M13', '14002E13M13-CF-007', 5, 1, 'core', 'yz', '-2.5 28 106.5', '0 0; 123 0; 123 90; 0 60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (18, '14002E13M13', '14002E13M13-CF-007', 6, 1, 'core', 'yz', '382.5 28 106.5', '0 0; 123 0; 123 90; 0 60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (19, '14002E13M13', '14002E13M13-CF-008', 1, 1, 'core', 'yz', '-195 1002 -106.5', '0 0; 150 0; 150 -45; 0 -15', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (20, '14002E13M13', '14002E13M13-CF-008', 2, 1, 'core', 'yz', '190 1002 -106.5', '0 0; 150 0; 150 -45; 0 -15', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (21, '14002E13M13', '14002E13M13-CF-008', 3, 1, 'core', 'yz', '-195 1002 106.5', '0 0; 150 0; 150 45; 0 15', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (22, '14002E13M13', '14002E13M13-CF-008', 4, 1, 'core', 'yz', '190 1002 106.5', '0 0; 150 0; 150 45; 0 15', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (23, '14002E13M13', '14002E13M13-CF-002', 1, 1, 'core', 'xz', '-450 0 -260', '0 0; 100 0; 100 520; 0 520', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (24, '14002E13M13', '14002E13M13-CF-002', 1, 2, 'core', 'yz', '-450 0 -260', '0 0; 20 0; 20 520; 0 520', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (25, '14002E13M13', '14002E13M13-CF-002', 2, 1, 'core', 'xz', '350 0 -260', '0 0; 100 0; 100 520; 0 520', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (26, '14002E13M13', '14002E13M13-CF-002', 2, 2, 'core', 'yz', '445 0 -260', '0 0; 20 0; 20 520; 0 520', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (27, '14002E13M13', '14002E13M13-CF-006', 1, 1, 'core', 'xz', '-615 1187 -290', '0 0; 110 0; 110 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (28, '14002E13M13', '14002E13M13-CF-006', 1, 2, 'core', 'yz', '-615 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (29, '14002E13M13', '14002E13M13-CF-006', 1, 3, 'core', 'yz', '-510 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (30, '14002E13M13', '14002E13M13-CF-006', 2, 1, 'core', 'xz', '505 1187 -290', '0 0; 110 0; 110 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (31, '14002E13M13', '14002E13M13-CF-006', 2, 2, 'core', 'yz', '505 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (32, '14002E13M13', '14002E13M13-CF-006', 2, 3, 'core', 'yz', '610 1157 -290', '0 0; 30 0; 30 580; 0 580', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (33, '14002E13M13', '14002E13M13-CF-001', 1, 1, 'core', 'xy', '-417.5 1157 -196.5', '0 0; 60 0; 60 60; 0 60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (34, '14002E13M13', '14002E13M13-CF-001', 1, 2, 'core', 'xz', '-417.5 1212 -246.5', '0 0; 60 0; 60 50; 0 50', '30 25 10', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (35, '14002E13M13', '14002E13M13-CF-009', 1, 1, 'core', 'yz', '-390 1157 -196.5', '0 0; 55 0; 55 -45', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (36, '14002E13M13', '14002E13M13-CF-001', 2, 1, 'core', 'xy', '397.5 1157 -196.5', '0 0; 60 0; 60 60; 0 60', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (37, '14002E13M13', '14002E13M13-CF-001', 2, 2, 'core', 'xz', '397.5 1212 -246.5', '0 0; 60 0; 60 50; 0 50', '30 25 10', 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (38, '14002E13M13', '14002E13M13-CF-009', 2, 1, 'core', 'yz', '425 1157 -196.5', '0 0; 55 0; 55 -45', NULL, 5, '058-14002E13D12 / 023-14002E13D13 (PDF p11-12)'),
  (39, '14002E13M13', '14002E13M13-CF-011', 1, 1, 'core', 'xy', '-570 80 -111.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (40, '14002E13M13', '14002E13M13-CF-011', 1, 2, 'core', 'xz', '-570 125 -156.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (41, '14002E13M13', '14002E13M13-CF-012', 1, 1, 'core', 'xy', '-570 80 -101.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (42, '14002E13M13', '14002E13M13-CF-012', 1, 2, 'core', 'xz', '-570 125 -101.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (43, '14002E13M13', '14002E13M13-CF-010', 1, 1, 'core', 'yz', '-562.5 80 -106.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (44, '14002E13M13', '14002E13M13-CF-010', 2, 1, 'core', 'yz', '-522.5 80 -106.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (45, '14002E13M13', '14002E13M13-CF-010', 3, 1, 'core', 'yz', '-542.5 80 -101.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (46, '14002E13M13', '14002E13M13-CF-011', 2, 1, 'core', 'xy', '510 80 -111.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (47, '14002E13M13', '14002E13M13-CF-011', 2, 2, 'core', 'xz', '510 125 -156.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (48, '14002E13M13', '14002E13M13-CF-012', 2, 1, 'core', 'xy', '510 80 -101.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (49, '14002E13M13', '14002E13M13-CF-012', 2, 2, 'core', 'xz', '510 125 -101.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (50, '14002E13M13', '14002E13M13-CF-010', 4, 1, 'core', 'yz', '517.5 80 -106.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (51, '14002E13M13', '14002E13M13-CF-010', 5, 1, 'core', 'yz', '557.5 80 -106.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (52, '14002E13M13', '14002E13M13-CF-010', 6, 1, 'core', 'yz', '537.5 80 -101.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (53, '14002E13M13', '14002E13M13-CF-011', 3, 1, 'core', 'xy', '-570 80 106.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (54, '14002E13M13', '14002E13M13-CF-011', 3, 2, 'core', 'xz', '-570 125 106.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (55, '14002E13M13', '14002E13M13-CF-012', 3, 1, 'core', 'xy', '-570 80 96.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (56, '14002E13M13', '14002E13M13-CF-012', 3, 2, 'core', 'xz', '-570 125 51.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (57, '14002E13M13', '14002E13M13-CF-010', 7, 1, 'core', 'yz', '-562.5 80 106.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (58, '14002E13M13', '14002E13M13-CF-010', 8, 1, 'core', 'yz', '-522.5 80 106.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (59, '14002E13M13', '14002E13M13-CF-010', 9, 1, 'core', 'yz', '-542.5 80 101.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (60, '14002E13M13', '14002E13M13-CF-011', 4, 1, 'core', 'xy', '510 80 106.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (61, '14002E13M13', '14002E13M13-CF-011', 4, 2, 'core', 'xz', '510 125 106.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (62, '14002E13M13', '14002E13M13-CF-012', 4, 1, 'core', 'xy', '510 80 96.5', '0 0; 60 0; 60 50; 0 50', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (63, '14002E13M13', '14002E13M13-CF-012', 4, 2, 'core', 'xz', '510 125 51.5', '0 0; 60 0; 60 50; 0 50', '30 25 18', 5, '≈ size and place: not dimensioned on 058 / 023'),
  (64, '14002E13M13', '14002E13M13-CF-010', 10, 1, 'core', 'yz', '517.5 80 106.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (65, '14002E13M13', '14002E13M13-CF-010', 11, 1, 'core', 'yz', '557.5 80 106.5', '0 0; 45 0; 45 45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023'),
  (66, '14002E13M13', '14002E13M13-CF-010', 12, 1, 'core', 'yz', '537.5 80 101.5', '0 0; 45 0; 45 -45', NULL, 5, '≈ size and place: not dimensioned on 058 / 023')
) AS v(ord, "modelId", "partId", piece, plate, frame, plane, at, outline, holes, thk, source)
ON CONFLICT ("modelId", "partId", "piece", "plate") DO NOTHING;
