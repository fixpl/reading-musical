import { ConflictException } from "@nestjs/common";
import { AssistantWorkKind, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { inquiryRetentionCutoff } from "../inquiries/inquiry-retention";

type Tx = Prisma.TransactionClient;
type Recipient = { id: string; label: string; email: string | null };
type Target = {
  kind: AssistantWorkKind; id: string; label: string; productionId: string | null;
  context: string; eventAt: string | null; version: string; inquiryRevision: number | null; recipients: Recipient[];
};

export const workTargetChanged = () => new ConflictException({
  code: "WORK_TARGET_CHANGED", message: "대상이나 상담 내용이 바뀌었어요. 최신 내용을 확인해 주세요."
});
export const fingerprint = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");

/** Schedule mutations lock the event before changing attendance. Also protect mutable recipient preferences while queuing. */
export async function lockWorkTarget(tx: Tx, kind: AssistantWorkKind, id: string) {
  if (kind === "INQUIRY_REPLY") {
    await tx.$queryRaw`SELECT id FROM inquiries WHERE id = ${id} FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT p.id FROM productions p JOIN schedule_events e ON e.production_id = p.id WHERE e.id = ${id} FOR SHARE OF p`;
    await tx.$queryRaw`SELECT id FROM schedule_events WHERE id = ${id} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT a.id FROM attendances a JOIN memberships m ON m.id = a.membership_id JOIN users u ON u.id = m.user_id
      WHERE a.event_id = ${id} ORDER BY u.id FOR SHARE OF m, u, a`;
  }
}

export async function workTarget(tx: Tx, kind: AssistantWorkKind, id: string): Promise<Target> {
  if (kind === "INQUIRY_REPLY") {
    const inquiry = await tx.inquiry.findFirst({
      where: { id, createdAt: { gt: inquiryRetentionCutoff() }, status: { not: "CLOSED" } },
      select: { orgName: true, message: true, revision: true, email: true, messages: {
        where: { public: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { body: true }
      } }
    });
    if (!inquiry) throw workTargetChanged();
    return { kind, id, label: inquiry.orgName, productionId: null, context: inquiry.messages[0]?.body ?? inquiry.message,
      eventAt: null, version: String(inquiry.revision), inquiryRevision: inquiry.revision,
      recipients: [{ id, label: inquiry.orgName, email: inquiry.email }] };
  }

  const event = await tx.scheduleEvent.findFirst({
    where: { id, type: "REHEARSAL", startAt: { gt: new Date() }, production: { archived: false, deletedAt: null } },
    select: { title: true, startAt: true, endAt: true, location: true, productionId: true, production: { select: { title: true } } }
  });
  if (!event) throw workTargetChanged();
  const attendances = await tx.attendance.findMany({
    where: { eventId: id, status: "INVITED", membership: { productionId: event.productionId, user: { status: "ACTIVE" } } },
    orderBy: { membershipId: "asc" }, select: { membership: { select: { user: { select: { id: true, name: true, email: true, emailNotify: true } } } } }
  });
  const recipients = attendances.map(({ membership: { user } }) => ({ id: user.id, label: user.name, email: user.emailNotify ? user.email : null }));
  return { kind, id, label: event.title, productionId: event.productionId, context: event.production.title,
    eventAt: event.startAt.toISOString(), version: fingerprint([event]), inquiryRevision: null, recipients };
}

export function previewOf(target: Target, ownerId: string) {
  const { kind, id: targetId, label: targetLabel, recipients, context, eventAt, inquiryRevision } = target;
  return {
    kind, targetId, targetLabel, context, eventAt, inquiryRevision,
    recipients: recipients.map(({ id, label }) => ({ id, label })), recipientCount: recipients.length,
    emailCount: recipients.filter(({ email }) => email !== null).length,
    previewKey: fingerprint([ownerId, kind, targetId, target.version, recipients])
  };
}
