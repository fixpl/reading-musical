import { Prisma, type AssistantConversationTurn, type AssistantConversationTurnStatus } from "@prisma/client";
import { inquiryRetentionCutoff } from "../inquiries/inquiry-retention";
import type { AssistantContextDto } from "./dto";

export const PENDING_ASSISTANT_TURNS = ["QUEUED", "RUNNING"] as const;
export const conversationPending = { status: { in: [...PENDING_ASSISTANT_TURNS] as AssistantConversationTurnStatus[] } };

export function conversationContextKey(context: AssistantContextDto) {
  const detail = /^\/admin\/(?:members|stories)\/[^/]+\/?$/.test(context.path) ? context.path : "";
  return [context.productionId, context.eventId, context.inquiryId, detail].join("|");
}

export function assistantJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function visibleAssistantAnswer(value: unknown) {
  const answer = object(value) ? JSON.parse(JSON.stringify(value)) as Record<string, unknown> : null;
  const schedule = object(answer?.schedule);
  const preview = object(schedule?.preview);
  const token = preview?.approvalToken;
  if (typeof token === "string") {
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { exp?: number };
      if (!payload.exp || payload.exp * 1000 <= Date.now()) preview!.approvalToken = null;
    } catch { preview!.approvalToken = null; }
  }
  return answer;
}

export function serializeAssistantTurn(row: AssistantConversationTurn) {
  return {
    id: row.id, clientRequestId: row.clientRequestId, question: row.question,
    context: row.context, contextLabel: row.contextLabel, status: row.status,
    answer: visibleAssistantAnswer(row.answer), error: row.error,
    createdAt: row.createdAt, completedAt: row.completedAt
  };
}

export function assistantInquiryIds(value: unknown): string[] {
  const ids = new Set<string>();
  function visit(input: unknown) {
    if (Array.isArray(input)) { input.forEach(visit); return; }
    const row = object(input);
    if (!row) return;
    if (typeof row.inquiryId === "string") ids.add(row.inquiryId);
    if (row.kind === "INQUIRY_REPLY" && typeof row.targetId === "string") ids.add(row.targetId);
    if (typeof row.href === "string") {
      const id = /^\/admin\/inquiries\/([\da-f-]{36})(?:[?#]|$)/i.exec(row.href)?.[1];
      if (id) ids.add(id);
    }
    Object.values(row).forEach(visit);
  }
  visit(value);
  return [...ids];
}

// Remove copied question/history/answer data as well as the source inquiry. Titles can
// contain a copied question, so reset affected titles in the same transaction.
export async function purgeExpiredAssistantTurns(tx: Prisma.TransactionClient, cutoff = inquiryRetentionCutoff(), ownerId?: string) {
  const affected = await tx.$queryRaw<{ id: string }[]>`
    SELECT conversation.id FROM assistant_conversations AS conversation
    WHERE ${ownerId ? Prisma.sql`conversation.owner_id = ${ownerId}` : Prisma.sql`TRUE`}
      AND EXISTS (
        SELECT 1 FROM assistant_conversation_turns AS turn
        WHERE turn.conversation_id = conversation.id AND EXISTS (
          SELECT 1 FROM unnest(turn.inquiry_ids) AS dependency(id)
          LEFT JOIN inquiries ON inquiries.id = dependency.id
          WHERE inquiries.id IS NULL OR inquiries.created_at <= ${cutoff}
        )
      )
    ORDER BY conversation.id FOR UPDATE
  `;
  if (!affected.length) return 0;
  return tx.$executeRaw`
    WITH removed AS (
      DELETE FROM assistant_conversation_turns AS turn
      USING assistant_conversations AS conversation
      WHERE turn.conversation_id = conversation.id
        AND conversation.id IN (${Prisma.join(affected.map(row => row.id))})
        ${ownerId ? Prisma.sql`AND conversation.owner_id = ${ownerId}` : Prisma.empty}
        AND EXISTS (
          SELECT 1 FROM unnest(turn.inquiry_ids) AS dependency(id)
          LEFT JOIN inquiries ON inquiries.id = dependency.id
          WHERE inquiries.id IS NULL OR inquiries.created_at <= ${cutoff}
        )
      RETURNING turn.conversation_id
    )
    UPDATE assistant_conversations SET title = '정리된 대화', updated_at = NOW()
    WHERE id IN (SELECT conversation_id FROM removed)
  `;
}

export async function assistantInquiriesLive(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return true;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM inquiries
    WHERE id IN (${Prisma.join(ids)}) AND created_at > ${inquiryRetentionCutoff()}
    ORDER BY id FOR SHARE
  `;
  return rows.length === ids.length;
}
