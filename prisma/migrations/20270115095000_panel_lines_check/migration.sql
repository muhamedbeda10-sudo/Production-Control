-- The LV panel products LSS (#1150) and SLP (#1156) are plan lines of their own, made as PSS: the library tables that
-- keep a line (components, routing, paper form codes, expected papers) take them too. Without it the LSS migration's
-- copy of PSS's rows broke the line check and the deploy stopped (#1164). Named before 20270115100000_lss_panel so it
-- runs first.
ALTER TABLE "LibComponent" DROP CONSTRAINT "LibComponent_check";
ALTER TABLE "LibComponent" ADD CONSTRAINT "LibComponent_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS', 'LSS', 'SLP') AND btrim("name") <> '' AND ("perUnit" IS NULL OR "perUnit" > 0));
ALTER TABLE "LibRouting" DROP CONSTRAINT "LibRouting_check";
ALTER TABLE "LibRouting" ADD CONSTRAINT "LibRouting_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS', 'LSS', 'SLP') AND btrim("component") <> '' AND "step" >= 1 AND "partNo" >= 0);
ALTER TABLE "PaperFormCode" DROP CONSTRAINT "PaperFormCode_check";
ALTER TABLE "PaperFormCode" ADD CONSTRAINT "PaperFormCode_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS', 'LSS', 'SLP') AND btrim("code") <> '' AND "partNo" >= 0);
ALTER TABLE "PlantDeptPaper" DROP CONSTRAINT "PlantDeptPaper_check";
ALTER TABLE "PlantDeptPaper" ADD CONSTRAINT "PlantDeptPaper_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS', 'LSS', 'SLP'));
