import { Prisma, type EmailDeliveryStatus } from "@prisma/client";

export type AssistantMailStatus = {
  queued: number; processing: number; sent: number; failed: number; skipped: number; untracked: number;
};

type Draft = { id: string; confirmedAt: Date | null; emailCount: number };
type Count = { draftId: string; status: EmailDeliveryStatus; count: number };
const field = { QUEUED: "queued", PROCESSING: "processing", SENT: "sent", FAILED: "failed", SKIPPED: "skipped" } as const;

/** Read immutable task identifiers from the outbox. Older unlinked replies cannot establish a delivery result. */
export async function workMailStatuses(db: Pick<Prisma.TransactionClient, "$queryRaw">, drafts: Draft[]) {
  const result = new Map<string, AssistantMailStatus>();
  for (const draft of drafts) {
    if (draft.confirmedAt) result.set(draft.id, { queued: 0, processing: 0, sent: 0, failed: 0, skipped: 0, untracked: draft.emailCount });
  }
  if (result.size === 0) return result;
  const counts = await db.$queryRaw<Count[]>`
    SELECT metadata->>'draftId' AS "draftId", status::text AS status, count(*)::int AS count
    FROM email_deliveries
    WHERE template_key IN ('schedule.attendance_reminder', 'inquiry.reply') AND metadata ? 'draftId'
      AND metadata->>'draftId' IN (${Prisma.join([...result.keys()])})
    GROUP BY metadata->>'draftId', status`;
  for (const row of counts) {
    const progress = result.get(row.draftId)!;
    progress[field[row.status]] += row.count;
    progress.untracked = Math.max(0, progress.untracked - row.count);
  }
  return result;
}
