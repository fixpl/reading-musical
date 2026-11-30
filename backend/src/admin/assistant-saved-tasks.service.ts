import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { AssistantSavedTask } from "@prisma/client";
import { inquiryRetentionCutoff } from "../inquiries/inquiry-retention";
import { PrismaService } from "../prisma/prisma.service";
import { AssistantWorkReadService } from "./assistant-work-read.service";
import type { AssistantContextDto } from "./dto";

function toSavedTask(row: AssistantSavedTask) {
  const search = new URLSearchParams();
  if (row.eventId) search.set("eventId", row.eventId);
  if (row.path === "/admin/inquiries" && row.productionId) search.set("productionId", row.productionId);
  return { id: row.id, label: row.label, href: row.path + (search.size ? "?" + search.toString() : "") };
}

@Injectable()
export class AssistantSavedTasksService {
  constructor(private readonly db: PrismaService, private readonly work: AssistantWorkReadService) {}

  async list(ownerId: string) {
    const rows = await this.db.assistantSavedTask.findMany({
      where: { ownerId, AND: [
        { OR: [{ productionId: null }, { production: { deletedAt: null } }] },
        { OR: [{ inquiryId: null }, { inquiry: { createdAt: { gt: inquiryRetentionCutoff() } } }] }
      ] },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }]
    });
    return { items: rows.map(toSavedTask) };
  }

  async save(ownerId: string, id: string, dto: AssistantContextDto & { label: string }) {
    const context = await this.work.context(dto);
    const productionId = context.production?.id ?? null;
    const inquiryId = context.inquiryId ?? null;
    const eventId = context.eventId ?? null;
    const path = context.path;
    if ((productionId && !path.startsWith("/app/p/") && path !== "/admin/inquiries") ||
        (inquiryId && path !== "/admin/inquiries/" + inquiryId) ||
        (eventId && (!productionId || path !== "/app/p/" + productionId + "/schedule"))) {
      throw new BadRequestException("할 일을 남길 화면을 다시 열어 주세요.");
    }
    if (inquiryId && !await this.db.inquiry.count({ where: { id: inquiryId, createdAt: { gt: inquiryRetentionCutoff() } } })) {
      throw new NotFoundException("공연 신청을 찾을 수 없어요.");
    }
    if (eventId && !await this.db.scheduleEvent.count({ where: { id: eventId, productionId: productionId! } })) {
      throw new NotFoundException("이 공연의 일정을 찾을 수 없어요.");
    }
    const label = dto.label.trim();
    const [, row] = await this.db.$transaction([
      this.db.assistantSavedTask.createMany({ data: [{ ownerId, id, label, path, productionId, eventId, inquiryId }], skipDuplicates: true }),
      this.db.assistantSavedTask.findUniqueOrThrow({ where: { ownerId_id: { ownerId, id } } })
    ]);
    if (row.label !== label || row.path !== path || row.productionId !== productionId || row.eventId !== eventId) {
      throw new ConflictException("이미 다른 내용으로 저장된 할 일이에요.");
    }
    return toSavedTask(row);
  }

  async complete(ownerId: string, id: string) {
    await this.db.assistantSavedTask.deleteMany({ where: { ownerId, id } });
    return { ok: true };
  }
}
