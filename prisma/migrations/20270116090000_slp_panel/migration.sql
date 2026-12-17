-- SLP, a fourth LV panel product, made as PSS (Beda 17-12, #1156): its components and route start as PSS's own rows
-- (Factory settings › Components and Routing; changed there afterwards). Add only. The tables' audit and statement
-- triggers keep the Change history and move the inputs' stamp.
INSERT INTO "LibComponent" ("line", "name", "perUnit", "sortOrder", "updatedAt")
SELECT 'SLP', "name", "perUnit", "sortOrder", now() FROM "LibComponent" WHERE "line" = 'PSS'
ON CONFLICT ("line", "name") DO NOTHING;

INSERT INTO "LibRouting" ("line", "component", "partNo", "step", "stage", "machines", "finish", "note", "updatedAt")
SELECT 'SLP', "component", "partNo", "step", "stage", "machines", "finish", "note", now() FROM "LibRouting" WHERE "line" = 'PSS'
ON CONFLICT ("line", "component", "partNo", "step") DO NOTHING;
