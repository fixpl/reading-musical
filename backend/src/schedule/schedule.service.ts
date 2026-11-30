import { createHash } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AttendanceStatus, EventType, Prisma, ProductionRole, StaffDiscipline } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { MailService } from "../mail/mail.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  CreateAvailabilityDto,
  CreateScheduleEventDto,
  DeleteScheduleEventDto,
  PutEventMusicCuesDto,
  PutEventScenesDto,
  UpdateAvailabilityDto,
  UpdateScheduleEventDto,
  UpsertAttendanceDto
} from "./dto";
import { isProductionAdmin } from "../common/access/is-production-admin";
import { lockScheduleEvent } from "./schedule-event-lock";

const VIEW_ROLES: ProductionRole[] = [
  ProductionRole.PRODUCER,
  ProductionRole.DIRECTOR,
  ProductionRole.MUSIC_DIRECTOR,
  ProductionRole.STAGE_MANAGER,
  ProductionRole.ACTOR,
  ProductionRole.STAFF,
  ProductionRole.GUEST
];

const FULL_EDIT_ROLES: ProductionRole[] = [ProductionRole.PRODUCER, ProductionRole.DIRECTOR, ProductionRole.STAGE_MANAGER];
const EDIT_ROLES: ProductionRole[] = [...FULL_EDIT_ROLES, ProductionRole.MUSIC_DIRECTOR];
const RECONFIRM_STATUSES: AttendanceStatus[] = [AttendanceStatus.ACCEPTED, AttendanceStatus.TENTATIVE];
const CONFIRMED_SCHEDULE_ACTION = "schedule.assistant_time_changed";
// 일정 "등록"은 배우·스태프도 가능 — 공연 멤버 전원과 공유되는 스케줄을 만들 수 있다.
const CREATE_ROLES: ProductionRole[] = [...EDIT_ROLES, ProductionRole.ACTOR, ProductionRole.STAFF];
const EVENT_TYPE_LABELS: Record<EventType, string> = {
  READING: "리딩",
  MUSIC_PRACTICE: "음악연습",
  REHEARSAL: "리허설",
  ENSEMBLE: "전체연습",
  PERFORMANCE: "공연"
};
const STAGE_NOTE_STAFF_DISCIPLINES: StaffDiscipline[] = [
  StaffDiscipline.STAGE_CREW,
  StaffDiscipline.PROPS,
  StaffDiscipline.SOUND,
  StaffDiscipline.LIGHTING,
  StaffDiscipline.VIDEO
];

type TimeRange = { startAt: Date; endAt: Date };
type ScheduleConfirmation = { eventVersion: string; auditId: string };
type ConflictItem = {
  membershipId: string;
  userId: string;
  userName: string;
  type: "AVAILABILITY" | "EVENT";
  reason: string;
  startAt: Date;
  endAt: Date;
  resourceId: string;
};
type ScheduleNotificationKind = "created" | "updated" | "canceled";
type ForcedAttendanceForAudit = {
  id: string;
  membershipId: string;
  forced: boolean;
  forcedReason?: string | null;
  membership: {
    user: { id: string; email: string; name: string };
  };
};
type ScheduleEventForNotification = Prisma.ScheduleEventGetPayload<{
  include: {
    production: { select: { id: true; title: true; organizationId: true } };
    attendances: {
      include: {
        membership: {
          include: {
            user: { select: { id: true; email: true; name: true; profileType: true; profileComplete: true } };
            roles: { select: { role: true } };
          };
        };
      };
    };
  };
}>;
type AttendanceForReminder = Prisma.AttendanceGetPayload<{
  include: {
    event: { include: { production: { select: { id: true; title: true } } } };
    membership: { include: { user: { select: { id: true; email: true; name: true } } } };
  };
}>;
type StageSceneNoteForSchedule = Prisma.StageSceneNoteGetPayload<{
  include: {
    stagePlan: { select: { id: true; name: true } };
    scene: { select: { id: true; title: true; order: true; act: { select: { id: true; title: true; order: true } } } };
  };
}>;

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name);

  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(MailService)
    private readonly mail: MailService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService
  ) {}

  async getWorkspace(productionId: string, user: RequestUser, from?: string, to?: string) {
    await this.assertMembership(productionId, user, VIEW_ROLES);
    const [events, scenes, musicCues, memberships, stageNotes] = await Promise.all([
      this.listEvents(productionId, user, from, to),
      this.getProductionScenes(productionId),
      this.getProductionCues(productionId),
      this.getProductionMemberships(productionId),
      this.getProductionStageNotes(productionId)
    ]);

    return {
      events: this.attachStageNotesToEvents(events, stageNotes),
      scenes,
      musicCues,
      stageNotes,
      memberships,
      totals: {
        events: events.length,
        scenes: scenes.length,
        musicCues: musicCues.length,
        stageNotes: stageNotes.length,
        members: memberships.length,
        pendingAttendance: events.reduce(
          (sum, event) => sum + event.attendances.filter((attendance) => attendance.status === AttendanceStatus.INVITED).length,
          0
        )
      }
    };
  }

  async listEvents(productionId: string, user: RequestUser, from?: string, to?: string) {
    await this.assertMembership(productionId, user, VIEW_ROLES);
    const where: Prisma.ScheduleEventWhereInput = { productionId };
    const fromDate = this.parseOptionalDate(from, "from");
    const toDate = this.parseOptionalDate(to, "to");
    if (fromDate && toDate && fromDate >= toDate) {
      throw new BadRequestException("조회 종료 시각은 시작 시각보다 뒤여야 해요");
    }
    if (fromDate || toDate) {
      // Calendar and conflict checks both use the half-open interval [from, to).
      where.AND = [
        fromDate ? { endAt: { gt: fromDate } } : {},
        toDate ? { startAt: { lt: toDate } } : {}
      ];
    }
    return this.prisma.scheduleEvent.findMany({
      where,
      orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
      include: this.eventInclude()
    });
  }

  async getEvent(productionId: string, eventId: string, user: RequestUser) {
    await this.assertMembership(productionId, user, VIEW_ROLES);
    return this.assertEvent(productionId, eventId);
  }

  async createEvent(productionId: string, dto: CreateScheduleEventDto, user: RequestUser) {
    const eventType = this.resolveEventType(dto.type, dto.eventType);
    await this.assertCreatePermission(productionId, user);
    const range = this.parseRange(dto.startAt, dto.endAt);
    const sceneIds = dto.sceneIds ?? [];
    const musicCueIds = dto.musicCueIds ?? [];
    // 참석자를 지정하지 않으면 공연 멤버 전원에게 공유하고 출석을 요청한다.
    let attendeeMembershipIds = dto.attendeeMembershipIds ?? [];
    if (attendeeMembershipIds.length === 0) {
      const members = await this.prisma.membership.findMany({ where: { productionId }, select: { id: true } });
      attendeeMembershipIds = members.map((member) => member.id);
    }
    await Promise.all([
      this.assertScenes(productionId, sceneIds),
      this.assertMusicCues(productionId, musicCueIds),
      this.assertMembershipIds(productionId, attendeeMembershipIds)
    ]);
    const conflicts = await this.findConflicts(productionId, attendeeMembershipIds, range);
    const canOverride = await this.canOverrideConflicts(productionId, user, eventType);
    if (dto.overrideReason?.trim() && !canOverride) {
      throw new ForbiddenException("충돌 강행 등록은 제작진만 할 수 있어요");
    }
    this.assertNoConflictsWithoutOverride(conflicts, dto.overrideReason, canOverride);

    const event = await this.prisma.scheduleEvent.create({
      data: {
        productionId,
        type: eventType,
        title: dto.title.trim(),
        startAt: range.startAt,
        endAt: range.endAt,
        location: dto.location?.trim() || dto.venue?.trim() || null,
        meetingUrl: dto.meetingUrl?.trim() || null,
        scenes: { create: sceneIds.map((sceneId) => ({ sceneId })) },
        musicCues: { create: musicCueIds.map((cueId) => ({ cueId })) },
        attendances: {
          create: attendeeMembershipIds.map((membershipId) => ({
            membershipId,
            status: AttendanceStatus.INVITED,
            forced: conflicts.some((conflict) => conflict.membershipId === membershipId),
            forcedReason: conflicts.some((conflict) => conflict.membershipId === membershipId) ? dto.overrideReason?.trim() || null : null
          }))
        }
      },
      include: this.eventInclude()
    });
    return this.withScheduleNotices(event, user, "created", dto.notifyMembers !== false, conflicts, dto.overrideReason);
  }

  async previewTimeChange(productionId: string, eventId: string, startAt: string, endAt: string, user: RequestUser) {
    const event = await this.assertEvent(productionId, eventId, this.prisma, true);
    await this.assertEditPermission(productionId, user, event.type);
    const before = { startAt: event.startAt, endAt: event.endAt };
    // Preserve the stored duration when the operator only moves the start.
    const newStart = this.parseOptionalDate(startAt, "startAt") ?? event.startAt;
    const movedEnd = startAt && !endAt
      ? new Date(+newStart + (+event.endAt - +event.startAt)).toISOString()
      : event.endAt.toISOString();
    const after = this.parseRange(newStart.toISOString(), endAt || movedEnd);
    const timeChanged = +before.startAt !== +after.startAt || +before.endAt !== +after.endAt;
    const attendanceIds = event.attendances.map((attendance) => attendance.membershipId);
    const conflicts = timeChanged ? await this.findConflicts(productionId, attendanceIds, after, eventId) : [];
    return {
      event: { id: event.id, title: event.title, productionId, productionTitle: event.production.title, ...before },
      before,
      after,
      timeChanged,
      eventVersion: this.timeChangeVersion(event),
      reconfirm: timeChanged ? event.attendances.filter(({ status }) => RECONFIRM_STATUSES.includes(status))
        .map(({ id, membership, status }) => ({ id, name: membership.user.name, status })) : [],
      conflicts: conflicts.map(({ userName, reason, startAt, endAt }) => ({ userName, reason, startAt, endAt }))
    };
  }

  private timeChangeVersion(event: Awaited<ReturnType<ScheduleService["assertEvent"]>>) {
    const attendance = event.attendances.map(({ id, status, membership }) => JSON.stringify([id, status, membership.user.name])).sort();
    return createHash("sha256").update(JSON.stringify([
      event.id, event.title, event.type, event.production.title, event.startAt, event.endAt, attendance
    ])).digest("hex");
  }

  private changedSchedulePreview() {
    return new ConflictException({ code: "SCHEDULE_PREVIEW_CHANGED", message: "미리보기 이후 일정이나 참석 응답이 바뀌었어요. 최신 내용으로 다시 확인해 주세요." });
  }

  async wasAssistantTimeChangeSaved(auditId: string, eventId: string, user: RequestUser) {
    return Boolean(await this.prisma.activityLog.findFirst({
      where: { id: auditId, entityId: eventId, actorId: user.id, action: CONFIRMED_SCHEDULE_ACTION },
      select: { id: true }
    }));
  }

  private async prepareEventUpdate(
    productionId: string, eventId: string, dto: UpdateScheduleEventDto, user: RequestUser,
    tx: Prisma.TransactionClient, confirmation?: ScheduleConfirmation
  ) {
    const event = await this.assertEvent(productionId, eventId, tx, Boolean(confirmation));
    const eventType = this.resolveEventType(dto.type, dto.eventType, event.type);
    // Check the existing event too: changing its type must not grant edit access.
    await this.assertEditPermission(productionId, user, event.type, tx);
    if (eventType !== event.type) await this.assertEditPermission(productionId, user, eventType, tx);
    if (confirmation && this.timeChangeVersion(event) !== confirmation.eventVersion) throw this.changedSchedulePreview();
    const editsTime = Boolean(dto.startAt || dto.endAt);
    const range =
      editsTime
        ? this.parseRange(dto.startAt ?? event.startAt.toISOString(), dto.endAt ?? event.endAt.toISOString())
        : { startAt: event.startAt, endAt: event.endAt };
    const sceneIds = dto.sceneIds;
    const musicCueIds = dto.musicCueIds;
    const attendeeMembershipIds = dto.attendeeMembershipIds;
    await Promise.all([
      sceneIds ? this.assertScenes(productionId, sceneIds, tx) : Promise.resolve(),
      musicCueIds ? this.assertMusicCues(productionId, musicCueIds, tx) : Promise.resolve(),
      attendeeMembershipIds ? this.assertMembershipIds(productionId, attendeeMembershipIds, tx) : Promise.resolve()
    ]);
    const targetAttendanceIds = attendeeMembershipIds ?? event.attendances.map((attendance) => attendance.membershipId);
    const timeChanged =
      range.startAt.getTime() !== event.startAt.getTime() || range.endAt.getTime() !== event.endAt.getTime();
    const currentAttendanceIds = new Set(event.attendances.map((attendance) => attendance.membershipId));
    const attendeesChanged = attendeeMembershipIds !== undefined &&
      (attendeeMembershipIds.length !== currentAttendanceIds.size || attendeeMembershipIds.some((id) => !currentAttendanceIds.has(id)));
    const checkConflicts = timeChanged || attendeesChanged;
    const conflicts = checkConflicts ? await this.findConflicts(productionId, targetAttendanceIds, range, eventId, tx) : [];
    if (checkConflicts) this.assertNoConflictsWithoutOverride(conflicts, dto.overrideReason, !confirmation);
    return { event, eventType, editsTime, range, timeChanged, checkConflicts, conflicts };
  }

  async updateEvent(productionId: string, eventId: string, dto: UpdateScheduleEventDto, user: RequestUser, confirmation?: ScheduleConfirmation) {
    const { sceneIds, musicCueIds, attendeeMembershipIds } = dto;
    const isolationLevel = confirmation ? Prisma.TransactionIsolationLevel.Serializable : Prisma.TransactionIsolationLevel.ReadCommitted;
    const { updated, conflicts, timeChanged, reconfirmUserIds } = await this.prisma.$transaction(async (tx) => {
      await lockScheduleEvent(tx, productionId, eventId);
      const { event, eventType, editsTime, range, timeChanged, checkConflicts, conflicts } =
        await this.prepareEventUpdate(productionId, eventId, dto, user, tx, confirmation);
      if (sceneIds) {
        await tx.eventScene.deleteMany({ where: { eventId } });
        if (sceneIds.length) {
          await tx.eventScene.createMany({ data: sceneIds.map((sceneId) => ({ eventId, sceneId })), skipDuplicates: true });
        }
      }
      if (musicCueIds) {
        await tx.eventMusicCue.deleteMany({ where: { eventId } });
        if (musicCueIds.length) {
          await tx.eventMusicCue.createMany({ data: musicCueIds.map((cueId) => ({ eventId, cueId })), skipDuplicates: true });
        }
      }
      if (attendeeMembershipIds) {
        await tx.attendance.deleteMany({ where: { eventId, membershipId: { notIn: attendeeMembershipIds } } });
        for (const membershipId of attendeeMembershipIds) {
          const hasConflict = conflicts.some((conflict) => conflict.membershipId === membershipId);
          await tx.attendance.upsert({
            where: { eventId_membershipId: { eventId, membershipId } },
            update: {
              ...(checkConflicts ? {
                forced: hasConflict,
                forcedReason: hasConflict ? dto.overrideReason?.trim() || null : null
              } : {})
            },
            create: {
              eventId,
              membershipId,
              status: AttendanceStatus.INVITED,
              forced: hasConflict,
              forcedReason: hasConflict ? dto.overrideReason?.trim() || null : null
            }
          });
        }
      } else {
        if (timeChanged) {
          // 시간이 바뀌어 충돌이 해소된 참석자의 강제 배정 표시를 정리한다.
          const conflictedIds = [...new Set(conflicts.map((conflict) => conflict.membershipId))];
          await tx.attendance.updateMany({
            where: { eventId, forced: true, membershipId: { notIn: conflictedIds } },
            data: { forced: false, forcedReason: null }
          });
        }
        if (dto.overrideReason && conflicts.length) {
          for (const membershipId of new Set(conflicts.map((conflict) => conflict.membershipId))) {
            await tx.attendance.updateMany({
              where: { eventId, membershipId },
              data: { forced: true, forcedReason: dto.overrideReason.trim() }
            });
          }
        }
      }
      if (timeChanged) {
        // 기존 참석 의사는 이전 시간에 대한 응답이므로 변경된 시간에 다시 확인한다.
        const reset = await tx.attendance.updateMany({
          where: { eventId, status: { in: RECONFIRM_STATUSES } },
          data: { status: AttendanceStatus.INVITED }
        });
        if (confirmation) {
          await tx.activityLog.create({ data: {
            id: confirmation.auditId, productionId, organizationId: event.production.organizationId, actorId: user.id,
            action: CONFIRMED_SCHEDULE_ACTION, entity: "ScheduleEvent", entityId: eventId,
            beforeJson: { startAt: event.startAt.toISOString(), endAt: event.endAt.toISOString() },
            afterJson: { startAt: range.startAt.toISOString(), endAt: range.endAt.toISOString(), attendanceReset: reset.count }
          } });
        }
      }

      const updated = await tx.scheduleEvent.update({
        where: { id: eventId },
        data: {
          type: dto.type || dto.eventType ? eventType : undefined,
          title: dto.title?.trim(),
          startAt: editsTime ? range.startAt : undefined,
          endAt: editsTime ? range.endAt : undefined,
          location: dto.location === undefined && dto.venue === undefined ? undefined : dto.location?.trim() || dto.venue?.trim() || null,
          meetingUrl: dto.meetingUrl === undefined ? undefined : dto.meetingUrl?.trim() || null
        },
        include: this.eventInclude()
      });
      const reconfirmUserIds = confirmation ? new Set(event.attendances
        .filter(({ status }) => RECONFIRM_STATUSES.includes(status))
        .map(({ membership }) => membership.user.id)) : undefined;
      return { updated, conflicts, timeChanged, reconfirmUserIds };
    }, { timeout: 20000, isolationLevel }).catch((error: unknown) => {
      if (confirmation && error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002")) {
        throw this.changedSchedulePreview();
      }
      throw error;
    });
    return this.withScheduleNotices(updated, user, "updated", dto.notifyMembers !== false, conflicts, dto.overrideReason, timeChanged, reconfirmUserIds);
  }

  private async withScheduleNotices<T extends ScheduleEventForNotification>(
    event: T,
    user: RequestUser,
    kind: "created" | "updated",
    notifyMembers: boolean,
    conflicts: ConflictItem[],
    overrideReason?: string | null,
    timeChanged = false,
    reconfirmUserIds?: ReadonlySet<string>
  ) {
    const reason = overrideReason?.trim();
    const notices = await Promise.allSettled([
      notifyMembers
        ? this.createScheduleEventNotifications(event, user, kind, kind === "updated" || event.type === EventType.READING, undefined, timeChanged,
            ...(reconfirmUserIds ? [reconfirmUserIds] as const : []))
        : undefined,
      conflicts.length && reason ? this.handleForcedAttendances({
        productionId: event.productionId,
        eventId: event.id,
        eventTitle: event.title,
        actor: user,
        attendances: event.attendances,
        conflicts,
        reason
      }) : undefined
    ]);
    if (notices.some((notice) => notice.status === "rejected")) {
      this.logger.warn(`일정 ${event.id}을 저장했지만 알림 준비를 완료하지 못했어요.`);
      return { ...event, notificationWarning: true };
    }
    return event;
  }

  async deleteEvent(productionId: string, eventId: string, force: boolean, dto: DeleteScheduleEventDto, user: RequestUser) {
    const cancelReason = dto?.reason?.trim();
    if (!cancelReason) {
      throw new BadRequestException("일정 취소 사유를 입력해 주세요");
    }
    const { event, impact } = await this.prisma.$transaction(async (tx) => {
      await lockScheduleEvent(tx, productionId, eventId);
      const event = await this.assertEvent(productionId, eventId, tx);
      await this.assertEditPermission(productionId, user, event.type, tx);
      const impact = {
        attendances: event.attendances.length,
        scenes: event.scenes.length,
        musicCues: event.musicCues.length,
        checklistItems: await tx.checklistItem.count({ where: { eventId } }),
        runSheets: await tx.runSheet.count({ where: { eventId } }),
        readingSessions: await tx.readingSession.count({ where: { eventId } }),
        guestLinks: await tx.guestReadingAccess.count({ where: { eventId } })
      };
      if (!force && Object.values(impact).some((count) => count > 0)) {
        throw new ConflictException({
          message: "참석자, 장면, 큐, 체크리스트 또는 진행표가 연결된 일정이에요. 영향 내용을 확인한 뒤 삭제해 주세요.",
          impact
        });
      }
      if (force && (impact.runSheets > 0 || impact.readingSessions > 0)) {
        throw new ConflictException({
          message: "진행표 또는 리딩 세션이 연결된 일정은 먼저 진행표/세션을 정리해야 삭제할 수 있어요.",
          impact
        });
      }

      await tx.activityLog.create({
        data: {
          productionId,
          organizationId: event.production.organizationId,
          actorId: user.id,
          action: "schedule.event_canceled",
          entity: "ScheduleEvent",
          entityId: event.id,
          reason: cancelReason,
          beforeJson: this.toJson({
            id: event.id,
            title: event.title,
            type: event.type,
            startAt: event.startAt.toISOString(),
            endAt: event.endAt.toISOString(),
            location: event.location,
            meetingUrl: event.meetingUrl,
            attendances: event.attendances.map((attendance) => ({
              id: attendance.id,
              membershipId: attendance.membershipId,
              userId: attendance.membership.user.id,
              userName: attendance.membership.user.name,
              status: attendance.status,
              forced: attendance.forced,
              forcedReason: attendance.forcedReason
            })),
            sceneIds: event.scenes.map((item) => item.sceneId),
            musicCueIds: event.musicCues.map((item) => item.cueId),
            impact
          }),
          afterJson: this.toJson({ deletedId: event.id, canceledAt: new Date().toISOString() })
        }
      });
      await tx.checklistItem.updateMany({ where: { eventId }, data: { eventId: null } });
      await tx.guestReadingAccess.deleteMany({ where: { eventId } });
      await tx.eventMusicCue.deleteMany({ where: { eventId } });
      await tx.eventScene.deleteMany({ where: { eventId } });
      await tx.attendance.deleteMany({ where: { eventId } });
      await tx.scheduleEvent.delete({ where: { id: eventId } });
      return { event, impact };
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    await this.createScheduleEventNotifications(event, user, "canceled", true, cancelReason);
    return { deletedId: eventId, impact };
  }

  async putEventScenes(productionId: string, eventId: string, dto: PutEventScenesDto, user: RequestUser) {
    const event = await this.assertEvent(productionId, eventId);
    await this.assertEditPermission(productionId, user, event.type);
    await this.assertScenes(productionId, dto.sceneIds);
    await this.prisma.$transaction([
      this.prisma.eventScene.deleteMany({ where: { eventId } }),
      this.prisma.eventScene.createMany({ data: dto.sceneIds.map((sceneId) => ({ eventId, sceneId })), skipDuplicates: true })
    ]);
    return this.assertEvent(productionId, eventId);
  }

  async putEventMusicCues(productionId: string, eventId: string, dto: PutEventMusicCuesDto, user: RequestUser) {
    const event = await this.assertEvent(productionId, eventId);
    await this.assertEditPermission(productionId, user, event.type);
    await this.assertMusicCues(productionId, dto.musicCueIds);
    await this.prisma.$transaction([
      this.prisma.eventMusicCue.deleteMany({ where: { eventId } }),
      this.prisma.eventMusicCue.createMany({ data: dto.musicCueIds.map((cueId) => ({ eventId, cueId })), skipDuplicates: true })
    ]);
    return this.assertEvent(productionId, eventId);
  }

  async upsertAttendance(productionId: string, eventId: string, dto: UpsertAttendanceDto, user: RequestUser) {
    const isSelfOnly = !dto.membershipId && !dto.membershipIds?.length && !dto.attendances?.length;
    if (isSelfOnly) return this.respondToAttendance(productionId, eventId, dto, user);

    const entries = this.normalizeAttendanceEntries(dto);
    const { event, results, conflicts } = await this.prisma.$transaction(async (tx) => {
      await lockScheduleEvent(tx, productionId, eventId);
      const event = await this.assertEvent(productionId, eventId, tx);
      await this.assertEditPermission(productionId, user, event.type, tx);
      const membershipIds = entries.map((entry) => entry.membershipId);
      await this.assertMembershipIds(productionId, membershipIds, tx);
      const conflicts = await this.findConflicts(productionId, membershipIds, { startAt: event.startAt, endAt: event.endAt }, eventId, tx);
      this.assertNoConflictsWithoutOverride(conflicts, dto.overrideReason);
      const saved = [];
      for (const entry of entries) {
        const hasConflict = conflicts.some((conflict) => conflict.membershipId === entry.membershipId);
        saved.push(
          await tx.attendance.upsert({
            where: { eventId_membershipId: { eventId, membershipId: entry.membershipId } },
            update: {
              status: entry.status ?? dto.status,
              forced: hasConflict,
              forcedReason: hasConflict ? dto.overrideReason?.trim() || null : null
            },
            create: {
              eventId,
              membershipId: entry.membershipId,
              status: entry.status ?? dto.status ?? AttendanceStatus.INVITED,
              forced: hasConflict,
              forcedReason: hasConflict ? dto.overrideReason?.trim() || null : null
            },
            include: this.attendanceInclude()
          })
        );
      }
      return { event, results: saved, conflicts };
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    await this.handleForcedAttendances({
      productionId,
      eventId: event.id,
      eventTitle: event.title,
      actor: user,
      attendances: results,
      conflicts,
      reason: dto.overrideReason?.trim() || ""
    });
    return { count: results.length, attendances: results, conflicts };
  }

  private async respondToAttendance(productionId: string, eventId: string, dto: UpsertAttendanceDto, user: RequestUser) {
    const { expectedStartAt, expectedEndAt } = dto;
    if (Boolean(expectedStartAt) !== Boolean(expectedEndAt)) throw new BadRequestException("확인한 일정의 시작과 종료 시각을 함께 보내 주세요");

    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockScheduleEvent(tx, productionId, eventId);
        const ownMembership = await this.getUserMembership(productionId, user.id, tx);
        if (!ownMembership) throw new ForbiddenException("이 일정의 출석 대상자가 아니에요");
        if (expectedStartAt && expectedEndAt) {
          const { startAt, endAt } = await tx.scheduleEvent.findUniqueOrThrow({ where: { id: eventId }, select: { startAt: true, endAt: true } });
          if (+startAt !== Date.parse(expectedStartAt) || +endAt !== Date.parse(expectedEndAt)) {
            throw new ConflictException({ code: "ATTENDANCE_TIME_CHANGED", message: "일정 시간이 바뀌었어요. 변경된 시간을 확인한 뒤 다시 응답해 주세요." });
          }
        }
        return tx.attendance.update({
          where: { eventId_membershipId: { eventId, membershipId: ownMembership.id } },
          data: { status: dto.status ?? AttendanceStatus.ACCEPTED },
          include: this.attendanceInclude()
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new ForbiddenException("이 일정의 출석 대상자가 아니에요");
      }
      throw error;
    }
  }

  async suggest(productionId: string, user: RequestUser, query: { sceneIds?: string; musicCueIds?: string; startAt?: string; endAt?: string }) {
    await this.assertMembership(productionId, user, CREATE_ROLES);
    const sceneIds = this.splitIds(query.sceneIds);
    const musicCueIds = this.splitIds(query.musicCueIds);
    await Promise.all([this.assertScenes(productionId, sceneIds), this.assertMusicCues(productionId, musicCueIds)]);

    const reasons = new Map<string, Set<string>>();
    const addReason = (membershipId: string, reason: string) => {
      if (!reasons.has(membershipId)) reasons.set(membershipId, new Set());
      reasons.get(membershipId)?.add(reason);
    };

    const [sceneRoles, musicDirectorMemberships, coreMemberships, stageMemberships, stageStaffMemberships, stageNoteCount] = await Promise.all([
      this.prisma.sceneRole.findMany({
        where: { sceneId: { in: sceneIds } },
        include: { role: { include: { assignments: true } }, scene: { select: { title: true } } }
      }),
      this.findMembershipsByRoles(productionId, [ProductionRole.MUSIC_DIRECTOR]),
      this.findMembershipsByRoles(productionId, [ProductionRole.PRODUCER, ProductionRole.DIRECTOR]),
      this.findMembershipsByRoles(productionId, [ProductionRole.STAGE_MANAGER]),
      this.findMembershipsByStaffDisciplines(productionId, STAGE_NOTE_STAFF_DISCIPLINES),
      sceneIds.length
        ? this.prisma.stageSceneNote.count({
            where: { sceneId: { in: sceneIds }, stagePlan: { productionId } }
          })
        : Promise.resolve(0)
    ]);

    for (const sceneRole of sceneRoles) {
      for (const assignment of sceneRole.role.assignments) {
        addReason(assignment.membershipId, `${sceneRole.scene.title} 등장 배역`);
      }
    }
    if (musicCueIds.length) {
      for (const membership of musicDirectorMemberships) addReason(membership.id, "음악 큐 담당");
    }
    if (sceneIds.length) {
      for (const membership of stageMemberships) addReason(membership.id, "장면 세팅 확인");
    }
    if (stageNoteCount > 0) {
      for (const membership of stageStaffMemberships) {
        const disciplines = membership.staffAssignments
          .filter((assignment) => STAGE_NOTE_STAFF_DISCIPLINES.includes(assignment.discipline))
          .map((assignment) => this.staffDisciplineLabel(assignment.discipline));
        addReason(membership.id, `무대 세팅 직무 담당${disciplines.length ? `(${[...new Set(disciplines)].join(", ")})` : ""}`);
      }
    }
    for (const membership of coreMemberships) addReason(membership.id, "진행/운영 확인");

    const memberships = await this.prisma.membership.findMany({
      where: { id: { in: [...reasons.keys()] }, productionId },
      include: this.membershipInclude()
    });
    const range = query.startAt && query.endAt ? this.parseRange(query.startAt, query.endAt) : null;
    const conflicts = range ? await this.findConflicts(productionId, memberships.map((membership) => membership.id), range) : [];
    const conflictMembershipIds = new Set(conflicts.map((conflict) => conflict.membershipId));

    return {
      suggestedAttendees: memberships.map((membership) => ({
        membership,
        reasons: [...(reasons.get(membership.id) ?? [])],
        conflicted: conflictMembershipIds.has(membership.id)
      })),
      defaultAttendeeIds: memberships.filter((membership) => !conflictMembershipIds.has(membership.id)).map((membership) => membership.id),
      excludedByConflict: memberships.filter((membership) => conflictMembershipIds.has(membership.id)).map((membership) => membership.id),
      conflicts
    };
  }

  async getMySchedule(user: RequestUser) {
    const [attendances, availabilities] = await Promise.all([
      this.prisma.attendance.findMany({
        where: { membership: { userId: user.id }, event: { production: { deletedAt: null } } },
        orderBy: { event: { startAt: "asc" } },
        include: {
          event: { include: this.eventInclude() },
          membership: { include: this.membershipInclude() }
        }
      }),
      this.listAvailabilities(user)
    ]);
    return {
      attendances,
      events: attendances.map((attendance) => attendance.event),
      availabilities,
      totals: {
        events: attendances.length,
        pending: attendances.filter((attendance) => attendance.status === AttendanceStatus.INVITED).length,
        availabilities: availabilities.length
      }
    };
  }

  async exportMyScheduleIcs(user: RequestUser) {
    const [attendances, personalSchedules] = await Promise.all([
      this.prisma.attendance.findMany({
        where: { membership: { userId: user.id }, event: { production: { deletedAt: null } } },
        orderBy: { event: { startAt: "asc" } },
        include: {
          event: { include: { production: { select: { id: true, title: true } } } },
          membership: { include: { user: { select: { id: true, name: true, email: true } } } }
        }
      }),
      this.prisma.availability.findMany({
        where: { userId: user.id, isAvailable: false },
        orderBy: { startAt: "asc" }
      })
    ]);
    const generatedAt = new Date();
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Reading Musical//Personal Schedule//KO",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:아트브릿지 내 일정",
      "X-WR-TIMEZONE:Asia/Seoul"
    ];

    for (const attendance of attendances) {
      const event = attendance.event;
      const productionTitle = event.production?.title ?? "아트브릿지";
      const description = [
        `공연: ${productionTitle}`,
        `일정 유형: ${EVENT_TYPE_LABELS[event.type]}`,
        `출석 상태: ${this.attendanceStatusLabel(attendance.status)}`,
        attendance.forced ? `강제 배정: ${attendance.forcedReason || "사유 없음"}` : null,
        event.meetingUrl ? `회의 링크: ${event.meetingUrl}` : null
      ].filter(Boolean);

      lines.push(
        "BEGIN:VEVENT",
        `UID:${attendance.id}@reading-musical`,
        `DTSTAMP:${this.formatIcsDate(generatedAt)}`,
        `DTSTART:${this.formatIcsDate(event.startAt)}`,
        `DTEND:${this.formatIcsDate(event.endAt)}`,
        `SUMMARY:${this.escapeIcsText(`${productionTitle} - ${event.title}`)}`,
        `DESCRIPTION:${this.escapeIcsText(description.join("\n"))}`,
        `STATUS:CONFIRMED`,
        `TRANSP:${attendance.status === AttendanceStatus.DECLINED ? "TRANSPARENT" : "OPAQUE"}`,
        `X-READING-MUSICAL-ATTENDANCE:${attendance.status}`
      );
      if (event.location) {
        lines.push(`LOCATION:${this.escapeIcsText(event.location)}`);
      }
      if (event.meetingUrl) {
        lines.push(`URL:${event.meetingUrl}`);
      }
      lines.push("END:VEVENT");
    }

    for (const personal of personalSchedules) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:personal-${personal.id}@reading-musical`,
        `DTSTAMP:${this.formatIcsDate(generatedAt)}`,
        `DTSTART:${this.formatIcsDate(personal.startAt)}`,
        `DTEND:${this.formatIcsDate(personal.endAt)}`,
        `SUMMARY:${this.escapeIcsText(personal.title || "개인 일정")}`,
        personal.reason ? `DESCRIPTION:${this.escapeIcsText(personal.reason)}` : "DESCRIPTION:아트브릿지 개인 일정",
        "STATUS:CONFIRMED",
        "TRANSP:OPAQUE",
        "CLASS:PRIVATE",
        "X-READING-MUSICAL-TYPE:PERSONAL",
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");
    return this.foldIcsLines(lines);
  }

  async sendAttendanceReminders(options: { now?: Date; lookaheadHours?: number } = {}) {
    const now = options.now ?? new Date();
    if (Number.isNaN(now.getTime())) {
      throw new BadRequestException("리마인드 기준 시각이 올바르지 않아요");
    }
    const lookaheadHours = this.clampedReminderHours(options.lookaheadHours ?? 24);
    const windowEnd = new Date(now.getTime() + lookaheadHours * 60 * 60 * 1000);
    const attendances = await this.prisma.attendance.findMany({
      where: {
        status: { in: [AttendanceStatus.INVITED, AttendanceStatus.TENTATIVE] },
        event: {
          production: { deletedAt: null },
          startAt: { gt: now, lte: windowEnd }
        }
      },
      orderBy: [{ event: { startAt: "asc" } }, { id: "asc" }],
      include: {
        event: { include: { production: { select: { id: true, title: true } } } },
        membership: { include: { user: { select: { id: true, email: true, name: true } } } }
      }
    });

    let notifications = 0;
    let emailDeliveries = 0;
    let skippedExisting = 0;

    for (const attendance of attendances) {
      if (await this.hasAttendanceReminder(attendance)) {
        skippedExisting += 1;
        continue;
      }

      const user = attendance.membership.user;
      const payload = this.attendanceReminderPayload(attendance);
      await this.notifications.createNotification({
        productionId: attendance.event.productionId,
        userId: user.id,
        type: "schedule.attendance_reminder",
        payload
      });
      notifications += 1;

      await this.mail.queueEmail({
        userId: user.id,
        productionId: attendance.event.productionId,
        toEmail: user.email,
        subject: `[아트브릿지] ${attendance.event.production.title} 출석 응답 요청`,
        templateKey: "schedule.attendance_reminder",
        bodyText: this.attendanceReminderEmailBody(attendance),
        metadata: payload
      });
      emailDeliveries += 1;
    }

    return {
      candidates: attendances.length,
      notifications,
      emailDeliveries,
      skippedExisting,
      windowStartAt: now.toISOString(),
      windowEndAt: windowEnd.toISOString(),
      lookaheadHours
    };
  }

  listAvailabilities(user: RequestUser) {
    return this.prisma.availability.findMany({
      where: { userId: user.id },
      orderBy: { startAt: "asc" }
    });
  }

  async createAvailability(user: RequestUser, dto: CreateAvailabilityDto) {
    const range = this.parseRange(dto.startAt, dto.endAt);
    return this.prisma.availability.create({
      data: {
        userId: user.id,
        title: dto.title?.trim() || null,
        startAt: range.startAt,
        endAt: range.endAt,
        isAvailable: dto.isAvailable ?? false,
        reason: dto.reason?.trim() || null
      }
    });
  }

  async updateAvailability(user: RequestUser, availabilityId: string, dto: UpdateAvailabilityDto) {
    const current = await this.assertAvailability(user.id, availabilityId);
    const range =
      dto.startAt || dto.endAt
        ? this.parseRange(dto.startAt ?? current.startAt.toISOString(), dto.endAt ?? current.endAt.toISOString())
        : { startAt: current.startAt, endAt: current.endAt };
    return this.prisma.availability.update({
      where: { id: availabilityId },
      data: {
        title: dto.title === undefined ? undefined : dto.title?.trim() || null,
        startAt: range.startAt,
        endAt: range.endAt,
        isAvailable: dto.isAvailable,
        reason: dto.reason === undefined ? undefined : dto.reason?.trim() || null
      }
    });
  }

  async deleteAvailability(user: RequestUser, availabilityId: string) {
    await this.assertAvailability(user.id, availabilityId);
    await this.prisma.availability.delete({ where: { id: availabilityId } });
    return { deletedId: availabilityId };
  }

  private attendanceStatusLabel(status: AttendanceStatus) {
    switch (status) {
      case AttendanceStatus.ACCEPTED:
        return "참석";
      case AttendanceStatus.DECLINED:
        return "불참";
      case AttendanceStatus.TENTATIVE:
        return "미정";
      case AttendanceStatus.INVITED:
      default:
        return "응답 대기";
    }
  }

  private async createScheduleEventNotifications(
    event: ScheduleEventForNotification,
    actor: RequestUser,
    kind: ScheduleNotificationKind,
    sendEmail: boolean,
    reason?: string,
    attendanceReset = false,
    reconfirmUserIds?: ReadonlySet<string>
  ) {
    const recipients = this.scheduleNotificationRecipients(event, actor.id);
    if (!recipients.length) {
      return { notifications: 0, emailDeliveries: 0 };
    }

    const type = `schedule.event_${kind}`;
    const shouldReconfirm = (userId: string) => attendanceReset && (reconfirmUserIds?.has(userId) ?? true);
    await this.notifications.createNotifications(
      recipients.map((recipient) => ({
        productionId: event.productionId,
        userId: recipient.userId,
        type,
        payload: this.scheduleNotificationPayload(event, actor, kind, reason, shouldReconfirm(recipient.userId))
      }))
    );

    if (!sendEmail) {
      return { notifications: recipients.length, emailDeliveries: 0 };
    }

    await Promise.all(
      recipients.map((recipient) =>
        this.mail.queueEmail({
          userId: recipient.userId,
          productionId: event.productionId,
          toEmail: recipient.email,
          subject: this.scheduleEmailSubject(event, kind),
          templateKey: this.scheduleEmailTemplateKey(event, kind),
          bodyText: this.scheduleEmailBody(event, actor, kind, recipient.name, reason, shouldReconfirm(recipient.userId)),
          metadata: {
            eventId: event.id,
            eventTitle: event.title,
            eventType: event.type,
            startAt: event.startAt.toISOString(),
            endAt: event.endAt.toISOString(),
            actorId: actor.id,
            actorName: actor.name,
            reason: reason || null,
            fromEmail: this.mail.fromEmail()
          }
        })
      )
    );

    return { notifications: recipients.length, emailDeliveries: recipients.length };
  }

  private async handleForcedAttendances(input: {
    productionId: string;
    eventId: string;
    eventTitle: string;
    actor: RequestUser;
    attendances: ForcedAttendanceForAudit[];
    conflicts: ConflictItem[];
    reason: string;
  }) {
    const forcedAttendances = input.attendances.filter((attendance) => attendance.forced);
    if (!forcedAttendances.length) {
      return { logs: 0, notifications: 0, emailDeliveries: 0 };
    }

    const production = await this.prisma.production.findUnique({
      where: { id: input.productionId },
      select: { id: true, title: true, organizationId: true }
    });
    if (!production) {
      return { logs: 0, notifications: 0, emailDeliveries: 0 };
    }

    const reason = input.reason.trim() || forcedAttendances.find((attendance) => attendance.forcedReason?.trim())?.forcedReason?.trim() || "강제 배정";
    const conflictMap = this.conflictsByMembership(input.conflicts);

    await this.prisma.activityLog.createMany({
      data: forcedAttendances.map((attendance) => ({
        productionId: input.productionId,
        organizationId: production.organizationId,
        actorId: input.actor.id,
        action: "schedule.attendance_forced",
        entity: "Attendance",
        entityId: attendance.id,
        reason,
        afterJson: this.toJson({
          eventId: input.eventId,
          eventTitle: input.eventTitle,
          attendanceId: attendance.id,
          membershipId: attendance.membershipId,
          userId: attendance.membership.user.id,
          userName: attendance.membership.user.name,
          conflicts: conflictMap.get(attendance.membershipId) ?? []
        })
      }))
    });

    const payloads = forcedAttendances.map((attendance) => ({
      productionId: input.productionId,
      userId: attendance.membership.user.id,
      type: "schedule.attendance_forced",
      payload: this.toJson({
        eventId: input.eventId,
        eventTitle: input.eventTitle,
        attendanceId: attendance.id,
        reason,
        actorId: input.actor.id,
        actorName: input.actor.name,
        title: `강제 배정: ${input.eventTitle}`,
        message: "개인 일정 또는 다른 공연 일정과 겹치지만 운영자가 사유를 남기고 배정했어요."
      })
    }));
    await this.notifications.createNotifications(payloads);

    await Promise.all(
      forcedAttendances.map((attendance) =>
        this.mail.queueEmail({
          userId: attendance.membership.user.id,
          productionId: input.productionId,
          toEmail: attendance.membership.user.email,
          subject: `[아트브릿지] ${production.title} 강제 배정 안내`,
          templateKey: "schedule.attendance_forced",
          bodyText: this.forcedAttendanceEmailBody({
            productionTitle: production.title,
            eventTitle: input.eventTitle,
            recipientName: attendance.membership.user.name,
            actorName: input.actor.name,
            reason,
            conflicts: conflictMap.get(attendance.membershipId) ?? []
          }),
          metadata: this.toJson({
            eventId: input.eventId,
            attendanceId: attendance.id,
            actorId: input.actor.id,
            actorName: input.actor.name
          })
        })
      )
    );

    return {
      logs: forcedAttendances.length,
      notifications: forcedAttendances.length,
      emailDeliveries: forcedAttendances.length
    };
  }

  private conflictsByMembership(conflicts: ConflictItem[]) {
    const map = new Map<string, Array<Omit<ConflictItem, "startAt" | "endAt"> & { startAt: string; endAt: string }>>();
    for (const conflict of conflicts) {
      const serialized = {
        membershipId: conflict.membershipId,
        userId: conflict.userId,
        userName: conflict.userName,
        type: conflict.type,
        reason: conflict.reason,
        startAt: conflict.startAt.toISOString(),
        endAt: conflict.endAt.toISOString(),
        resourceId: conflict.resourceId
      };
      const list = map.get(conflict.membershipId) ?? [];
      list.push(serialized);
      map.set(conflict.membershipId, list);
    }
    return map;
  }

  private forcedAttendanceEmailBody(input: {
    productionTitle: string;
    eventTitle: string;
    recipientName: string;
    actorName: string;
    reason: string;
    conflicts: Array<{ type: "AVAILABILITY" | "EVENT"; reason: string; startAt: string; endAt: string }>;
  }) {
    const conflictLines = input.conflicts.length
      ? input.conflicts.map((conflict) => {
          const label = conflict.type === "AVAILABILITY" ? "개인 일정" : "다른 공연 일정";
          return `- ${label}: ${conflict.reason} (${this.formatKoreanDateTime(new Date(conflict.startAt))} - ${this.formatKoreanDateTime(new Date(conflict.endAt))})`;
        })
      : ["- 충돌 상세 없음"];

    return [
      `${input.recipientName}님,`,
      "",
      `${input.productionTitle} 공연의 일정에 강제 배정됐어요.`,
      "",
      `일정: ${input.eventTitle}`,
      `처리자: ${input.actorName}`,
      `사유: ${input.reason}`,
      "",
      "충돌 정보:",
      ...conflictLines,
      "",
      "내 스케줄에서 참석 여부와 변경 내용을 확인해 주세요."
    ].join("\n");
  }

  private async hasAttendanceReminder(attendance: AttendanceForReminder) {
    const [notification, emailDelivery] = await Promise.all([
      this.prisma.notification.findFirst({
        where: {
          userId: attendance.membership.user.id,
          productionId: attendance.event.productionId,
          type: "schedule.attendance_reminder",
          payload: { path: ["reminderKey"], equals: this.attendanceReminderKey(attendance) }
        },
        select: { id: true }
      }),
      this.prisma.emailDelivery.findFirst({
        where: {
          userId: attendance.membership.user.id,
          productionId: attendance.event.productionId,
          templateKey: "schedule.attendance_reminder",
          metadata: { path: ["reminderKey"], equals: this.attendanceReminderKey(attendance) }
        },
        select: { id: true }
      })
    ]);
    return Boolean(notification || emailDelivery);
  }

  private attendanceReminderPayload(attendance: AttendanceForReminder) {
    const event = attendance.event;
    return this.toJson({
      attendanceId: attendance.id,
      eventId: event.id,
      eventTitle: event.title,
      eventType: event.type,
      attendanceStatus: attendance.status,
      productionTitle: event.production.title,
      startAt: event.startAt.toISOString(),
      endAt: event.endAt.toISOString(),
      location: event.location,
      meetingUrl: event.meetingUrl,
      reminderKey: this.attendanceReminderKey(attendance),
      title: `출석 응답 요청: ${event.title}`,
      message: `${this.formatKoreanDateTime(event.startAt)} 일정의 참석 여부를 응답해 주세요.`
    });
  }

  private attendanceReminderEmailBody(attendance: AttendanceForReminder) {
    const event = attendance.event;
    const recipientName = attendance.membership.user.name;
    return [
      `${recipientName}님,`,
      "",
      `${event.production.title} 공연의 일정 참석 응답이 필요해요.`,
      "",
      `일정: ${event.title}`,
      `유형: ${EVENT_TYPE_LABELS[event.type]}`,
      `현재 응답: ${this.attendanceStatusLabel(attendance.status)}`,
      `시간: ${this.formatKoreanDateTime(event.startAt)} - ${this.formatKoreanDateTime(event.endAt)}`,
      event.location ? `장소: ${event.location}` : null,
      event.meetingUrl ? `회의 링크: ${event.meetingUrl}` : null,
      "",
      "일정 시작 전까지 내 스케줄에서 참석, 불참, 미정 중 하나로 응답해 주세요."
    ]
      .filter(Boolean)
      .join("\n");
  }

  private attendanceReminderKey(attendance: AttendanceForReminder) {
    return `attendance:${attendance.id}:${attendance.event.startAt.toISOString()}`;
  }

  private scheduleNotificationRecipients(event: ScheduleEventForNotification, actorId: string) {
    const byUserId = new Map<string, { userId: string; email: string; name: string }>();
    for (const attendance of event.attendances) {
      const user = attendance.membership.user;
      if (user.id === actorId) {
        continue;
      }
      byUserId.set(user.id, { userId: user.id, email: user.email, name: user.name });
    }
    return [...byUserId.values()];
  }

  private scheduleNotificationPayload(event: ScheduleEventForNotification, actor: RequestUser, kind: ScheduleNotificationKind, reason?: string, attendanceReset = false) {
    return {
      eventId: event.id,
      eventTitle: event.title,
      eventType: event.type,
      startAt: event.startAt.toISOString(),
      endAt: event.endAt.toISOString(),
      location: event.location,
      meetingUrl: event.meetingUrl,
      actorId: actor.id,
      actorName: actor.name,
      reason: reason || null,
      title: this.scheduleNotificationTitle(kind, event.title),
      message: this.scheduleNotificationMessage(kind, event, reason, attendanceReset)
    } satisfies Prisma.InputJsonObject;
  }

  private scheduleNotificationTitle(kind: ScheduleNotificationKind, eventTitle: string) {
    if (kind === "created") return `새 일정: ${eventTitle}`;
    if (kind === "updated") return `일정 변경: ${eventTitle}`;
    return `일정 취소: ${eventTitle}`;
  }

  private scheduleNotificationMessage(kind: ScheduleNotificationKind, event: ScheduleEventForNotification, reason?: string, attendanceReset = false) {
    const prefix = kind === "created" ? "새 일정이 등록됐어요." : kind === "updated" ? "일정이 변경됐어요." : "일정이 취소됐어요.";
    const reasonText = kind === "canceled" && reason ? ` 사유: ${reason}` : "";
    const responseText = attendanceReset ? " 시간이 바뀌었으니 다시 응답해 주세요." : "";
    return `${prefix} ${this.formatKoreanDateTime(event.startAt)} - ${this.formatKoreanDateTime(event.endAt)}${reasonText}${responseText}`;
  }

  private scheduleEmailTemplateKey(event: ScheduleEventForNotification, kind: ScheduleNotificationKind) {
    if (kind === "created" && event.type === EventType.READING) {
      return "schedule.reading_call";
    }
    return `schedule.event_${kind}`;
  }

  private scheduleEmailSubject(event: ScheduleEventForNotification, kind: ScheduleNotificationKind) {
    if (kind === "created" && event.type === EventType.READING) {
      return `[아트브릿지] ${event.production.title} 리딩 소집 안내`;
    }
    if (kind === "created") {
      return `[아트브릿지] ${event.production.title} 새 일정 안내`;
    }
    return `[아트브릿지] ${event.production.title} 일정 ${kind === "canceled" ? "취소" : "변경"} 안내`;
  }

  private scheduleEmailBody(
    event: ScheduleEventForNotification,
    actor: RequestUser,
    kind: ScheduleNotificationKind,
    recipientName: string,
    reason?: string,
    attendanceReset = false
  ) {
    const action = kind === "created" ? "등록" : kind === "canceled" ? "취소" : "변경";
    const leadingMessage =
      kind === "created" && event.type === EventType.READING
        ? `${event.production.title} 공연의 리딩 일정이 등록됐어요. 참석 가능 여부를 확인해 주세요.`
        : `${event.production.title} 공연의 일정이 ${action}됐어요.`;
    const closingMessage =
      kind === "created" && event.type === EventType.READING
        ? "내 스케줄에서 참석 여부를 응답하고, 연결된 대본 장면과 음악 큐를 확인해 주세요."
        : "자세한 내용은 아트브릿지 내 스케줄에서 확인해 주세요.";
    return [
      `${recipientName}님,`,
      "",
      leadingMessage,
      "",
      `일정: ${event.title}`,
      `유형: ${EVENT_TYPE_LABELS[event.type]}`,
      `시간: ${this.formatKoreanDateTime(event.startAt)} - ${this.formatKoreanDateTime(event.endAt)}`,
      event.location ? `장소: ${event.location}` : null,
      event.meetingUrl ? `회의 링크: ${event.meetingUrl}` : null,
      `처리자: ${actor.name}`,
      kind === "canceled" && reason ? `취소 사유: ${reason}` : null,
      attendanceReset ? "일정 시간이 바뀌었으니 다시 응답해 주세요." : null,
      "",
      closingMessage
    ]
      .filter(Boolean)
      .join("\n");
  }

  private formatKoreanDateTime(date: Date) {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(date);
  }

  private clampedReminderHours(value: number) {
    if (!Number.isFinite(value)) {
      return 24;
    }
    return Math.min(168, Math.max(1, Math.floor(value)));
  }

  private formatIcsDate(date: Date) {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  }

  private escapeIcsText(value: string) {
    return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  private foldIcsLines(lines: string[]) {
    return `${lines.flatMap((line) => this.foldIcsLine(line)).join("\r\n")}\r\n`;
  }

  private foldIcsLine(line: string) {
    const chunks: string[] = [];
    let chunk = "";
    let byteLength = 0;
    // 한글·이모지를 자르지 않으며 줄 시작 공백도 75옥텟 제한에 포함한다.
    for (const character of line) {
      const characterBytes = Buffer.byteLength(character, "utf8");
      if (byteLength + characterBytes > 75) {
        chunks.push(chunk);
        chunk = " ";
        byteLength = 1;
      }
      chunk += character;
      byteLength += characterBytes;
    }
    chunks.push(chunk);
    return chunks;
  }

  private parseRange(startAtValue: string, endAtValue: string): TimeRange {
    const startAt = new Date(startAtValue);
    const endAt = new Date(endAtValue);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException("일정 날짜 형식이 올바르지 않아요");
    }
    if (endAt <= startAt) {
      throw new BadRequestException("종료 시각은 시작 시각보다 뒤여야 해요");
    }
    return { startAt, endAt };
  }

  private resolveEventType(type?: EventType, eventType?: EventType, fallback: EventType = EventType.READING) {
    return type ?? eventType ?? fallback;
  }

  private parseOptionalDate(value: string | undefined, label: string) {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} 날짜 형식이 올바르지 않아요`);
    }
    return parsed;
  }

  private assertNoConflictsWithoutOverride(conflicts: ConflictItem[], overrideReason?: string | null, canOverride = true) {
    if (conflicts.length && (!canOverride || !overrideReason?.trim())) {
      throw new ConflictException({
        message: canOverride
          ? "참석자 중 개인 일정 또는 다른 공연 일정과 겹치는 사람이 있어요. 강제 배정하려면 사유를 입력해 주세요."
          : "참석자 중 개인 일정 또는 다른 공연 일정과 겹치는 사람이 있어요. 다른 시간으로 등록해 주세요.",
        conflicts,
        canOverride
      });
    }
  }

  // 강행(충돌 무시 배정)은 제작진·운영자만 — 배우·스텝은 충돌 시 시간을 바꿔야 한다.
  private async canOverrideConflicts(productionId: string, user: RequestUser, eventType: EventType) {
    try {
      await this.assertEditPermission(productionId, user, eventType);
      return true;
    } catch {
      return false;
    }
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private normalizeAttendanceEntries(dto: UpsertAttendanceDto) {
    if (dto.attendances?.length) {
      return dto.attendances;
    }
    if (dto.membershipIds?.length) {
      return dto.membershipIds.map((membershipId) => ({ membershipId, status: dto.status }));
    }
    if (dto.membershipId) {
      return [{ membershipId: dto.membershipId, status: dto.status }];
    }
    throw new BadRequestException("출석 대상 멤버가 필요해요");
  }

  private splitIds(value?: string) {
    const ids = (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (ids.length > 200) {
      throw new BadRequestException("한 번에 조회할 수 있는 항목은 최대 200개예요");
    }
    return ids;
  }

  private async findConflicts(productionId: string, membershipIds: string[], range: TimeRange, ignoreEventId?: string, db: Prisma.TransactionClient = this.prisma): Promise<ConflictItem[]> {
    const uniqueMembershipIds = [...new Set(membershipIds)];
    if (!uniqueMembershipIds.length) return [];
    const memberships = await db.membership.findMany({
      where: { id: { in: uniqueMembershipIds }, productionId },
      include: { user: { select: { id: true, name: true } } }
    });
    const userIds = memberships.map((membership) => membership.userId);
    const [blockedAvailabilities, overlappingAttendances] = await Promise.all([
      db.availability.findMany({
        where: {
          userId: { in: userIds },
          isAvailable: false,
          startAt: { lt: range.endAt },
          endAt: { gt: range.startAt }
        }
      }),
      db.attendance.findMany({
        where: {
          // Membership IDs differ by production. Match the person across productions.
          membership: { userId: { in: userIds } },
          status: { not: AttendanceStatus.DECLINED },
          eventId: ignoreEventId ? { not: ignoreEventId } : undefined,
          event: {
            production: { deletedAt: null },
            startAt: { lt: range.endAt },
            endAt: { gt: range.startAt }
          }
        },
        include: {
          membership: { select: { userId: true } },
          event: { select: { id: true, productionId: true, title: true, startAt: true, endAt: true } }
        }
      })
    ]);
    const byUser = new Map(memberships.map((membership) => [membership.userId, membership]));
    const availabilityConflicts = blockedAvailabilities.flatMap((availability) => {
      const membership = byUser.get(availability.userId);
      if (!membership) return [];
      return [
        {
          membershipId: membership.id,
          userId: membership.userId,
          userName: membership.user.name,
          type: "AVAILABILITY" as const,
          // 개인 일정 제목·메모는 본인 정보이므로 배정자에게 노출하지 않는다.
          reason: "개인 일정과 겹침",
          startAt: availability.startAt,
          endAt: availability.endAt,
          resourceId: availability.id
        }
      ];
    });
    const eventConflicts = overlappingAttendances.flatMap((attendance) => {
      const membership = byUser.get(attendance.membership.userId);
      if (!membership) return [];
      const sameProduction = attendance.event.productionId === productionId;
      return [
        {
          membershipId: membership.id,
          userId: membership.userId,
          userName: membership.user.name,
          type: "EVENT" as const,
          // Expose the busy interval, not another production's private title or ID.
          reason: sameProduction ? attendance.event.title : "다른 공연 일정과 겹침",
          startAt: attendance.event.startAt,
          endAt: attendance.event.endAt,
          resourceId: sameProduction ? attendance.event.id : ""
        }
      ];
    });
    return [...availabilityConflicts, ...eventConflicts];
  }

  private async assertMembership(productionId: string, user: RequestUser, roles: ProductionRole[], db: Prisma.TransactionClient = this.prisma) {
    if (await isProductionAdmin(db, user, productionId)) return null;
    const membership = await db.membership.findFirst({
      where: { productionId, userId: user.id, roles: { some: { role: { in: roles } } } },
      include: { roles: true }
    });
    if (!membership) {
      throw new ForbiddenException("이 작업을 할 권한이 없어요");
    }
    return membership;
  }

  // 등록은 공연 멤버(게스트 제외) 누구나 — 수정·삭제는 아래 assertEditPermission 규칙 유지.
  private async assertCreatePermission(productionId: string, user: RequestUser) {
    if (await isProductionAdmin(this.prisma, user, productionId)) return;
    await this.assertMembership(productionId, user, CREATE_ROLES);
  }

  private async assertEditPermission(productionId: string, user: RequestUser, eventType: EventType, db: Prisma.TransactionClient = this.prisma) {
    if (await isProductionAdmin(db, user, productionId)) return;
    const membership = await this.assertMembership(productionId, user, EDIT_ROLES, db);
    const roles = membership?.roles.map((role) => role.role) ?? [];
    if (roles.some((role) => FULL_EDIT_ROLES.includes(role))) return;
    if (roles.includes(ProductionRole.MUSIC_DIRECTOR) && eventType === EventType.MUSIC_PRACTICE) return;
    throw new ForbiddenException("음악감독은 음악연습 일정만 편집할 수 있어요");
  }

  private async getUserMembership(productionId: string, userId: string, db: Prisma.TransactionClient) {
    return db.membership.findUnique({ where: { userId_productionId: { userId, productionId } } });
  }

  private async assertEvent(productionId: string, eventId: string, db: Prisma.TransactionClient = this.prisma, activeOnly = false) {
    const event = await db.scheduleEvent.findFirst({
      where: { id: eventId, productionId, ...(activeOnly ? { production: { archived: false, deletedAt: null } } : {}) },
      include: this.eventInclude()
    });
    if (!event) {
      throw new NotFoundException("일정을 찾을 수 없어요");
    }
    return event;
  }

  private async assertScenes(productionId: string, sceneIds: string[], db: Prisma.TransactionClient = this.prisma) {
    const uniqueIds = [...new Set(sceneIds)];
    if (!uniqueIds.length) return;
    const count = await db.scene.count({ where: { id: { in: uniqueIds }, act: { script: { productionId, deletedAt: null } } } });
    if (count !== uniqueIds.length) {
      throw new BadRequestException("이 공연에 속하지 않는 장면이 포함되어 있어요");
    }
  }

  private async assertMusicCues(productionId: string, cueIds: string[], db: Prisma.TransactionClient = this.prisma) {
    const uniqueIds = [...new Set(cueIds)];
    if (!uniqueIds.length) return;
    const count = await db.musicCue.count({ where: { id: { in: uniqueIds }, productionId } });
    if (count !== uniqueIds.length) {
      throw new BadRequestException("이 공연에 속하지 않는 음악 큐가 포함되어 있어요");
    }
  }

  private async assertMembershipIds(productionId: string, membershipIds: string[], db: Prisma.TransactionClient = this.prisma) {
    const uniqueIds = [...new Set(membershipIds)];
    if (!uniqueIds.length) return;
    const count = await db.membership.count({ where: { id: { in: uniqueIds }, productionId } });
    if (count !== uniqueIds.length) {
      throw new BadRequestException("이 공연에 속하지 않는 참석자가 포함되어 있어요");
    }
  }

  private async assertAvailability(userId: string, availabilityId: string) {
    const availability = await this.prisma.availability.findFirst({ where: { id: availabilityId, userId } });
    if (!availability) {
      throw new NotFoundException("가용성 정보를 찾을 수 없어요");
    }
    return availability;
  }

  private findMembershipsByRoles(productionId: string, roles: ProductionRole[]) {
    return this.prisma.membership.findMany({
      where: { productionId, roles: { some: { role: { in: roles } } } },
      include: this.membershipInclude()
    });
  }

  private findMembershipsByStaffDisciplines(productionId: string, disciplines: StaffDiscipline[]) {
    return this.prisma.membership.findMany({
      where: { productionId, staffAssignments: { some: { discipline: { in: disciplines } } } },
      include: this.membershipInclude()
    });
  }

  private staffDisciplineLabel(discipline: StaffDiscipline) {
    const labels: Record<StaffDiscipline, string> = {
      SOUND: "음향",
      LIGHTING: "조명",
      STAGE_CREW: "무대",
      PROPS: "소품",
      COSTUME: "의상",
      MAKEUP: "분장",
      VIDEO: "영상",
      FRONT_OF_HOUSE: "객석운영",
      PRODUCTION_ASSISTANT: "제작보조",
      ACCOMPANIST: "반주",
      OTHER: "기타"
    };
    return labels[discipline] ?? discipline;
  }

  private getProductionScenes(productionId: string) {
    return this.prisma.scene.findMany({
      where: { act: { script: { productionId, deletedAt: null } } },
      orderBy: [{ act: { order: "asc" } }, { order: "asc" }],
      include: { act: { select: { id: true, title: true, order: true, script: { select: { id: true, title: true } } } } }
    });
  }

  private getProductionCues(productionId: string) {
    return this.prisma.musicCue.findMany({
      where: { productionId },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      include: {
        track: { select: { id: true, title: true } },
        scene: { select: { id: true, title: true, act: { select: { title: true } } } }
      }
    });
  }

  private async getProductionStageNotes(productionId: string): Promise<StageSceneNoteForSchedule[]> {
    const stageNotes = await this.prisma.stageSceneNote.findMany({
      where: { stagePlan: { productionId } },
      orderBy: [{ scene: { act: { order: "asc" } } }, { scene: { order: "asc" } }, { createdAt: "asc" }],
      include: {
        stagePlan: { select: { id: true, name: true } },
        scene: { select: { id: true, title: true, order: true, act: { select: { id: true, title: true, order: true } } } }
      }
    });
    return stageNotes;
  }

  private attachStageNotesToEvents<
    T extends {
      scenes: Array<{ sceneId: string }>;
    }
  >(events: T[], stageNotes: StageSceneNoteForSchedule[]) {
    const notesByScene = new Map<string, StageSceneNoteForSchedule[]>();
    for (const note of stageNotes) {
      if (!notesByScene.has(note.sceneId)) {
        notesByScene.set(note.sceneId, []);
      }
      notesByScene.get(note.sceneId)?.push(note);
    }

    return events.map((event) => {
      const seen = new Set<string>();
      const linkedStageNotes = event.scenes.flatMap((eventScene) => notesByScene.get(eventScene.sceneId) ?? []).filter((note) => {
        if (seen.has(note.id)) {
          return false;
        }
        seen.add(note.id);
        return true;
      });
      return { ...event, stageNotes: linkedStageNotes };
    });
  }

  private getProductionMemberships(productionId: string) {
    return this.prisma.membership.findMany({
      where: { productionId },
      orderBy: { createdAt: "asc" },
      include: this.membershipInclude()
    });
  }

  private eventInclude() {
    return {
      production: { select: { id: true, title: true, organizationId: true } },
      scenes: {
        include: {
          scene: { include: { act: { select: { id: true, title: true, order: true, script: { select: { id: true, title: true } } } } } }
        },
        orderBy: { scene: { order: "asc" } }
      },
      musicCues: {
        include: {
          cue: {
            include: {
              track: { select: { id: true, title: true } },
              scene: { select: { id: true, title: true, act: { select: { title: true } } } }
            }
          }
        }
      },
      attendances: {
        include: this.attendanceInclude(),
        orderBy: { membership: { createdAt: "asc" } }
      },
      runSheets: { select: { id: true, title: true, status: true } },
      checklistItems: { select: { id: true, label: true, status: true } }
    } satisfies Prisma.ScheduleEventInclude;
  }

  private attendanceInclude() {
    return {
      membership: { include: this.membershipInclude() }
    } satisfies Prisma.AttendanceInclude;
  }

  private membershipInclude() {
    return {
      production: { select: { id: true, title: true } },
      user: { select: { id: true, email: true, name: true, profileType: true, profileComplete: true } },
      roles: { select: { role: true } },
      staffAssignments: true,
      castAssignments: { include: { role: { select: { id: true, name: true } } } }
    } satisfies Prisma.MembershipInclude;
  }
}
