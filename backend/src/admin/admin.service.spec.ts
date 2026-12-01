import { BadRequestException, ForbiddenException } from "@nestjs/common";
import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import type { RequestUser } from "../common/types/request-user";
import { AdminService } from "./admin.service";
import { AdminListQueryDto } from "./dto";

function service(target: { organizationId: string; platformRole: string } | null) {
  const prisma = {
    user: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === "actor" ? { organizationId: "org" } : target)
      )
    }
  };
  return new AdminService(prisma as never, {} as never, {} as never, {} as never);
}
const orgAdmin = { id: "actor", platformRole: "ORG_ADMIN" } as RequestUser;
const assertAccess = (s: AdminService, actor: RequestUser) =>
  (s as unknown as { assertOrgMemberAccess(id: string, a: RequestUser): Promise<void> }).assertOrgMemberAccess("target", actor);

describe("AdminService.assertOrgMemberAccess", () => {
  it("blocks ORG_ADMIN from acting on ORG_ADMIN or SUPER_ADMIN of the same organization", async () => {
    await expect(assertAccess(service({ organizationId: "org", platformRole: "ORG_ADMIN" }), orgAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(assertAccess(service({ organizationId: "org", platformRole: "SUPER_ADMIN" }), orgAdmin)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("allows ORG_ADMIN to act on a MEMBER of the same organization and SUPER_ADMIN on anyone", async () => {
    await expect(assertAccess(service({ organizationId: "org", platformRole: "MEMBER" }), orgAdmin)).resolves.toBeUndefined();
    await expect(assertAccess(service({ organizationId: "other", platformRole: "ORG_ADMIN" }), { id: "root", platformRole: "SUPER_ADMIN" } as RequestUser)).resolves.toBeUndefined();
  });
});

describe("관리자 계정 상태 변경 감사 기록", () => {
  it("감사 기록을 저장하지 못하면 상태 변경 트랜잭션도 실패한다", async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: "member", status: "ACTIVE" }),
        update: jest.fn().mockResolvedValue({ id: "member", status: "BLOCKED" })
      },
      activityLog: { create: jest.fn().mockRejectedValue(new Error("감사 기록 실패")) }
    };
    const prisma = { $transaction: jest.fn((work) => work(tx)) };
    const admin = new AdminService(prisma as never, {} as never, {} as never, {} as never);
    await expect(admin.changeUserStatus("member", { status: "BLOCKED", reason: "테스트" },
      { id: "root", platformRole: "SUPER_ADMIN" } as RequestUser)).rejects.toThrow("감사 기록 실패");
    expect(tx.user.update).toHaveBeenCalledTimes(1);
    expect(tx.activityLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      actorId: "root", beforeJson: { id: "member", status: "ACTIVE" }, afterJson: { id: "member", status: "BLOCKED" }
    }) });
  });
});

const root = { id: "root", name: "운영자", platformRole: "SUPER_ADMIN" } as RequestUser;
const make = (prisma: Record<string, unknown>) => new AdminService(prisma as never, {} as never, {} as never, {} as never);

describe("운영자 회원 정보 수정", () => {
  const profile = (profileDetails: unknown) => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: "m", organizationId: null, profileDetails }),
        update: jest.fn().mockResolvedValue({ id: "m", organizationId: null })
      },
      activityLog: { create: jest.fn().mockResolvedValue({}) }
    };
    return { prisma, admin: make(prisma) };
  };

  it("회원의 settings는 보존하고 body의 settings는 무시하며 편집 키는 지울 수 있다", async () => {
    const { prisma, admin } = profile({ settings: { theme: "dark" }, bio: "소개", career: "경력" });
    await admin.updateUserProfile("m", { profileDetails: { bio: "새 소개", settings: { theme: "light" } } } as never, root);
    expect(prisma.user.update.mock.calls[0][0].data.profileDetails).toEqual({ bio: "새 소개", settings: { theme: "dark" } });
  });

  it("기존 settings가 없으면 body의 settings를 넣지 않는다", async () => {
    const { prisma, admin } = profile({ bio: "소개" });
    await admin.updateUserProfile("m", { profileDetails: { bio: "x", settings: { theme: "light" } } } as never, root);
    expect(prisma.user.update.mock.calls[0][0].data.profileDetails).toEqual({ bio: "x" });
  });
});

describe("단체 관리자의 회원 상태 변경 제한", () => {
  const status = (beforeStatus: string) => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      user: {
        findUnique: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(where.id === "actor" ? { organizationId: "org" } : { id: "m", organizationId: "org", platformRole: "MEMBER", status: beforeStatus })),
        update: jest.fn().mockResolvedValue({ id: "m", organizationId: "org" })
      },
      activityLog: { create: jest.fn().mockResolvedValue({}) }
    };
    return { tx, admin: make({ $transaction: jest.fn((work) => work(tx)) }) };
  };

  it("플랫폼이 차단한 회원을 ORG_ADMIN이 해제하면 403", async () => {
    const { tx, admin } = status("BLOCKED");
    await expect(admin.changeOrgMemberStatus("m", { status: "ACTIVE", reason: "해제" }, orgAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("ORG_ADMIN이 회원을 새로 BLOCKED로 만드는 것도 403, SUPER_ADMIN은 해제 가능", async () => {
    const active = status("ACTIVE");
    await expect(active.admin.changeOrgMemberStatus("m", { status: "BLOCKED", reason: "차단" }, orgAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    const blocked = status("BLOCKED");
    await expect(blocked.admin.changeUserStatus("m", { status: "ACTIVE", reason: "해제" }, root)).resolves.toBeDefined();
  });
});

describe("단체 활동 기록 응답", () => {
  it("변경 전후 JSON과 실행자 이메일을 내리지 않는다", async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ organizationId: "org" }),
        findMany: jest.fn().mockResolvedValue([{ id: "a", name: "관리자", email: "a@example.com" }])
      },
      organization: { findMany: jest.fn().mockResolvedValue([]) },
      production: { findMany: jest.fn().mockResolvedValue([]) },
      activityLog: {
        findMany: jest.fn().mockResolvedValue([{ id: "l", actorId: "a", organizationId: null, productionId: null, action: "x", beforeJson: { birthDate: "2000-01-01" }, afterJson: { address: "서울" } }])
      }
    };
    const logs = await make(prisma).listOrgActivityLogs({}, orgAdmin);
    expect(logs[0]).not.toHaveProperty("beforeJson");
    expect(logs[0]).not.toHaveProperty("afterJson");
    expect(logs[0].actor).toEqual({ id: "a", name: "관리자" });
  });
});

describe("운영자 일정·출석 변경 감사 기록", () => {
  const created = { id: "av", title: "운영자 등록 일정", startAt: new Date("2026-01-01"), endAt: new Date("2026-01-02") };
  it("일정 등록·삭제·출석 변경이 활동 기록을 남긴다", async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: "m" }) },
      availability: {
        create: jest.fn().mockResolvedValue(created),
        findFirst: jest.fn().mockResolvedValue(created),
        delete: jest.fn().mockResolvedValue({})
      },
      attendance: {
        findUnique: jest.fn().mockResolvedValue({ id: "at", membershipId: "ms", eventId: "e", status: "ABSENT" }),
        update: jest.fn().mockResolvedValue({ id: "at" })
      },
      activityLog: { create: jest.fn().mockResolvedValue({}) }
    };
    const admin = make(prisma);
    await admin.createUserAvailability("m", { startAt: "2026-01-01T00:00:00Z", endAt: "2026-01-02T00:00:00Z" }, root);
    await admin.deleteUserAvailability("m", "av", root);
    await admin.setAttendanceStatus("at", "PRESENT" as never, root);
    expect(prisma.activityLog.create.mock.calls.map(([arg]) => arg.data.action)).toEqual([
      "admin.availability.create", "admin.availability.delete", "admin.attendance.set"
    ]);
    expect(prisma.activityLog.create.mock.calls[2][0].data).toMatchObject({ entityId: "at", actorId: "root" });
  });
});

describe("시스템 설정 입력 검증", () => {
  const settingAdmin = () => {
    const prisma = {
      systemSetting: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
      activityLog: { create: jest.fn().mockResolvedValue({}) }
    };
    return { prisma, admin: make(prisma) };
  };
  const dto = (value: unknown, valueType = "NUMBER") => ({ value, valueType, reason: "테스트" }) as never;

  it("허용 목록 밖 키와 site.public은 400", async () => {
    const { prisma, admin } = settingAdmin();
    await expect(admin.updateSetting("site.public", dto({}, "JSON"), root)).rejects.toBeInstanceOf(BadRequestException);
    await expect(admin.updateSetting("unknown.key", dto(1), root)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.systemSetting.upsert).not.toHaveBeenCalled();
  });

  it("NUMBER는 0 이상 상한 이하만 허용한다", async () => {
    const { prisma, admin } = settingAdmin();
    await expect(admin.updateSetting("file.audio.maxMb", dto(-1), root)).rejects.toBeInstanceOf(BadRequestException);
    await expect(admin.updateSetting("file.audio.maxMb", dto(1e12), root)).rejects.toBeInstanceOf(BadRequestException);
    await expect(admin.updateSetting("file.audio.maxMb", dto(300), root)).resolves.toBeDefined();
    expect(prisma.systemSetting.upsert).toHaveBeenCalledTimes(1);
  });
});

describe("활동 기록 기간 검증", () => {
  const validate = (query: Record<string, string>) => validateSync(plainToInstance(AdminListQueryDto, query));
  it("날짜 형식이 아니면 DTO 검증이 실패한다", () => {
    expect(validate({ from: "not-a-date" })).not.toHaveLength(0);
    expect(validate({ from: "2026-01-01", to: "2026-01-31T00:00:00Z" })).toHaveLength(0);
  });
  it("from이 to보다 늦으면 400", async () => {
    const prisma = { activityLog: { count: jest.fn(), findMany: jest.fn(), groupBy: jest.fn() }, user: { findMany: jest.fn() }, production: { findMany: jest.fn() } };
    await expect(make(prisma).searchActivityLogs({ from: "2026-02-01", to: "2026-01-01" })).rejects.toBeInstanceOf(BadRequestException);
  });
});
