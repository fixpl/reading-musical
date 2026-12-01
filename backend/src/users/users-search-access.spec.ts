import { ForbiddenException } from "@nestjs/common";
import type { PlatformRole, ProductionRole } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { UsersService } from "./users.service";

function fixture(options: { platformRole?: PlatformRole; organizationId?: string | null; productionOrganizationId?: string; role?: ProductionRole; deletedAt?: Date | null } = {}) {
  const user: RequestUser = { id: "caller", name: "운영자", email: "caller@example.test", platformRole: options.platformRole ?? "ORG_ADMIN" };
  const candidate = {
    id: "candidate", email: "candidate@example.test", name: "지원자", phone: "01000000000",
    gender: null, birthDate: null, address: "합성 주소", profileType: "ACTOR", profileComplete: true, status: "ACTIVE",
    profileDetails: { specialties: ["낭독", 3], voiceRange: "알토", settings: { theme: "dark", privateNote: "비공개 검색어" }, privateMemo: "노출 금지" },
    _count: { memberships: 2 }
  };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ organizationId: options.organizationId === undefined ? "own-org" : options.organizationId }),
      findMany: jest.fn().mockResolvedValue([candidate])
    },
    production: { findUnique: jest.fn().mockResolvedValue({ organizationId: options.productionOrganizationId ?? "own-org", deletedAt: options.deletedAt ?? null }) },
    membership: { findFirst: jest.fn().mockImplementation(async ({ where }) => options.role === where.roles.some.role ? { id: "producer-member" } : null) }
  };
  return { service: new UsersService(prisma as never, {} as never), prisma, user, candidate };
}

describe("회원 검색의 공연·조직 범위", () => {
  it("조직 없는 단체 관리자의 전역 검색을 차단한다", async () => {
    const { service, prisma, user } = fixture({ organizationId: null });
    await expect(service.search({ q: "지원" }, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("단체 검색은 본인 조직과 무소속 후보만 포함한다", async () => {
    const { service, prisma, user } = fixture();
    const result = await service.search({ q: "지원" }, user);
    expect(prisma.user.findMany.mock.calls[0][0].where.AND).toContainEqual({ OR: [{ organizationId: "own-org" }, { organizationId: null }] });
    expect(result[0]).toMatchObject({ email: "candidate@example.test", phone: "01000000000" });
  });

  it("소속 공연의 단체 관리자는 제작 역할 없이 검색한다", async () => {
    const { service, prisma, user } = fixture();
    await expect(service.search({ q: "지원", productionId: "show" }, user)).resolves.toHaveLength(1);
    expect(prisma.membership.findFirst).not.toHaveBeenCalled();
  });

  it.each([undefined, "ACTOR", "STAFF"] as const)("타 조직 공연의 %s 역할을 회원 검색 권한으로 확대하지 않는다", async (role) => {
    const { service, prisma, user } = fixture({ productionOrganizationId: "foreign-org", role });
    await expect(service.search({ q: "지원", productionId: "show" }, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it.each(["own-org", null])("타 조직의 실제 제작자는 공연 조직 범위로 검색하고 연락처는 가린다(소속 %s)", async (organizationId) => {
    const { service, prisma, user } = fixture({ organizationId, productionOrganizationId: "foreign-org", role: "PRODUCER" });
    const result = await service.search({ q: "지원", productionId: "show" }, user);
    expect(prisma.user.findMany.mock.calls[0][0].where.AND).toContainEqual({ OR: [{ organizationId: "foreign-org" }, { organizationId: null }] });
    expect(result[0]).toMatchObject({ email: "ca*******@example.test", phone: null, address: null });
  });

  it.each(["SUPER_ADMIN", "ORG_ADMIN", "MEMBER"] as const)("%s도 삭제 공연으로 검색하지 못한다", async (platformRole) => {
    const { service, prisma, user } = fixture({ platformRole, role: "PRODUCER", deletedAt: new Date() });
    await expect(service.search({ q: "지원", productionId: "show" }, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("최고관리자의 공연 없는 전체 검색은 유지한다", async () => {
    const { service, prisma, user } = fixture({ platformRole: "SUPER_ADMIN" });
    await expect(service.search({ q: "지원" }, user)).resolves.toHaveLength(1);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(JSON.stringify(prisma.user.findMany.mock.calls[0][0].where)).not.toContain("organizationId");
  });

  it("일반 제작자는 공연을 지정해야 검색한다", async () => {
    const { service, prisma, user } = fixture({ platformRole: "MEMBER", role: "PRODUCER" });
    await expect(service.search({ q: "지원" }, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe("회원 검색의 프로필 공개 범위", () => {
  it.each(["MEMBER", "ORG_ADMIN", "SUPER_ADMIN"] as const)("%s의 검색에도 직무·음역만 반환한다", async (platformRole) => {
    const { service, user } = fixture({ platformRole, role: "PRODUCER" });
    const result = await service.search({ q: "지원", productionId: "show" }, user);
    expect(result[0].profileDetails).toEqual({ specialties: ["낭독"], voiceRange: "알토" });
    expect(result[0].specialtyText).toBe("낭독 · 알토");
    expect(JSON.stringify(result)).not.toMatch(/privateNote|비공개 검색어|privateMemo|노출 금지|settings/);
  });

  it("비공개 설정으로 검색 결과를 추론하지 못하고 공개 전문 분야 검색은 유지한다", async () => {
    const { service, user } = fixture({ platformRole: "MEMBER", role: "PRODUCER" });
    await expect(service.search({ specialty: "비공개 검색어", productionId: "show" }, user)).resolves.toEqual([]);
    await expect(service.search({ specialty: "낭독", productionId: "show" }, user)).resolves.toHaveLength(1);
    await expect(service.search({ specialty: "알토", productionId: "show" }, user)).resolves.toHaveLength(1);
  });
});
