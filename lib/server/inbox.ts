import "server-only";
import { prisma } from "@/lib/db";

/** A legacy subscription can only be removed by its own account. */
export async function removeLegacyDevice(userId: number, endpoint: string): Promise<void> {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
