import { BadRequestException, ConflictException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { UsersService } from "../users/users.service";
import { AuthService } from "./auth.service";

const PASSWORD = "Rehearsal123!";
const RESET_PASSWORD = "ResetRehearsal456!";
const CHANGED_PASSWORD = "ChangedRehearsal789!";
const RESET_SECRET = "synthetic-password-reset-secret-for-concurrency";
let initialPasswordHash: string;
beforeAll(async () => { initialPasswordHash = await bcrypt.hash(PASSWORD, 4); });

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const row = { id: "member", email: "member@example.test", status: "ACTIVE", passwordHash: initialPasswordHash, failedLoginCount: 0, lockedUntil: null as Date | null };
  type Row = typeof row;
  const prisma = {
    user: {
      findUnique: jest.fn(async () => ({ ...row })),
      findUniqueOrThrow: jest.fn(async () => ({ ...row })),
      update: jest.fn(async ({ where, data }: { where: Partial<Row>; data: Partial<Row> }) => {
        if (!Object.entries(where).every(([key, value]) => row[key as keyof Row] === value)) {
          throw new Prisma.PrismaClientKnownRequestError("Synthetic conditional update missed", { code: "P2025", clientVersion: "test" });
        }
        Object.assign(row, data);
        return { ...row };
      })
    },
    authSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (run: (tx: unknown) => Promise<unknown>): Promise<unknown> => run(prisma))
  };
  const jwt = new JwtService();
  const config = new ConfigService({
    JWT_PASSWORD_RESET_SECRET: RESET_SECRET,
    JWT_ACCESS_SECRET: "synthetic-access-secret-for-concurrency",
    JWT_REFRESH_SECRET: "synthetic-refresh-secret-for-concurrency"
  });
  const auth = new AuthService(prisma as never, jwt, config, {} as never, {} as never, {} as never);
  const users = new UsersService(prisma as never, {} as never);
  const token = () => jwt.signAsync({ sub: row.id, email: row.email, purpose: "password-reset", fp: createHash("sha256").update(row.passwordHash).digest("hex").slice(0, 24) }, { secret: RESET_SECRET, expiresIn: 1800 });
  function pauseFirstUpdate() {
    const reached = deferred();
    const resume = deferred();
    const update = prisma.user.update.getMockImplementation()!;
    prisma.user.update.mockImplementationOnce(async args => {
      reached.resolve();
      await resume.promise;
      return update(args);
    });
    return { reached: reached.promise, resume: resume.resolve };
  }
  return { row, prisma, auth, users, token, jwt, config, pauseFirstUpdate };
}

function sessionBoundaryFixture() {
  const base = fixture();
  type Session = { id: string; userId: string; tokenHash: string; expiresAt: Date; revokedAt: Date | null; revokedReason?: string };
  const sessions = new Map<string, Session>();
  const createSession = async ({ data }: { data: Omit<Session, "revokedAt"> }) => {
    const session = { ...data, revokedAt: null };
    sessions.set(session.id, session);
    return session;
  };
  base.prisma.authSession.create.mockImplementation(createSession);
  base.prisma.authSession.updateMany.mockImplementation(async ({ where, data }: { where: { userId: string; revokedAt: null }; data: Partial<Session> }) => {
    let count = 0;
    for (const session of sessions.values()) {
      if (session.userId !== where.userId || session.revokedAt !== null) continue;
      Object.assign(session, data);
      count++;
    }
    return { count };
  });
  const sessionStore = Object.assign(base.prisma.authSession, {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => sessions.get(where.id) ?? null)
  });
  const tx = {
    ...base.prisma,
    user: { ...base.prisma.user, update: jest.fn(base.prisma.user.update.getMockImplementation()!) },
    authSession: { ...sessionStore, create: jest.fn(createSession), updateMany: jest.fn(sessionStore.updateMany.getMockImplementation()!) }
  };
  let afterCommit: (() => Promise<void>) | null = null;
  let tail = Promise.resolve();
  let queuedTransactions = 0;
  const secondTransaction = deferred();
  // 같은 사용자 쓰기와 commit 경계를 모의한다. 실제 PostgreSQL row-lock 검증과는 구분한다.
  // commit hook은 다음 transaction의 실행을 막지 않는다.
  base.prisma.$transaction.mockImplementation(run => {
    queuedTransactions++;
    if (queuedTransactions === 2) secondTransaction.resolve();
    const result = tail.then(async () => {
      const beforeUser = { ...base.row };
      const beforeSessions = structuredClone([...sessions]);
      try { return await run(tx); }
      catch (error) {
        Object.assign(base.row, beforeUser);
        sessions.clear();
        for (const [id, session] of beforeSessions) sessions.set(id, session);
        throw error;
      }
    });
    tail = result.then(() => undefined, () => undefined);
    return result.then(async value => {
      const hook = afterCommit;
      afterCommit = null;
      if (hook) await hook();
      return value;
    });
  });
  return { ...base, sessions, tx, secondTransactionQueued: secondTransaction.promise, afterNextCommit: (hook: () => Promise<void>) => { afterCommit = hook; } };
}

describe("비밀번호 갱신의 원자적 이전 암호 확인", () => {
  it("같은 복구 링크를 동시에 제출해도 한 번만 저장·세션 철회한다", async () => {
    const f = fixture(); const token = await f.token();
    const results = await Promise.allSettled([
      f.auth.resetPassword({ token, newPassword: RESET_PASSWORD }),
      f.auth.resetPassword({ token, newPassword: CHANGED_PASSWORD })
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(result => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BadRequestException);
    expect(f.prisma.authSession.updateMany).toHaveBeenCalledTimes(1);
    const winner = results[0].status === "fulfilled" ? RESET_PASSWORD : CHANGED_PASSWORD;
    expect(await bcrypt.compare(winner, f.row.passwordHash)).toBe(true);
    expect(await bcrypt.compare(PASSWORD, f.row.passwordHash)).toBe(false);
  });

  it.each(["auth", "users"] as const)("%s의 검증 중이던 이전 암호 변경은 이후 성공한 복구를 덮어쓰지 않는다", async (path) => {
    const f = fixture(); const token = await f.token(); const pause = f.pauseFirstUpdate();
    const changing = path === "auth"
      ? f.auth.changePassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD })
      : f.users.changeMyPassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD });
    const rejected = expect(changing).rejects.toBeInstanceOf(ConflictException);
    await pause.reached;
    try { await f.auth.resetPassword({ token, newPassword: RESET_PASSWORD }); }
    finally { pause.resume(); }
    await rejected;
    expect(await bcrypt.compare(RESET_PASSWORD, f.row.passwordHash)).toBe(true);
    expect(f.prisma.authSession.updateMany).toHaveBeenCalledTimes(1);
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
  });

  it.each(["auth", "users"] as const)("대기 중이던 복구는 %s에서 바뀐 새 암호를 덮어쓰거나 새 세션을 철회하지 않는다", async (path) => {
    const f = fixture(); const token = await f.token(); const pause = f.pauseFirstUpdate();
    const resetting = f.auth.resetPassword({ token, newPassword: RESET_PASSWORD });
    const rejected = expect(resetting).rejects.toBeInstanceOf(BadRequestException);
    await pause.reached;
    try {
      if (path === "auth") await f.auth.changePassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD });
      else await f.users.changeMyPassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD });
    } finally { pause.resume(); }
    await rejected;
    expect(await bcrypt.compare(CHANGED_PASSWORD, f.row.passwordHash)).toBe(true);
    expect(f.prisma.authSession.updateMany).toHaveBeenCalledTimes(1);
    expect(f.prisma.authSession.create).toHaveBeenCalledTimes(path === "auth" ? 1 : 0);
  });

  it("복구 검증 후 차단된 계정의 암호·세션은 변경하지 않는다", async () => {
    const f = fixture(); const token = await f.token(); const pause = f.pauseFirstUpdate();
    const resetting = f.auth.resetPassword({ token, newPassword: RESET_PASSWORD });
    const rejected = expect(resetting).rejects.toBeInstanceOf(BadRequestException);
    await pause.reached;
    f.row.status = "BLOCKED";
    pause.resume();
    await rejected;
    expect(f.row.passwordHash).toBe(initialPasswordHash);
    expect(f.prisma.authSession.updateMany).not.toHaveBeenCalled();
  });
});

describe("비밀번호 변경과 새 세션의 transaction 경계", () => {
  it("변경 commit 직후 성공한 복구가 변경 요청의 새 세션까지 철회하고 지연 재생성을 막는다", async () => {
    const f = sessionBoundaryFixture();
    f.afterNextCommit(async () => {
      const token = await f.token();
      await f.auth.resetPassword({ token, newPassword: RESET_PASSWORD });
    });
    const result = await f.auth.changePassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD });
    expect(result).toMatchObject({ ok: true, tokens: { accessToken: expect.any(String), refreshToken: expect.any(String) } });
    expect(await bcrypt.compare(RESET_PASSWORD, f.row.passwordHash)).toBe(true);
    expect(f.prisma.user.update).not.toHaveBeenCalled();
    expect(f.prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.user.update).toHaveBeenCalledTimes(2);
    expect(f.tx.authSession.updateMany).toHaveBeenCalledTimes(2);
    expect(f.tx.authSession.create).toHaveBeenCalledTimes(1);
    expect(f.tx.user.update.mock.calls[0][0].where).toMatchObject({ id: f.row.id, email: f.row.email, status: "ACTIVE", passwordHash: initialPasswordHash });
    expect(f.tx.user.update.mock.invocationCallOrder[0]).toBeLessThan(f.tx.authSession.updateMany.mock.invocationCallOrder[0]);
    expect(f.tx.authSession.updateMany.mock.invocationCallOrder[0]).toBeLessThan(f.tx.authSession.create.mock.invocationCallOrder[0]);
    expect(f.tx.authSession.create.mock.invocationCallOrder[0]).toBeLessThan(f.tx.user.update.mock.invocationCallOrder[1]);
    expect(f.sessions.size).toBe(1);
    expect([...f.sessions.values()]).toEqual([expect.objectContaining({ revokedAt: expect.any(Date), revokedReason: "PASSWORD_RESET" })]);
    await expect(f.auth.refresh({ refreshToken: result.tokens.refreshToken })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("새 세션 저장 실패는 암호 변경과 기존 세션 철회도 함께 되돌린다", async () => {
    const f = sessionBoundaryFixture();
    f.sessions.set("existing", { id: "existing", userId: f.row.id, tokenHash: "synthetic-old-token-hash", expiresAt: new Date(Date.now() + 60_000), revokedAt: null });
    f.prisma.authSession.create.mockRejectedValueOnce(new Error("session unavailable"));
    f.tx.authSession.create.mockRejectedValueOnce(new Error("session unavailable"));
    await expect(f.auth.changePassword(f.row.id, { currentPassword: PASSWORD, newPassword: CHANGED_PASSWORD })).rejects.toThrow("session unavailable");
    expect(f.row.passwordHash).toBe(initialPasswordHash);
    expect(f.sessions.get("existing")).toMatchObject({ revokedAt: null });
    expect(f.sessions.size).toBe(1);
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.authSession.create).toHaveBeenCalledTimes(1);
  });
});

describe("로그인·가입의 세션 발급 경계", () => {
  it.each(["password", "email", "status"] as const)("로그인 검증 이후 %s가 바뀌면 이전 자격으로 세션을 만들지 않는다", async field => {
    const f = fixture();
    const pause = f.pauseFirstUpdate();
    const login = f.auth.login({ email: f.row.email, password: PASSWORD });
    const rejected = expect(login).rejects.toBeInstanceOf(UnauthorizedException);
    await pause.reached;
    try {
      if (field === "password") f.row.passwordHash = await bcrypt.hash(RESET_PASSWORD, 4);
      if (field === "email") f.row.email = "changed@example.test";
      if (field === "status") f.row.status = "BLOCKED";
    } finally { pause.resume(); }
    await rejected;
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it("서명 중인 로그인 transaction 뒤에 복구가 성공하면 지연 서명한 refresh도 철회한다", async () => {
    const f = sessionBoundaryFixture();
    const token = await f.token();
    const signing = deferred();
    const resume = deferred();
    const sign = f.jwt.signAsync.bind(f.jwt);
    let paused = false;
    jest.spyOn(f.jwt, "signAsync").mockImplementation(async (payload, options) => {
      if (!(payload as { purpose?: string }).purpose && !paused) {
        paused = true;
        signing.resolve();
        await resume.promise;
      }
      return sign(payload, options);
    });
    const login = f.auth.login({ email: f.row.email, password: PASSWORD });
    await signing.promise;
    let recovered = false;
    let recovery: Promise<unknown> | undefined;
    try {
      expect(f.prisma.$transaction).toHaveBeenCalledTimes(1);
      recovery = f.auth.resetPassword({ token, newPassword: RESET_PASSWORD }).then(result => { recovered = true; return result; });
      await f.secondTransactionQueued;
      expect(recovered).toBe(false);
      expect(f.tx.authSession.create).not.toHaveBeenCalled();
    } finally { resume.resolve(); }
    const result = await login;
    await recovery;
    expect(await bcrypt.compare(RESET_PASSWORD, f.row.passwordHash)).toBe(true);
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.authSession.create).toHaveBeenCalledTimes(1);
    expect(f.sessions.size).toBe(1);
    expect([...f.sessions.values()]).toEqual([expect.objectContaining({ revokedAt: expect.any(Date), revokedReason: "PASSWORD_RESET" })]);
    await expect(f.auth.refresh({ refreshToken: result.tokens.refreshToken })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("로그인 세션 저장 실패는 실패 횟수·잠금 초기화까지 되돌린다", async () => {
    const f = sessionBoundaryFixture();
    const previousLock = new Date(Date.now() - 60_000);
    f.row.failedLoginCount = 3;
    f.row.lockedUntil = previousLock;
    f.tx.authSession.create.mockRejectedValueOnce(new Error("session unavailable"));
    await expect(f.auth.login({ email: f.row.email, password: PASSWORD })).rejects.toThrow("session unavailable");
    expect(f.row).toMatchObject({ passwordHash: initialPasswordHash, failedLoginCount: 3, lockedUntil: previousLock });
    expect(f.sessions.size).toBe(0);
    expect(f.prisma.user.update).not.toHaveBeenCalled();
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.user.update).toHaveBeenCalledTimes(1);
    expect(f.tx.authSession.create).toHaveBeenCalledTimes(1);
  });

  it("가입 commit 직후 복구가 성공하면 가입 때 생성한 refresh도 철회한다", async () => {
    const f = sessionBoundaryFixture();
    f.prisma.user.findUnique.mockResolvedValueOnce(null as never);
    const users = Object.assign(f.tx.user, { create: jest.fn(async ({ data }: { data: { email: string; passwordHash: string; name: string; profileType: string } }) => {
      Object.assign(f.row, { email: data.email, passwordHash: data.passwordHash });
      return { id: f.row.id, email: data.email, name: data.name, status: "ACTIVE", platformRole: "MEMBER", profileType: data.profileType };
    }) });
    const verification = { consumeProof: jest.fn().mockResolvedValue(undefined) };
    const site = { registrationConsents: jest.fn().mockResolvedValue({ marketingPrivacy: false, marketingEmail: false, events: [] }), queueConsentReceipt: jest.fn() };
    const auth = new AuthService(f.prisma as never, f.jwt, f.config, {} as never, site as never, verification as never);
    f.afterNextCommit(async () => { await auth.resetPassword({ token: await f.token(), newPassword: RESET_PASSWORD }); });
    const result = await auth.register({ email: f.row.email, password: CHANGED_PASSWORD, name: "신규 단원", profileType: "ACTOR",
      emailVerificationToken: "a".repeat(64), agreements: { terms: true, privacy: true, age14: true } });
    expect(result).toMatchObject({ next: "/app", user: { id: f.row.id, name: "신규 단원" }, tokens: { refreshToken: expect.any(String) } });
    expect(verification.consumeProof).toHaveBeenCalledWith(f.tx, f.row.email, "a".repeat(64));
    expect(users.create).toHaveBeenCalledTimes(1);
    expect(f.prisma.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.authSession.create).toHaveBeenCalledTimes(1);
    expect(await bcrypt.compare(RESET_PASSWORD, f.row.passwordHash)).toBe(true);
    expect([...f.sessions.values()]).toEqual([expect.objectContaining({ revokedAt: expect.any(Date), revokedReason: "PASSWORD_RESET" })]);
    await expect(auth.refresh({ refreshToken: result.tokens.refreshToken })).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
