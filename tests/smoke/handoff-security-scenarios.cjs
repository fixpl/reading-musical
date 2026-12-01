const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");

/** Runs only inside mvp-release's disposable PostgreSQL/API environment. */
async function verifyHandoffSecurity(context) {
  const { api, post, prisma, apiBase, webOrigin, productionId, actorEmail, actorName, password, check, backendRequire, evidence } = context;
  const checks = [];
  let phase = "격리된 인계 검증 대상 확인";
  const record = name => {
    checks.push({ name, status: "PASS" });
    check(name);
  };
  try {
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(apiBase).hostname), "Security scenarios require the isolated loopback API.");
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(webOrigin).hostname), "Security scenarios require the isolated loopback web server.");
    const production = await prisma.production.findUniqueOrThrow({ where: { id: productionId }, select: { title: true, organizationId: true, deletedAt: true } });
    assert.ok(production.title === "MVP 파일럿 공연" && !production.deletedAt, "Security scenarios require the active MVP fixture production.");
    const suffix = randomUUID();
    const passwordHash = await backendRequire("bcryptjs").hash(password, 10);
    const { Prisma } = backendRequire("@prisma/client");

    phase = "조직 없는 단체 관리자의 전역 회원 검색 403";
    const orgless = await prisma.user.create({ data: {
      email: "handoff-orgless-" + suffix + "@example.test", name: "인계 검증 단체 관리자",
      platformRole: "ORG_ADMIN", profileType: "PLANNER", organizationId: null, passwordHash
    } });
    const orglessSession = await post("/auth/login", { email: orgless.email, password });
    await api("/users/search?" + new URLSearchParams({ q: actorName }), { token: orglessSession.tokens.accessToken, expected: 403 });
    record(phase);

    phase = "일반 제작자의 회원 검색 권한과 프로필 임시 자료 준비";
    const producer = await prisma.user.create({ data: {
      email: "handoff-producer-" + suffix + "@example.test", name: "인계 검증 제작자",
      platformRole: "MEMBER", profileType: "PLANNER", organizationId: production.organizationId, passwordHash,
      memberships: { create: { productionId, primaryRole: "PRODUCER", roles: { create: { role: "PRODUCER" } } } }
    } });
    const producerSession = await post("/auth/login", { email: producer.email, password });
    const actor = await prisma.user.findUniqueOrThrow({ where: { email: actorEmail }, select: {
      id: true, profileDetails: true, phone: true, address: true, birthDate: true
    } });
    const privateNote = "private-note-" + suffix;
    const unknownValue = "unknown-profile-" + suffix;
    const contactPhone = "01000007777";
    const contactAddress = "contact-address-" + suffix;
    const contactBirthDate = new Date("1980-01-01T00:00:00.000Z");
    let profileChanged = false;
    try {
      await prisma.user.update({ where: { id: actor.id }, data: {
        phone: contactPhone, address: contactAddress, birthDate: contactBirthDate,
        profileDetails: {
          specialties: ["인계 검증 낭독"], voiceRange: "알토",
          settings: { theme: "dark", privateNote }, unknownProfileField: unknownValue
        }
      } });
      profileChanged = true;
      phase = "실제 제작자 검색에서 직무·음역만 공개하고 개인 설정·연락처 비노출";
      const query = { productionId, q: actorName, excludeAlreadyMembers: "false" };
      const results = await api("/users/search?" + new URLSearchParams(query), { token: producerSession.tokens.accessToken });
      assert.ok(Array.isArray(results), "The member search must return its established array contract.");
      const candidate = results.find(row => row.id === actor.id);
      assert.ok(candidate, "The fixture actor must be searchable by the assigned producer.");
      assert.ok(JSON.stringify(candidate.profileDetails) === JSON.stringify({ specialties: ["인계 검증 낭독"], voiceRange: "알토" }), "Search must project only the shared profile fields.");
      assert.ok(candidate.specialtyText === "인계 검증 낭독 · 알토", "Specialty text must use only the shared profile fields.");
      assert.ok(typeof candidate.email === "string" && candidate.email !== actorEmail && candidate.email.includes("*"), "The producer must receive a masked email.");
      assert.ok(candidate.phone === null && candidate.address === null && candidate.birthDate === null && candidate.gender === null, "The producer must not receive contact or detailed demographic fields.");
      const serialized = JSON.stringify(results);
      for (const value of [privateNote, unknownValue, contactPhone, contactAddress, "1980-01-01", actorEmail]) {
        assert.ok(!serialized.includes(value), "Private profile data must not appear anywhere in search results.");
      }
      assert.ok(!Object.hasOwn(candidate.profileDetails, "settings") && !Object.hasOwn(candidate.profileDetails, "unknownProfileField"), "Unknown profile fields must not be returned.");
      record(phase);

      phase = "비공개 프로필 값으로 specialty 검색 결과를 추론하지 못함";
      const privateResults = await api("/users/search?" + new URLSearchParams({ ...query, specialty: privateNote }), { token: producerSession.tokens.accessToken });
      assert.ok(Array.isArray(privateResults) && privateResults.length === 0, "Private settings must not participate in specialty filtering.");
      const publicResults = await api("/users/search?" + new URLSearchParams({ ...query, specialty: "인계 검증 낭독" }), { token: producerSession.tokens.accessToken });
      assert.ok(Array.isArray(publicResults) && publicResults.some(row => row.id === actor.id), "Filtering by shared specialties must remain available.");
      record(phase);
    } finally {
      if (profileChanged) {
        await prisma.user.update({ where: { id: actor.id }, data: {
          profileDetails: actor.profileDetails === null ? Prisma.DbNull : actor.profileDetails,
          phone: actor.phone, address: actor.address, birthDate: actor.birthDate
        } });
      }
    }
    phase = "배우의 임시 프로필·연락처를 원래 값으로 복원";
    const restored = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: {
      profileDetails: true, phone: true, address: true, birthDate: true
    } });
    assert.ok(JSON.stringify(restored.profileDetails) === JSON.stringify(actor.profileDetails), "The original actor profile JSON must be restored.");
    assert.ok(restored.phone === actor.phone && restored.address === actor.address &&
      (restored.birthDate?.getTime() ?? null) === (actor.birthDate?.getTime() ?? null), "The original actor contact data must be restored.");
    record(phase);

    phase = "실제 비밀번호 복구 API의 테스트 메일에서 링크 발급 확인";
    const resetUser = await prisma.user.create({ data: {
      email: "handoff-reset-" + suffix + "@example.test", name: "인계 검증 복구 회원",
      platformRole: "MEMBER", profileType: "ACTOR", organizationId: null, passwordHash
    } });
    await post("/auth/login", { email: resetUser.email, password });
    assert.ok(await prisma.authSession.count({ where: { userId: resetUser.id, revokedAt: null } }) > 0, "The recovery fixture must start with an active refresh session.");
    await post("/auth/password/forgot", { email: resetUser.email });
    // mvp-release's outbox helper is scoped to actorEmail; this fixture has its own recipient.
    const delivery = await prisma.emailDelivery.findFirst({
      where: { toEmail: resetUser.email, templateKey: "auth.password_reset", status: "QUEUED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { bodyText: true }
    });
    assert.ok(delivery && typeof delivery.bodyText === "string", "The recovery API must create a queued test email.");
    const link = delivery.bodyText.split("\n").find(line => line.startsWith(webOrigin + "/reset?"));
    assert.ok(link, "The recovery message must point to the isolated web server.");
    const resetUrl = new URL(link);
    assert.ok(resetUrl.origin === new URL(webOrigin).origin && resetUrl.pathname === "/reset", "The recovery link must stay inside the isolated test origin.");
    const resetToken = resetUrl.searchParams.get("token");
    assert.ok(resetToken, "The queued recovery link must include its one-time token.");
    record(phase);

    phase = "동일 복구 링크의 동시 두 요청은 201·400으로 한 번만 성공";
    const newPasswords = [password + "Handoff-A", password + "Handoff-B"];
    const statuses = await Promise.all(newPasswords.map(async newPassword => {
      const response = await fetch(apiBase + "/auth/password/reset", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword }), signal: AbortSignal.timeout(15000)
      });
      await response.arrayBuffer();
      return response.status;
    }));
    assert.deepEqual([...statuses].sort((left, right) => left - right), [201, 400], "Exactly one real API reset request must win.");
    assert.ok(await prisma.authSession.count({ where: { userId: resetUser.id, revokedAt: null } }) === 0, "The winning reset must revoke previous refresh sessions.");
    record(phase);

    phase = "성공한 복구 링크의 재사용 400과 최종 암호 일치 확인";
    const winner = statuses.indexOf(201);
    await api("/auth/password/reset", { method: "POST", body: { token: resetToken, newPassword: password + "Handoff-C" }, expected: 400 });
    await post("/auth/login", { email: resetUser.email, password: newPasswords[winner] });
    await api("/auth/login", { method: "POST", body: { email: resetUser.email, password: newPasswords[1 - winner] }, expected: 401 });
    await api("/auth/login", { method: "POST", body: { email: resetUser.email, password }, expected: 401 });
    record(phase);
  } catch (error) {
    checks.push({ name: phase, status: "FAIL" });
    const category = error instanceof assert.AssertionError ? "ASSERTION_FAILED"
      : /^P\d{4}$/.test(error?.code ?? "") ? error.code
        : error?.name === "TimeoutError" ? "REQUEST_TIMEOUT" : "CHECK_FAILED";
    // The caller logs error.message, so never forward request bodies, database rows or tokens.
    throw new Error("인계 보안 검증 실패: " + phase + " (" + category + ")");
  } finally {
    mkdirSync(evidence, { recursive: true });
    writeFileSync(path.join(evidence, "handoff-security-verification.json"), JSON.stringify({ checks }, null, 2) + "\n");
  }
}

module.exports = { verifyHandoffSecurity };
