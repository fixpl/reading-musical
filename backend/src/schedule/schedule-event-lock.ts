import { NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

/** 일정 자체와 그에 종속된 상태를 바꾸는 요청은 이 행을 먼저 잠근다. */
export async function lockScheduleEvent(tx: Prisma.TransactionClient, productionId: string, eventId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM schedule_events
    WHERE id = ${eventId} AND production_id = ${productionId}
    FOR NO KEY UPDATE`;
  if (!rows.length) throw new NotFoundException("일정을 찾을 수 없어요");
}
