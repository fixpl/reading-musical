import type { RequestUser } from "../common/types/request-user";
import { ProductionsService } from "./productions.service";

const admin = { id: "admin", platformRole: "SUPER_ADMIN", name: "운영자" } as RequestUser;

function build(deletedAt: Date | null) {
  const prisma = {
    production: {
      findUnique: jest.fn().mockResolvedValue({ id: "p1", organizationId: null, deletedAt }),
      update: jest.fn().mockResolvedValue({ id: "p1", deletedAt: new Date() })
    },
    guestReadingAccess: { findMany: jest.fn().mockResolvedValue([{ id: "g1" }, { id: "g2" }]) },
    activityLog: { create: jest.fn() }
  };
  const gateway = { disconnectGuestAccess: jest.fn() };
  const service = new ProductionsService(prisma as never, {} as never, {} as never, {} as never, gateway as never);
  jest.spyOn(service as never, "getProductionAccess").mockResolvedValue(undefined as never);
  jest.spyOn(service as never, "logActivity").mockResolvedValue(undefined as never);
  return { service, prisma, gateway };
}

describe("ProductionsService.softDelete", () => {
  it("disconnects every guest socket of the production after the delete commit", async () => {
    const { service, prisma, gateway } = build(null);
    await service.softDelete("p1", admin);
    expect(prisma.production.update).toHaveBeenCalled();
    expect(prisma.guestReadingAccess.findMany).toHaveBeenCalledWith({ where: { productionId: "p1" }, select: { id: true } });
    expect(gateway.disconnectGuestAccess).toHaveBeenCalledTimes(2);
    expect(gateway.disconnectGuestAccess).toHaveBeenCalledWith("g1");
    expect(gateway.disconnectGuestAccess).toHaveBeenCalledWith("g2");
  });

  it("does nothing for an already deleted production", async () => {
    const { service, gateway } = build(new Date());
    await service.softDelete("p1", admin);
    expect(gateway.disconnectGuestAccess).not.toHaveBeenCalled();
  });
});
