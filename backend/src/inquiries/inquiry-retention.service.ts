import { purgeExpiredAssistantTurns } from "../admin/assistant-conversations-data";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { INQUIRY_MAIL_TEMPLATES, inquiryRetentionCutoff } from "./inquiry-retention";

const BATCH_SIZE = 500;

@Injectable()
export class InquiryRetentionService {
  constructor(private readonly prisma: PrismaService) {}

  countExpired(cutoff = inquiryRetentionCutoff()) {
    return this.prisma.inquiry.count({ where: { createdAt: { lte: cutoff } } });
  }

  purgeExpiredBatch(cutoff = inquiryRetentionCutoff()) {
    return this.prisma.$transaction(async (tx) => {
      await purgeExpiredAssistantTurns(tx, cutoff);
      // Serialize against application edits, replies and new lookup code requests.
      const expired = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM inquiries
        WHERE created_at <= ${cutoff}
        ORDER BY created_at, id
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      `;
      const ids = expired.map(({ id }) => id);
      if (!ids.length) return { deleted: 0, deletedDeliveries: 0 };

      const deliveries = await tx.emailDelivery.deleteMany({
        where: {
          templateKey: { in: INQUIRY_MAIL_TEMPLATES },
          OR: ids.map((id) => ({ metadata: { path: ["inquiryId"], equals: id } }))
        }
      });
      await tx.activityLog.deleteMany({ where: { entity: "Inquiry", entityId: { in: ids } } });
      // The FK cascades messages and access grants and detaches production planning memos.
      const inquiries = await tx.inquiry.deleteMany({ where: { id: { in: ids } } });
      return { deleted: inquiries.count, deletedDeliveries: deliveries.count };
    });
  }
}
