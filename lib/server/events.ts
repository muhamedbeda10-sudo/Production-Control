import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import type { AppEventType } from "@/lib/domain/appEvents";

// What happened in the app, recorded by the action that did it — once it is
// done, never inside a transaction that could still be rolled back — with who
// did it. Recording never fails the action: what was done stays done.

export interface EmitInput {
  type: AppEventType;
  /** What it is about — an MO, a tank — when there is one thing. */
  subject?: string | null;
  /** The sentence, without who: "Closed SF01/MO/06326". */
  summary: string;
  data?: Prisma.InputJsonObject;
}

const SUMMARY_MAX = 500;
const SUBJECT_MAX = 200;

/** A list of things as a short subject: the first few, then how many more. */
export function listed(items: readonly string[], max = 3): string {
  return items.length <= max ? items.join(", ") : `${items.slice(0, max).join(", ")} +${items.length - max} more`;
}

export async function emitEvent(e: EmitInput): Promise<void> {
  try {
    const me = await getCurrentUser();
    await prisma.appEvent.create({
      data: {
        type: e.type,
        actorId: me?.id ?? null,
        actorName: me?.name ?? "The app",
        subject: e.subject ? e.subject.slice(0, SUBJECT_MAX) : null,
        summary: e.summary.slice(0, SUMMARY_MAX),
        data: e.data ?? {},
      },
    });
  } catch (err) {
    console.error(`events: could not record ${e.type}`, err);
  }
}
