import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";

export const loadPlans = cache(async () => prisma.plan.findMany({ orderBy: { planNo: "asc" } }));

export const loadSettingsRow = cache(async () => prisma.settings.findUnique({ where: { id: 1 } }));
