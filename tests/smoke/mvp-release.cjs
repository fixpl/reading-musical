const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { createIsolatedPostgres } = require("./isolated-postgres.cjs");
const { verifyHandoffSecurity } = require("./handoff-security-scenarios.cjs");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../..");
const backend = path.join(root, "backend");
const backendRequire = createRequire(path.join(backend, "package.json"));
const database = createIsolatedPostgres();
const password = "Mvp1" + randomBytes(12).toString("hex");
const adminEmail = "mvp-admin@example.com";
const actorEmail = "mvp-actor@example.com";
const actorName = "MVP 새 배우";
const productionTitle = "MVP 파일럿 공연";
const rehearsalTitle = "팀 합류 전에 잡은 리허설";
const signupPolicies = ["TERMS", "PRIVACY_POLICY", "SIGNUP_PRIVACY"];
const accessSecret = randomBytes(32).toString("hex");
const scriptOnly = process.argv.includes("--script-registration");
const servers = [];
const pageErrors = [];
const evidence = path.join(root, "artifacts/customer-handoff-2026-11-30");

let sandbox;
let prisma;
let browser;
let webOrigin;
let apiBase;
let cleanupPromise;

function openPort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer().once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const port = listener.address().port;
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function isolatedEnv(extra) {
  return { PATH: process.env.PATH, TZ: "Asia/Seoul", ...extra };
}

function startServer(name, entry, env, execArgs = []) {
  const child = spawn(process.execPath, [...execArgs, entry], {
    cwd: sandbox, env: isolatedEnv(env), stdio: ["ignore", "pipe", "pipe"]
  });
  const server = { name, child, output: "", error: null };
  function collect(chunk) {
    server.output = (server.output + chunk.toString()).slice(-4000);
  }
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", error => { server.error = error; });
  servers.push(server);
  return server;
}

async function until(action, description, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await action()) return;
    await delay(200);
  }
  throw new Error(description + " timed out");
}

async function waitForHttp(url, server) {
  await until(async () => {
    if (server.error) throw server.error;
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(server.name + " exited before it was ready\n" + server.output);
    }
    try { return (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; }
    catch { return false; }
  }, server.name + " readiness");
}

function check(message) {
  console.log("[mvp] " + message);
}

async function api(endpoint, { token, method = "GET", body, expected = 200 } = {}) {
  const headers = new Headers();
  if (token) headers.set("authorization", "Bearer " + token);
  if (body) headers.set("content-type", "application/json");
  const response = await fetch(apiBase + endpoint, {
    method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  assert.equal(response.status, expected, method + " " + endpoint);
  return response.json();
}

function post(endpoint, body, token) {
  return api(endpoint, { token, method: "POST", body, expected: 201 });
}

async function submit(page, button, endpoint, status = 201) {
  const [response] = await Promise.all([
    page.waitForResponse(value => value.url() === apiBase + endpoint && value.request().method() === "POST"),
    button.click()
  ]);
  assert.equal(response.status(), status, "POST " + endpoint);
  return response.json();
}

async function login(page, email, destination, credentials = password) {
  await page.goto(webOrigin + "/login");
  await page.getByLabel("이메일", { exact: true }).fill(email);
  await page.locator("#password").fill(credentials);
  const loggedIn = await submit(page, page.getByRole("button", { name: "로그인", exact: true }), "/auth/login");
  await page.waitForURL(url => url.pathname === destination);
  return loggedIn.tokens.accessToken;
}

async function newPage(width) {
  const context = await browser.newContext({
    viewport: { width, height: 880 },
    timezoneId: "Asia/Seoul",
    ...(width <= 430 ? { isMobile: true, hasTouch: true } : {})
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => pageErrors.push(error.name));
  return page;
}

async function startIsolatedApp() {
  const apiEntry = path.join(backend, "dist/src/main.js");
  const webEntry = path.join(root, "frontend/build/index.js");
  assert.ok(existsSync(apiEntry) && existsSync(webEntry), "Run npm run build before starting the MVP smoke test.");
  sandbox = mkdtempSync(path.join(os.tmpdir(), "artbridge-mvp-"));
  const databaseUrl = await database.start(sandbox);
  const { PrismaClient } = backendRequire("@prisma/client");
  const { PrismaPg } = backendRequire("@prisma/adapter-pg");
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

  const apiPort = await openPort();
  const webPort = await openPortOtherThan(apiPort);
  const apiOrigin = "http://127.0.0.1:" + apiPort;
  webOrigin = "http://127.0.0.1:" + webPort;
  const apiEnv = {
    NODE_ENV: "development", PORT: String(apiPort),
    DATABASE_URL: databaseUrl, API_EXTERNAL_URL: apiOrigin,
    APP_PUBLIC_URL: webOrigin, CORS_ORIGINS: webOrigin,
    JWT_ACCESS_SECRET: accessSecret,
    JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
    MAIL_TRANSPORT: "json", ASSET_STORAGE: "local",
    ASSET_OBJECT_DIR: path.join(sandbox, "assets")
  };
  const fixtureArgs = ["--require", path.join(__dirname, "mvp-llm-fixture.cjs")];
  const apiServer = startServer("API", apiEntry, apiEnv, fixtureArgs);
  apiBase = apiOrigin + "/api/v1";
  await waitForHttp(apiOrigin + "/health/ready", apiServer);
  startServer("Assistant worker", path.join(backend, "dist/src/admin/assistant-conversations.worker.js"), apiEnv, fixtureArgs);
  const webServer = startServer("Web", webEntry, {
    NODE_ENV: "production", HOST: "127.0.0.1", PORT: String(webPort), ORIGIN: webOrigin,
    PUBLIC_API_BASE_URL: apiBase, PUBLIC_WS_URL: apiOrigin, PUBLIC_APP_ENV: "production",
    PUBLIC_STORE_REFRESH_TOKEN: "false"
  });
  await waitForHttp(webOrigin, webServer);
  check("임시 PostgreSQL migration 및 빌드된 API·웹 기동");
}

async function openPortOtherThan(excluded) {
  let port;
  do { port = await openPort(); } while (port === excluded);
  return port;
}

async function usersFixture() {
  const organization = await prisma.organization.create({ data: { name: "MVP 검증 조직" } });
  const passwordHash = await backendRequire("bcryptjs").hash(password, 10);
  const admin = await prisma.user.create({ data: {
    name: "MVP 운영자", email: adminEmail, passwordHash, platformRole: "SUPER_ADMIN",
    organizationId: organization.id, profileType: "PLANNER"
  } });
  const staff = await prisma.user.create({ data: {
    name: "MVP 기존 스태프", email: "mvp-staff@example.com", passwordHash,
    organizationId: organization.id, profileType: "STAFF"
  } });
  return { admin, staff };
}

async function enableSignup(token) {
  for (const kind of signupPolicies) {
    const docs = await api("/admin/site/policies?kind=" + kind, { token });
    await post("/admin/site/policies", {
      kind, expectedVersion: docs.latest?.version ?? 0, title: "MVP 검증 문서",
      body: "격리된 검증에서 사용하는 문서입니다.", purpose: "가입 검증", items: "합성 정보",
      retention: "검증 종료까지", refusal: "검증을 중지할 수 있어요.",
      effectiveAt: new Date(Date.now() - 60000).toISOString(), publish: true
    }, token);
  }
}

async function outbox(templateKey) {
  const delivery = await prisma.emailDelivery.findFirst({
    where: { toEmail: actorEmail, templateKey, status: "QUEUED" }, orderBy: { createdAt: "desc" },
    select: { bodyText: true }
  });
  assert.ok(delivery, "Missing test outbox record for " + templateKey);
  return delivery.bodyText;
}

async function signup(page) {
  await page.reload();
  await page.locator("#name").fill(actorName);
  await page.locator("#email").fill(actorEmail);
  await page.locator("#password").fill(password);
  await page.locator("#confirm").fill(password);
  await page.locator("#required-agreements").check();
  const button = name => page.getByRole("button", { name, exact: true });
  await submit(page, button("인증번호 받기"), "/auth/registration/email/request");
  const code = (await outbox("auth.registration_code")).match(/\b\d{6}\b/)?.[0];
  assert.ok(code, "The signup message should contain a six digit code.");
  await page.locator("#registration-email-code").fill(code);
  await submit(page, button("인증번호 확인"), "/auth/registration/email/verify");
  await page.getByText("이메일을 확인했어요.", { exact: false }).waitFor();
  const session = await submit(page, button("가입하기"), "/auth/register");
  await page.waitForURL(url => url.pathname === "/app");
  await page.reload();
  await page.getByRole("link", { name: "참여할 공연 찾기", exact: true }).waitFor();
  return session;
}

async function recruitmentAndAttendance(pages, users, production, adminToken, actorSession) {
  const { adminPage, actorPage } = pages;
  const productionPath = "/productions/" + production.id;
  const schedulePath = "/app/p/" + production.id + "/schedule";
  const invite = await post(productionPath + "/invitations", { email: users.staff.email, role: "STAFF" }, adminToken);
  const invitePage = await newPage(390);
  let staffToken;
  try {
    await invitePage.goto(invite.inviteUrl);
    await invitePage.getByRole("link", { name: "로그인하고 초대 수락" }).click();
    await invitePage.getByLabel("이메일", { exact: true }).waitFor();
    assert.equal(await invitePage.getByLabel("이메일", { exact: true }).inputValue(), users.staff.email);
    await invitePage.locator("#password").fill(password);
    const session = await submit(invitePage, invitePage.getByRole("button", { name: "로그인", exact: true }), "/auth/login");
    staffToken = session.tokens.accessToken;
    await invitePage.waitForURL(url => url.pathname === "/app/p/" + production.id);
    await prisma.invitation.update({ where: { id: invite.id }, data: { expiresAt: new Date(Date.now() - 60000) } });
    await invitePage.goto(invite.inviteUrl);
    await invitePage.getByText("이미 수락함", { exact: true }).waitFor();
    await invitePage.getByRole("link", { name: "내 공연 보기" }).click();
    await invitePage.waitForURL(url => url.pathname === "/app");
    check("스태프 초대 링크 로그인·수락, 유효 기간이 지난 수락 링크에서 내 공연 열기");
  } finally {
    await invitePage.context().close();
  }
  const start = Date.now() + 3 * 86400000;
  const rehearsal = await post(productionPath + "/events", {
    type: "REHEARSAL", title: rehearsalTitle, startAt: new Date(start).toISOString(),
    endAt: new Date(start + 3600000).toISOString()
  }, adminToken);
  const eventPath = productionPath + "/events/" + rehearsal.id;
  const attendancePath = eventPath + "/attendance";
  const originalRsvps = await Promise.all([
    post(attendancePath, { status: "ACCEPTED" }, adminToken),
    post(attendancePath, { status: "DECLINED" }, staffToken)
  ]);

  const roundTitle = "MVP 배우 공개 모집";
  const roundPath = productionPath + "/recruitment/rounds";
  const round = await post(roundPath, {
    title: roundTitle, summary: "낭독 배우를 모집해요.", description: "", region: "서울",
    activityStartDate: null, activityEndDate: null, conditions: "", deadlineAt: null,
    positions: [{ role: "ACTOR", label: "낭독 배우", capacity: 1 }]
  }, adminToken);
  await post(roundPath + "/" + round.id + "/publish", { expectedRevision: round.revision }, adminToken);
  await actorPage.getByRole("link", { name: "참여할 공연 찾기", exact: true }).click();
  await actorPage.getByRole("link", { name: roundTitle, exact: true }).click();
  await actorPage.getByRole("radio", { name: /낭독 배우/ }).check();
  await actorPage.getByLabel("지원 내용", { exact: false }).fill("MVP 리허설에 참여하고 싶어요.");
  const application = await submit(actorPage, actorPage.getByRole("button", { name: "지원서 보내기" }),
    "/recruitment/opportunities/" + round.id + "/applications");
  const approval = await post(roundPath + "/" + round.id + "/applications/" + application.id + "/review",
    { expectedRevision: application.revision, status: "APPROVED", reviewMessage: "" }, adminToken);
  assert.ok(approval.membershipId);
  await actorPage.reload();
  await actorPage.getByRole("link", { name: "공연 열기", exact: true }).click();
  await actorPage.waitForURL(url => url.pathname === "/app/p/" + production.id);
  check("브라우저 모집 지원, 승인 후 공연 열기");

  const rsvp = actorPage.getByRole("group", { name: rehearsalTitle + " 참석 여부" });
  const openAdd = page => page.getByRole("button", { name: rehearsalTitle + " 참석자 추가" });
  await actorPage.goto(webOrigin + schedulePath);
  await actorPage.getByText(rehearsalTitle, { exact: true }).waitFor();
  assert.equal(await rsvp.count(), 0);
  assert.equal(await openAdd(actorPage).count(), 0);

  await adminPage.goto(webOrigin + schedulePath);
  await openAdd(adminPage).click();
  const dialog = adminPage.getByRole("dialog", { name: "참석자 추가" });
  const actorCheckbox = dialog.getByRole("checkbox", { name: actorName, exact: true });
  await actorCheckbox.check();
  assert.equal(await dialog.getByRole("checkbox").count(), 1, "Existing attendees must be excluded.");

  const unavailable = await prisma.availability.create({ data: {
    userId: actorSession.user.id, isAvailable: false, startAt: new Date(start), endAt: new Date(start + 3600000)
  } });
  await submit(adminPage, dialog.getByRole("button", { name: "1명 추가" }), attendancePath, 409);
  await dialog.getByRole("alert").getByText(/일정이 겹쳐요/).waitFor();
  assert.ok(await actorCheckbox.isChecked());
  assert.equal((await api(eventPath, { token: adminToken })).attendances.length, 2);
  await prisma.availability.delete({ where: { id: unavailable.id } });

  await submit(adminPage, dialog.getByRole("button", { name: "1명 추가" }), attendancePath);
  await dialog.waitFor({ state: "hidden" });
  const added = await api(eventPath, { token: adminToken });
  for (const old of originalRsvps) {
    assert.equal(added.attendances.find(row => row.id === old.id)?.status, old.status);
  }
  assert.equal(added.attendances.find(row => row.membershipId === approval.membershipId)?.status, "INVITED");
  const personalSchedule = await api("/schedule/me", { token: actorSession.tokens.accessToken });
  assert.ok(personalSchedule.events.some(row => row.id === rehearsal.id));
  await actorPage.reload();
  await rsvp.getByText("미응답", { exact: true }).waitFor();
  await submit(actorPage, rsvp.getByRole("button", { name: "참석", exact: true }), attendancePath);
  await actorPage.reload();
  await rsvp.getByText("참석 예정", { exact: true }).waitFor();

  // A second request from a stale screen must not overwrite accepted/declined responses.
  await post(attendancePath, { membershipIds: [approval.membershipId, ...originalRsvps.map(row => row.membershipId)] }, adminToken);
  const retried = await api(eventPath, { token: adminToken });
  assert.equal(retried.attendances.length, 3);
  for (const old of originalRsvps) {
    assert.equal(retried.attendances.find(row => row.id === old.id)?.status, old.status);
  }
  assert.equal(retried.attendances.find(row => row.membershipId === approval.membershipId)?.status, "ACCEPTED");
  const localDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date(start));
  await adminPage.goto(webOrigin + schedulePath + "?date=" + localDate);
  await openAdd(adminPage).click();
  await dialog.getByText("추가할 멤버가 없어요.", { exact: false }).waitFor();
  check("기존 일정에 새 팀원 추가, 충돌 안내, 기존 응답과 재요청, 달력의 참석 명단 확인");

  await api(eventPath, {
    token: adminToken, method: "PATCH", body: {
      startAt: new Date(start + 7200000).toISOString(), endAt: new Date(start + 10800000).toISOString(), notifyMembers: false
    }
  });
  const staleReply = await submit(actorPage, rsvp.getByRole("button", { name: "불참", exact: true }), attendancePath, 409);
  assert.equal(staleReply.code, "ATTENDANCE_TIME_CHANGED");
  await rsvp.getByText("미응답", { exact: true }).waitFor();
  await submit(actorPage, rsvp.getByRole("button", { name: "참석", exact: true }), attendancePath);
  await api(eventPath, {
    token: adminToken, method: "PATCH", body: {
      attendeeMembershipIds: originalRsvps.map(row => row.membershipId), notifyMembers: false
    }
  });
  await submit(actorPage, rsvp.getByRole("button", { name: "불참", exact: true }), attendancePath, 403);
  await rsvp.waitFor({ state: "hidden" });
  const current = await api(eventPath, { token: adminToken });
  assert.equal(current.attendances.some(row => row.membershipId === approval.membershipId), false);
  check("시간 변경 전 응답 거절과 재확인, 제외된 참석자의 응답 거절");

  const reading = await post(productionPath + "/events", {
    type: "READING", title: "MVP 라이브 리딩", startAt: new Date(start + 86400000).toISOString(),
    endAt: new Date(start + 90000000).toISOString(), notifyMembers: false
  }, adminToken);
  const readingPath = productionPath + "/reading-sessions";
  const starts = await Promise.all([
    post(readingPath, { eventId: reading.id }, adminToken),
    post(readingPath, { eventId: reading.id }, adminToken)
  ]);
  assert.deepEqual(starts.map(row => row.reusedActive).sort(), [false, true]);
  assert.equal(starts[0].session.id, starts[1].session.id);
  assert.equal(await prisma.readingSession.count({ where: { eventId: reading.id, endedAt: null } }), 1);
  check("동시 리딩 시작이 활성 세션 하나만 생성하고 기존 세션을 반환");
}

async function checkTeamCommunication(actorPage, users, production, adminToken, actorSession) {
  const path = "/productions/" + production.id;
  const board = path + "/board";
  const boardUrl = webOrigin + "/app/p/" + production.id + "/board";
  const staffPage = await newPage(390);
  try {
    await login(staffPage, users.staff.email, "/app");
    const notice = await post(board, { channel: "NOTICE", title: "무대 리허설 확인", body: "무대 오른쪽 입장을 확인해 주세요." }, adminToken);
    const comments = board + "/" + notice.id + "/comments";
    await staffPage.goto(boardUrl + "?channel=NOTICE");
    await staffPage.getByRole("link", { name: /대화 열기/ }).click();
    await staffPage.getByLabel("답글", { exact: true }).fill("스태프 동선 확인했습니다.");
    await submit(staffPage, staffPage.getByRole("button", { name: "답글 보내기" }), comments);
    await staffPage.getByText("스태프 동선 확인했습니다.", { exact: true }).waitFor();
    await staffPage.getByRole("link", { name: "대화 목록으로" }).click();
    await staffPage.waitForURL(boardUrl + "?channel=NOTICE");
    await staffPage.getByRole("heading", { name: "공지", exact: true }).waitFor();
    assert.equal(await staffPage.evaluate(() => document.documentElement.scrollWidth), 390);

    // An older unread notice must remain discoverable even after 100 newer read notifications.
    await prisma.notification.createMany({ data: Array.from({ length: 101 }, () => ({
      userId: actorSession.user.id, type: "profile.request", payload: { message: "읽은 테스트 알림" }, readAt: new Date()
    })) });
    await actorPage.goto(webOrigin + "/app/notifications");
    await actorPage.getByText("읽은 테스트 알림", { exact: false }).first().waitFor();
    await actorPage.getByRole("button", { name: /^읽지 않음/ }).click();
    await actorPage.getByRole("link", { name: /새 공지가 올라왔어요.*무대 리허설 확인/ }).click();
    await actorPage.waitForURL(boardUrl + "/" + notice.id);
    await actorPage.getByText("스태프 동선 확인했습니다.", { exact: true }).waitFor();

    const membership = await prisma.membership.findUniqueOrThrow({ where: {
      userId_productionId: { userId: users.staff.id, productionId: production.id }
    } });
    await api(path + "/members/" + membership.id, { method: "DELETE", token: adminToken });
    await actorPage.getByLabel("답글", { exact: true }).fill("배우 입장 확인했습니다.");
    await submit(actorPage, actorPage.getByRole("button", { name: "답글 보내기" }), comments);
    const afterRemoval = await prisma.notification.count({ where: {
      userId: users.staff.id, type: "board.comment_created",
      payload: { path: ["postId"], equals: notice.id }
    } });
    assert.equal(afterRemoval, 0, "Former participants must not receive new replies.");
    check("390px 스태프 공지·답글·채널 복귀, 오래된 미확인 공지 열람, 배정 해제 뒤 알림 중단");
  } finally {
    await staffPage.context().close();
  }
}

async function readScriptAndShowcase(actorPage, production, token) {
  const productionPath = "/productions/" + production.id;
  const script = await post(productionPath + "/scripts", { title: "MVP 대본" }, token);
  const line = "첫 장면에서 관객을 바라봅니다.";
  await post(productionPath + "/scenes/" + script.acts[0].scenes[0].id + "/blocks",
    { type: "DIALOGUE", text: line, cueLabel: "낭독 배우" }, token);
  await actorPage.goto(webOrigin + "/app/p/" + production.id + "/script");
  await actorPage.getByText(line, { exact: true }).waitFor();
  check("배우가 빌드된 대본 읽기 화면에서 장면 대사 확인");

  const png = readFileSync(path.join(root, "frontend/static/artbridge-icon-v3-192.png"));
  const ticket = await post("/assets", {
    purpose: "SHOWCASE_IMAGE", productionId: production.id, fileName: "mvp-poster.png", mimeType: "image/png",
    size: png.length, checksum: "sha256:" + createHash("sha256").update(png).digest("hex")
  }, token);
  const uploadUrl = new URL(ticket.upload.url);
  assert.equal(uploadUrl.origin, new URL(apiBase).origin);
  const uploaded = await fetch(uploadUrl, {
    method: "PUT", headers: { "content-type": "image/png" }, body: png, signal: AbortSignal.timeout(10000)
  });
  assert.ok(uploaded.ok);
  const pathToShowcase = productionPath + "/showcase";
  const publicPath = "/public/performances/" + production.id;
  const editor = await api(pathToShowcase, { token });
  const venue = "LongVenueWithoutSpaces".repeat(8);
  const draft = await api(pathToShowcase, {
    method: "PUT", token, body: { expectedRevision: editor.revision, draft: {
      ...editor.draft, synopsis: "MVP 로컬 검증 공연입니다.", venue, posterAssetId: ticket.asset.id
    } }
  });
  await api(publicPath, { expected: 404 });
  const published = await post(pathToShowcase + "/publish", { expectedRevision: draft.revision }, token);
  const audience = await newPage(320);
  await audience.goto(webOrigin + published.publicPath);
  await audience.getByRole("heading", { name: productionTitle, exact: true }).waitFor();
  await audience.waitForFunction(alt => Array.from(document.images).some(image => image.alt === alt && image.naturalWidth > 0),
    productionTitle + " 포스터");
  await audience.getByText(venue, { exact: true }).waitFor();
  assert.equal(await audience.evaluate(() => document.documentElement.scrollWidth), 320, "The long public venue must fit the 320px viewport.");
  await post(pathToShowcase + "/unpublish", { expectedRevision: published.revision }, token);
  await api(publicPath, { expected: 404 });
  await api(publicPath + "/poster", { expected: 404 });
  check("관객 게시 전 비공개, 게시 후 실제 로컬 포스터 표시, 게시 해제 후 소개·포스터 차단");
}

async function checkNarrowSchedule(actorPage, production, token) {
  const title = "LongTitleWithoutSpaces".repeat(5);
  const start = Date.now() + 86400000;
  await post("/productions/" + production.id + "/events", {
    title, type: "REHEARSAL", startAt: new Date(start).toISOString(), endAt: new Date(start + 3600000).toISOString()
  }, token);
  await actorPage.setViewportSize({ width: 320, height: 650 });
  await actorPage.goto(webOrigin + "/app/p/" + production.id + "/schedule");
  await actorPage.getByRole("button", { name: "달력", exact: true }).click();
  const next = actorPage.getByRole("button", { name: new RegExp(title) });
  await next.waitFor();
  assert.ok(await next.evaluate(element => element.scrollWidth <= element.clientWidth), "The next event title must fit in its button.");
  assert.equal(await actorPage.evaluate(() => document.documentElement.scrollWidth), 320, "The schedule must fit the 320px viewport.");
  await next.click();
  await actorPage.getByText(title, { exact: true }).filter({ visible: true }).waitFor();
  assert.equal(await actorPage.evaluate(() => document.documentElement.scrollWidth), 320, "The selected event must fit the 320px viewport.");
  await actorPage.setViewportSize({ width: 390, height: 880 });
  check("320px 모바일 달력에서 긴 일정 제목이 화면 안에 표시되고 일정으로 이동");
}

async function recoverAccount() {
  const page = await newPage(390);
  await page.goto(webOrigin + "/forgot");
  await page.getByLabel("이메일").fill(actorEmail);
  await submit(page, page.getByRole("button", { name: "재설정 메일 보내기" }), "/auth/password/forgot");
  const link = (await outbox("auth.password_reset")).split("\n").find(line => line.startsWith(webOrigin + "/reset?"));
  assert.ok(link, "The recovery message should point to the isolated web server.");
  await page.goto(link);
  const newPassword = password + "New";
  await page.locator("#pw").fill(newPassword);
  await page.locator("#confirm").fill(newPassword);
  await submit(page, page.getByRole("button", { name: "비밀번호 변경" }), "/auth/password/reset");
  await login(page, actorEmail, "/app", newPassword);
  check("테스트 대기열의 비밀번호 재설정 링크로 변경 후 다시 로그인");
}

async function rotateAndLogoutInTwoTabs(actorPage, actor) {
  const context = actorPage.context();
  const jwt = new (backendRequire("@nestjs/jwt").JwtService)({ secret: accessSecret });
  const cookieNames = /^reading_musical_(refresh|csrf)$/;
  const legacyPath = "/api/v1/auth/refresh";
  const useLegacyCookiePath = async () => {
    const cookies = (await context.cookies()).filter(cookie => cookieNames.test(cookie.name));
    assert.equal(cookies.length, 2);
    await context.clearCookies({ name: cookieNames });
    await context.addCookies(cookies.map(cookie => ({ ...cookie, path: legacyPath })));
    return cookies.find(cookie => cookie.httpOnly).value;
  };
  const firstRefresh = await useLegacyCookiePath();
  const expired = jwt.sign({ sub: actor.id, email: actor.email }, { expiresIn: -1 });
  await actorPage.evaluate(token => localStorage.setItem("reading-musical.accessToken", token), expired);

  // 두 탭이 실제 API에 만료된 access token을 동시에 보내도록 첫 조회만 함께 출발시킨다.
  const secondTab = await context.newPage();
  secondTab.setDefaultTimeout(12000);
  secondTab.on("pageerror", error => pageErrors.push(error.name));
  const meEndpoint = apiBase + "/auth/me";
  const release = Promise.withResolvers();
  let expiredRequests = 0;
  let exchanges = 0;
  let refreshes = 0;
  const observeRefresh = request => {
    if (request.method() === "GET" && request.url() === apiBase + "/auth/refresh/csrf") exchanges += 1;
    if (request.method() === "POST" && request.url() === apiBase + "/auth/refresh") refreshes += 1;
  };
  const gate = async route => {
    if ((await route.request().allHeaders()).authorization === `Bearer ${expired}`) {
      if (++expiredRequests === 2) release.resolve();
      await release.promise;
    }
    await route.continue();
  };
  context.on("request", observeRefresh);
  await context.route(meEndpoint, gate);
  try {
    await Promise.all([actorPage.goto(webOrigin + "/app"), secondTab.goto(webOrigin + "/app")]);
    await Promise.all([actorPage, secondTab].map(tab => tab.getByRole("heading", { name: "내 공연", exact: true }).waitFor()));
    assert.equal(expiredRequests, 2);
    assert.equal(exchanges, 1);
    assert.equal(refreshes, 1);
    const migrated = (await context.cookies()).filter(cookie => cookieNames.test(cookie.name));
    assert.equal(migrated.length, 2);
    assert.ok(migrated.every(cookie => cookie.path === "/api/v1/auth"));
    assert.ok(migrated.find(cookie => cookie.httpOnly).value !== firstRefresh);
    assert.equal(await actorPage.evaluate(() => localStorage.getItem("reading-musical.refreshToken")), null);
  } finally {
    release.resolve();
    await context.unroute(meEndpoint, gate);
    context.off("request", observeRefresh);
  }
  check("모바일 두 탭에서 만료 access를 한 번만 갱신하고 구 쿠키 Path 교체");

  const oldPathRefresh = await useLegacyCookiePath();
  const sessionId = jwt.decode(oldPathRefresh).sid;
  await actorPage.getByRole("button", { name: "메뉴 열기", exact: true }).click();
  await actorPage.getByRole("button", { name: new RegExp(actor.name) }).click();
  await actorPage.getByRole("menuitem", { name: "로그아웃", exact: true }).click();
  await Promise.all([actorPage, secondTab].map(tab => tab.waitForURL(url => url.pathname === "/login")));
  assert.equal((await context.cookies()).filter(cookie => cookieNames.test(cookie.name)).length, 0);
  assert.equal((await prisma.authSession.findUniqueOrThrow({ where: { id: sessionId } })).revokedReason, "LOGOUT");
  await secondTab.close();
  check("모바일 메뉴에서 로그아웃하면 다른 탭도 로그인 화면으로 이동하고 서버 세션과 구 쿠키가 폐기됨");
}

async function checkAssistantKnowledge(page, adminToken, memberToken) {
  const endpoint = "/admin/assistant-settings";
  const conversations = "/admin/production-assistant/conversations";
  const settingsUrl = webOrigin + "/admin/system/assistant";
  const keyword = "인계회귀전용절차";
  const summaryV1 = "첫 리허설에는 읽을 대본과 물을 챙겨 주세요.";
  const summaryV2 = "첫 리허설에는 수정 대본과 연필, 물을 챙겨 주세요.";
  const questions = [keyword + " 안내를 알려 줘", keyword + " 안내를 다시 알려 줘", keyword + "의 사용 방법을 알려 줘"];
  const report = {
    status: "RUNNING", checkedAt: new Date().toISOString(),
    environment: "임시 PostgreSQL + 빌드된 API·worker·web / AI 공급자는 합성 HTTPS fixture",
    checks: [], layouts: [], controls: [], screenshots: [], errors: []
  };
  const errorsAtStart = pageErrors.length;
  let phase = "settings authorization";
  let memberPage;
  let conversationPath;
  let firstVersion;
  let secondVersion;
  const turnIds = [];
  const record = (name, detail = {}) => { report.checks.push({ name, status: "PASS", ...detail }); check(name); };
  async function screenshot(name) {
    await page.screenshot({ path: path.join(evidence, name), fullPage: true });
    report.screenshots.push(name);
  }
  async function closeAssistant() {
    const close = page.getByRole("button", { name: "AI 도우미 닫기", exact: true });
    if (await close.isVisible()) {
      const dialogs = [];
      const onDialog = dialog => { dialogs.push({ type: dialog.type(), message: dialog.message() }); void dialog.dismiss(); };
      page.on("dialog", onDialog);
      const before = await page.evaluate(() => ({ state: history.state, pathname: location.pathname, length: history.length,
        unsaved: document.body.innerText.includes("저장하지 않은 내용이 있어요.") }));
      await close.click();
      try { await close.waitFor({ state: "hidden" }); }
      catch (error) {
        const after = await page.evaluate(() => ({ state: history.state, pathname: location.pathname, length: history.length,
          unsaved: document.body.innerText.includes("저장하지 않은 내용이 있어요.") }));
        // Only synthetic per-page navigation state is recorded; credentials are never read.
        writeFileSync(path.join(evidence, "assistant-close-diagnostic.json"), JSON.stringify({ before, after, dialogs }, null, 2) + "\n");
        throw error;
      } finally { page.off("dialog", onDialog); }
    }
  }
  async function openAssistant() {
    await until(async () => {
      if (await page.locator("#production-assistant").isVisible()) return true;
      const opener = page.getByRole("button", { name: "AI 도우미 열기", exact: true }).first();
      if (await opener.isVisible()) await opener.click();
      return false;
    }, "assistant panel visibility", 12000);
    await page.getByLabel("운영 업무나 사용 방법 질문").waitFor();
  }
  async function layout(name) {
    const result = await page.evaluate(() => {
      const visible = selector => {
        const node = document.querySelector(selector);
        return node && node.getClientRects().length ? Math.max(0, node.scrollWidth - node.clientWidth) : null;
      };
      return {
        width: window.innerWidth, rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        documentOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        workspaceOverflow: visible("[data-workspace-viewport]"), chatOverflow: visible(".assistant-chat"),
        transcriptHeight: document.querySelector(".assistant-chat > .relative")?.getBoundingClientRect().height ?? null
      };
    });
    report.layouts.push({ name, ...result });
    if (name.includes("200%")) assert.ok(result.rootFontSize >= 32, name + " must use 200% root text size");
    if (name.includes("채팅")) assert.ok(result.transcriptHeight >= 100, name + " must leave room to read the answer");
    for (const key of ["documentOverflow", "workspaceOverflow", "chatOverflow"]) {
      assert.ok(result[key] === null || result[key] <= 1, name + " " + key + " must be zero");
    }
  }
  async function reachable(control, name) {
    await control.scrollIntoViewIfNeeded();
    const result = await control.evaluate(node => {
      const box = node.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 1, Math.max(0, box.x + box.width / 2));
      const y = Math.min(window.innerHeight - 1, Math.max(0, box.y + box.height / 2));
      const hit = document.elementFromPoint(x, y);
      return { width: box.width, height: box.height,
        inViewport: box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1,
        unobscured: hit === node || node.contains(hit) };
    });
    report.controls.push({ name, ...result });
    assert.ok(result.height >= 44 && result.width >= 44, name + " must provide a 44px control");
    assert.ok(result.inViewport && result.unobscured, name + " must remain reachable");
  }
  async function saveUiDraft() {
    const form = page.getByRole("form", { name: "도우미 운영 안내" });
    const [response] = await Promise.all([
      page.waitForResponse(value => value.url() === apiBase + endpoint && value.request().method() === "PUT"),
      form.getByRole("button", { name: "초안 저장", exact: true }).click()
    ]);
    assert.equal(response.status(), 200);
    const value = await response.json();
    await form.getByRole("status").filter({ hasText: "초안을 저장했어요" }).waitFor();
    return value;
  }
  async function publishUi(zoom = false) {
    const form = page.getByRole("form", { name: "도우미 운영 안내" });
    if (zoom) {
      await page.setViewportSize({ width: 320, height: 880 });
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    }
    await form.getByRole("button", { name: "안내서 게시", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "이 안내서를 도우미에 적용할까요?" });
    await dialog.waitFor();
    await reachable(dialog.getByRole("button", { name: "돌아가기", exact: true }), zoom ? "200% 게시 확인 돌아가기" : "게시 확인 돌아가기");
    const confirm = dialog.getByRole("button", { name: "안내서 게시", exact: true });
    await reachable(confirm, zoom ? "200% 게시 확인" : "게시 확인");
    if (zoom) {
      await layout("320px 200% 게시 확인");
      await screenshot("assistant-publish-zoom-320.png");
    }
    const [response] = await Promise.all([
      page.waitForResponse(value => value.url() === apiBase + endpoint + "/publish" && value.request().method() === "POST"),
      confirm.click()
    ]);
    assert.equal(response.status(), 200);
    const value = await response.json();
    await dialog.waitFor({ state: "hidden" });
    await form.getByRole("status").filter({ hasText: "안내서를 게시했어요" }).waitFor();
    return value;
  }
  async function askManual(question, summary, version) {
    const input = page.getByLabel("운영 업무나 사용 방법 질문");
    await input.fill(question);
    await reachable(input, "질문 입력 " + (report.layouts.at(-1)?.name ?? "운영 안내"));
    const send = page.getByRole("button", { name: "질문 보내기", exact: true });
    await reachable(send, "질문 보내기 " + (report.layouts.at(-1)?.name ?? "운영 안내"));
    const [response] = await Promise.all([
      page.waitForResponse(value => /\/conversations\/[^/]+\/turns$/.test(value.url()) && value.request().method() === "POST"),
      send.click()
    ]);
    assert.equal(response.status(), 202);
    const turn = await response.json();
    const currentPath = new URL(response.url()).pathname.replace("/api/v1", "").replace(/\/turns$/, "");
    if (conversationPath) assert.equal(currentPath, conversationPath); else conversationPath = currentPath;
    assert.equal(turn.status, "SUCCEEDED", "Published manual questions must complete without waiting for a model worker.");
    assert.equal(turn.answer.run, null);
    assert.equal(turn.answer.guidance.source.kind, "OPERATOR_MANUAL");
    assert.equal(turn.answer.guidance.source.version, version);
    assert.ok(turn.answer.answer.includes(summary));
    assert.ok(turn.answer.guidance.items.some(item => item.source?.kind === "OPERATOR_MANUAL" && item.source.version === version));
    turnIds.push(turn.id);
    const rendered = page.locator('article[aria-label="업무 대화"]').filter({ has: page.getByText(question, { exact: true }) });
    await rendered.getByText(summary, { exact: false }).first().waitFor();
    await rendered.getByText("게시한 운영 안내", { exact: true }).waitFor();
    await rendered.getByText(/프로그램·운영 사용 안내/).waitFor();
    return rendered;
  }
  mkdirSync(evidence, { recursive: true });
  check("운영 안내 인계 검증: 실제 격리 DB·API·worker·웹, AI 응답은 합성 fixture를 사용해요.");
  try {
    await api(endpoint, { expected: 401 });
    await api(endpoint, { token: memberToken, expected: 403 });
    const initial = await api(endpoint, { token: adminToken });
    assert.equal(initial.published, null);
    const article = {
      id: require("node:crypto").randomUUID(), title: "합성 검증 안내", keywords: [keyword], summary: summaryV1,
      steps: ["검증 준비표를 열어요."], path: "/admin/productions", production: false
    };
    const content = { organizationName: "격리 인계 검증", responseStyle: "guided", instructions: "한 번에 한 가지씩 안내해 주세요.", articles: [article] };
    for (const token of [undefined, memberToken]) {
      const expected = token ? 403 : 401;
      await api(endpoint, { token, method: "PUT", body: { revision: initial.revision, content }, expected });
      await api(endpoint + "/publish", { token, method: "POST", body: { revision: article.id }, expected });
    }
    record("운영 안내 조회·저장·게시의 익명 401·일반 회원 403");

    phase = "path and content validation";
    await api(endpoint, { token: adminToken, method: "PUT", expected: 400,
      body: { revision: initial.revision, content: { ...content, articles: [{ ...article, path: "/composition" }] } } });
    await api(endpoint, { token: adminToken, method: "PUT", expected: 422,
      body: { revision: initial.revision, content: { ...content, articles: [{ ...article, path: "https://example.test/outside" }] } } });
    await api(endpoint, { token: adminToken, method: "PUT", expected: 422,
      body: { revision: initial.revision, content: { ...content, articles: [{ ...article, steps: [] }] } } });
    assert.equal((await api(endpoint, { token: adminToken })).revision, initial.revision);
    record("잘못된 연결 화면 400·허용되지 않은 경로와 빈 안내 순서 422, 저장 상태 보존");

    phase = "concurrent draft writes";
    const attempts = await Promise.all(["합성 초안 A", "합성 초안 B"].map(async organizationName => {
      const response = await fetch(apiBase + endpoint, {
        method: "PUT", headers: { authorization: "Bearer " + adminToken, "content-type": "application/json" },
        body: JSON.stringify({ revision: initial.revision, content: { ...content, organizationName, articles: [] } }),
        signal: AbortSignal.timeout(10000)
      });
      return { status: response.status, value: await response.json() };
    }));
    assert.deepEqual(attempts.map(item => item.status).sort(), [200, 409]);
    const winning = attempts.find(item => item.status === 200).value;
    assert.equal(winning.published, null);
    await api(endpoint, { token: adminToken, method: "PUT", expected: 409, body: { revision: initial.revision, content } });
    record("같은 revision 동시 저장은 1건 성공·1건 충돌, 오래된 초안 저장 거절");

    phase = "browser draft authoring";
    await closeAssistant();
    await page.setViewportSize({ width: 390, height: 880 });
    await page.goto(settingsUrl);
    await page.getByRole("heading", { name: "도우미 안내·설정", exact: true }).waitFor();
    const form = page.getByRole("form", { name: "도우미 운영 안내" });
    await form.getByLabel("기관 이름", { exact: true }).fill("인계 검증 기관");
    await form.getByLabel("응답 방식", { exact: true }).selectOption("guided");
    await form.getByLabel("응대 참고사항", { exact: true }).fill("화면 이름을 그대로 쓰고, 지금 할 일부터 차근차근 안내해 주세요.");
    await form.getByRole("button", { name: "안내 추가", exact: true }).click();
    await form.getByLabel("제목 (필수)", { exact: true }).fill("첫 리허설 준비물");
    await form.getByLabel("이 안내를 찾을 말 (필수)", { exact: true }).fill(keyword);
    await form.getByLabel("먼저 알려 줄 내용 (필수)", { exact: true }).fill(summaryV1);
    await form.getByLabel("안내 순서 (필수)", { exact: true }).fill("인계 검증 준비표를 열어요.\n대본과 물을 확인해요.");
    await form.getByLabel("함께 열어 줄 화면", { exact: true }).selectOption({ label: "공연 관리" });
    const saved = await saveUiDraft();
    assert.equal(saved.published, null);
    assert.equal(saved.draft.articles[0].summary, summaryV1);
    await reachable(form.getByRole("button", { name: "안내서 게시", exact: true }), "390px 안내서 게시");
    await layout("390px 운영 안내 작성·초안 저장");
    await screenshot("assistant-settings-390.png");
    record("390px에서 운영 안내 작성·초안 저장, 게시 전 적용본 분리");

    phase = "first publish and immediate manual answer";
    const published = await publishUi();
    firstVersion = published.published.version;
    assert.equal(published.published.content.articles[0].summary, summaryV1);
    await api(endpoint + "/publish", { token: adminToken, method: "POST", expected: 409, body: { revision: saved.revision } });
    await openAssistant();
    const [created] = await Promise.all([
      page.waitForResponse(value => value.url() === apiBase + conversations && value.request().method() === "POST"),
      page.getByRole("button", { name: "새 대화", exact: true }).click()
    ]);
    assert.equal(created.status(), 201);
    const firstArticle = await askManual(questions[0], summaryV1, firstVersion);
    record("게시 확인 후 새 대화에서 운영 안내 즉답·출처·게시 버전 확인, 오래된 게시 거절");

    phase = "large text and responsive chat";
    const large = page.getByRole("button", { name: "큰 글씨", exact: true });
    assert.equal(await large.getAttribute("aria-pressed"), "true");
    const largeSize = await firstArticle.locator(".assistant-prose").first().evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize));
    await large.click();
    assert.equal(await large.getAttribute("aria-pressed"), "false");
    const normalSize = await firstArticle.locator(".assistant-prose").first().evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize));
    assert.ok(largeSize > normalSize, "큰 글씨 must increase answer text size.");
    await large.click();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 880 });
      await openAssistant();
      await page.getByLabel("운영 업무나 사용 방법 질문").fill("인계 검증용으로 작성 중인 질문이에요");
      await layout(width + "px 관리자 채팅");
      for (const name of ["새 대화", "큰 글씨", "질문 보내기"]) {
        await reachable(page.getByRole("button", { name, exact: true }), width + "px " + name);
      }
      if (width === 320) await screenshot("assistant-manual-mobile-320.png");
      if (width === 1440) await screenshot("assistant-manual-desktop-1440.png");
    }
    record("큰 글씨 전환, 320·390·1440px 가로 넘침 없음, 주요 채팅 버튼 44px·접근 가능");

    phase = "unpublished revision isolation";
    await closeAssistant();
    await page.setViewportSize({ width: 390, height: 880 });
    await page.goto(settingsUrl);
    await form.getByLabel("먼저 알려 줄 내용 (필수)", { exact: true }).fill(summaryV2);
    await form.getByLabel("안내 순서 (필수)", { exact: true }).fill("수정된 준비표를 열어요.\n수정 대본과 연필, 물을 확인해요.");
    const revised = await saveUiDraft();
    assert.equal(revised.draft.articles[0].summary, summaryV2);
    assert.equal(revised.published.version, firstVersion);
    assert.equal(revised.published.content.articles[0].summary, summaryV1);
    await openAssistant();
    const unchanged = await askManual(questions[1], summaryV1, firstVersion);
    assert.ok(!(await unchanged.textContent()).includes(summaryV2));
    record("게시 후 수정 초안 저장만으로는 도우미 적용 내용이 바뀌지 않음");

    phase = "200 percent publishing and chat";
    await closeAssistant();
    await page.goto(settingsUrl);
    await form.getByLabel("먼저 알려 줄 내용 (필수)", { exact: true }).waitFor();
    const republished = await publishUi(true);
    secondVersion = republished.published.version;
    assert.notEqual(secondVersion, firstVersion);
    await openAssistant();
    await layout("320px 200% 채팅");
    await askManual(questions[2], summaryV2, secondVersion);
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    record("320px·200% 글자 확대에서도 게시 확인·질문 입력·전송 접근 가능, 재게시 후 새 답변 반영");

    phase = "conversation ownership and persisted versions";
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: adminEmail }, select: { organizationId: true } });
    const colleague = await prisma.user.create({ data: {
      email: "handoff-reviewer@example.com", name: "인계 검증 보조 운영자", platformRole: "SUPER_ADMIN", profileType: "PLANNER",
      organizationId: admin.organizationId, passwordHash: await backendRequire("bcryptjs").hash(password, 10)
    } });
    const colleagueSession = await post("/auth/login", { email: colleague.email, password });
    await api(conversationPath, { token: colleagueSession.tokens.accessToken, expected: 404 });
    await api(conversationPath, { token: memberToken, expected: 403 });
    await page.reload();
    await openAssistant();
    assert.equal(await page.getByRole("button", { name: "큰 글씨", exact: true }).getAttribute("aria-pressed"), "true");
    const detail = await api(conversationPath, { token: adminToken });
    for (const [index, id] of turnIds.entries()) {
      const turn = detail.turns.find(item => item.id === id);
      assert.equal(turn?.status, "SUCCEEDED");
      assert.equal(turn.answer.guidance.source.version, index === 2 ? secondVersion : firstVersion);
      assert.ok(turn.answer.answer.includes(index === 2 ? summaryV2 : summaryV1));
      const rendered = page.locator('article[aria-label="업무 대화"]').filter({ has: page.getByText(questions[index], { exact: true }) });
      await rendered.getByText(index === 2 ? summaryV2 : summaryV1, { exact: false }).first().waitFor();
    }
    const restored = await api(endpoint, { token: adminToken });
    assert.equal(restored.published.version, secondVersion);
    assert.equal(restored.draft.articles[0].summary, summaryV2);
    record("타 운영자 대화 404·일반 회원 403, 새로고침 후 대화·이전 답변 버전·게시 설정·큰 글씨 보존");

    phase = "member assistant visibility";
    memberPage = await newPage(390);
    await login(memberPage, actorEmail, "/app");
    assert.equal(await memberPage.getByRole("button", { name: "AI 도우미 열기", exact: true }).count(), 0);
    await memberPage.goto(settingsUrl);
    await memberPage.waitForURL(url => url.pathname === "/app");
    assert.equal(await memberPage.getByRole("button", { name: "AI 도우미 열기", exact: true }).count(), 0);
    assert.equal(await memberPage.getByLabel("운영 업무나 사용 방법 질문").count(), 0);
    record("일반 회원에게 관리자 설정·AI 채팅 진입점과 입력창을 표시하지 않음");
    report.errors = pageErrors.slice(errorsAtStart).map(name => ({ kind: "pageerror", name }));
    assert.deepEqual(report.errors, []);
    report.status = "PASS";
    report.manualVersions = { firstPublished: firstVersion, republished: secondVersion, previousAnswersPreserved: true };
  } catch (error) {
    report.status = "FAIL";
    report.failedPhase = phase;
    report.errors = [...pageErrors.slice(errorsAtStart).map(name => ({ kind: "pageerror", name })), { kind: "test", name: error.name, phase }];
    throw error;
  } finally {
    // Evidence contains synthetic screen content and check metadata, never credentials or tokens.
    writeFileSync(path.join(evidence, "assistant-browser-verification.json"), JSON.stringify(report, null, 2) + "\n");
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; }).catch(() => {});
    if (memberPage) await memberPage.context().close();
  }
}

async function configureAiOnMobile(adminToken, memberToken) {
  const endpoint = "/admin/ai-connection";
  const secret = "synthetic-mvp-ai-key";
  const baseUrl = "https://mvp-model.example.test/v1";
  await api(endpoint, { expected: 401 });
  await api(endpoint, { token: memberToken, expected: 403 });
  await api(endpoint, { method: "PUT", token: adminToken, expected: 400,
    body: { revision: null, baseUrl: "https://127.0.0.1/v1", model: "mvp-model", apiKey: secret } });
  assert.equal((await api("/admin/system-health", { token: adminToken })).ai.configured, false);
  const page = await newPage(320);
  await login(page, adminEmail, "/admin");
  await page.getByRole("button", { name: "관리자 메뉴 열기" }).click();
  await page.getByRole("link", { name: "시스템 점검", exact: true }).click();
  await page.locator("#admin-main").getByRole("link", { name: "AI 연결 설정", exact: true }).click();
  await page.getByText("연결 정보 없음", { exact: true }).waitFor();
  const form = page.getByRole("form", { name: "AI 연결 정보" });
  await form.getByLabel("연결 주소 (필수)", { exact: true }).fill(baseUrl);
  await form.getByLabel("모델 ID (필수)", { exact: true }).fill("mvp-model");
  const keyField = form.locator("#ai-api-key");
  assert.equal(await keyField.getAttribute("type"), "password");
  await keyField.fill("invalid-mvp-key");
  await form.getByRole("button", { name: "연결 확인", exact: true }).click();
  await form.getByRole("alert").filter({ hasText: "API Key를 거부했습니다" }).waitFor();
  await keyField.fill(secret);
  await form.getByRole("button", { name: "연결 확인", exact: true }).click();
  await form.getByRole("status").filter({ hasText: "모델 응답과 업무 기능을 확인했어요" }).waitFor();
  await form.getByRole("list", { name: "모델 기능 점검 결과" }).waitFor();
  const save = form.getByRole("button", { name: "AI 설정 저장", exact: true });
  const [saved] = await Promise.all([
    page.waitForResponse(value => value.url() === apiBase + endpoint && value.request().method() === "PUT"),
    save.click()
  ]);
  assert.equal(saved.status(), 200);
  assert.ok(!(await saved.text()).includes(secret));
  await form.getByRole("status").filter({ hasText: "설정을 저장했어요" }).waitFor();
  assert.equal(await keyField.inputValue(), "");
  assert.ok((await save.boundingBox()).height >= 44);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  const row = await prisma.llmConfiguration.findUniqueOrThrow({ where: { id: "active" } });
  assert.match(row.encryptedApiKey, /^v1\./);
  assert.ok(!row.encryptedApiKey.includes(secret));
  const health = await api("/admin/system-health", { token: adminToken });
  assert.equal(health.ai.model, "mvp-model");
  assert.equal(health.ai.ok, true);
  await api(endpoint, { method: "PUT", token: adminToken, expected: 409,
    body: { revision: null, baseUrl, model: "stale-model", apiKey: secret } });

  await page.reload();
  await page.getByText("관리자 설정 사용 중", { exact: true }).waitFor();
  assert.equal(await keyField.inputValue(), "");
  await page.goto(webOrigin + "/admin/assistant");
  await page.waitForURL(url => url.pathname === "/admin");
  assert.equal(await page.getByRole("link", { name: "AI 도우미", exact: true }).count(), 0);
  await page.locator("#production-assistant").waitFor({ state: "visible" });
  const question = page.getByLabel("운영 업무나 사용 방법 질문");
  await question.fill("별빛극장이라는 공연 초안을 만들어줘");
  const [enqueued] = await Promise.all([
    page.waitForResponse(value => /\/conversations\/[^/]+\/turns$/.test(value.url()) && value.request().method() === "POST"),
    page.getByRole("button", { name: "질문 보내기", exact: true }).click()
  ]);
  assert.equal(enqueued.status(), 202);
  const initial = await enqueued.json();
  const conversationPath = new URL(enqueued.url()).pathname.replace("/api/v1", "").replace(/\/turns$/, "");
  let completed;
  await until(async () => {
    const detail = await api(conversationPath, { token: adminToken });
    completed = detail.turns.find(turn => turn.id === initial.id);
    if (completed?.status === "FAILED") throw new Error(completed.error);
    return completed?.status === "SUCCEEDED";
  }, "persisted assistant answer");
  assert.equal(completed.answer.run.model, "mvp-model");
  await page.getByRole("heading", { name: "AI 도우미 답변" }).waitFor();
  await page.getByRole("heading", { name: "새 공연 초안" }).waitFor();

  const assistantPath = apiBase + "/admin/production-assistant/conversations/*/turns";
  await page.route(assistantPath, route => route.request().method() === "POST"
    ? route.fulfill({
      status: 503,
      headers: { "access-control-allow-origin": webOrigin, "access-control-allow-credentials": "true" },
      json: { message: "테스트 연결 오류" }
    })
    : route.continue());
  try {
    const retry = "별빛극장 준비 상태를 알려 줘";
    await question.fill(retry);
    await page.getByRole("button", { name: "질문 보내기", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "테스트 연결 오류" }).waitFor();
    assert.equal(await question.inputValue(), retry);
    assert.ok(await page.getByRole("heading", { name: "새 공연 초안" }).isVisible());
    assert.ok(await page.getByText("별빛극장", { exact: true }).isVisible());
  } finally {
    await page.unroute(assistantPath);
  }

  await page.goto(webOrigin + "/admin/system/ai");
  await checkAssistantKnowledge(page, adminToken, memberToken);
  const { verifyScriptRegistration } = require("./script-registration-scenarios.cjs");
  await verifyScriptRegistration({ page, webOrigin, apiBase, prisma, adminToken, backendRequire, post, api });
  check("Word·PDF·TXT·Markdown 읽기, 원문 복원, 원자적 등록·재시도, 배경·음향 추천 확인");

  await page.goto(webOrigin + "/admin/system/ai");
  assert.equal(await page.getByRole("button", { name: "서버 기본 설정으로 되돌리기" }).count(), 0);
  // AI 연결은 관리자 설정만 쓴다. 저장한 설정이 없으면 서버 환경변수가 아니라 "연결 정보 없음"이 보여야 한다.
  await prisma.llmConfiguration.deleteMany();
  await page.reload();
  await page.getByText("연결 정보 없음", { exact: true }).waitFor();
  await page.close();
  check("320px 관리자 AI 설정에서 권한, 연결 성공·실패, 키 비노출·암호화, 재조회, 도우미 사용, 저장 설정이 없으면 연결 정보 없음 확인");
}

async function main() {
  await startIsolatedApp();
  const users = await usersFixture();
  browser = await chromium.launch({ headless: true });
  if (scriptOnly) {
    const page = await newPage(390);
    const adminToken = await login(page, adminEmail, "/admin");
    await api("/admin/ai-connection", { token: adminToken, method: "PUT",
      body: { revision: null, baseUrl: "https://mvp-model.example.test/v1", model: "mvp-model", apiKey: "synthetic-mvp-ai-key" } });
    const { verifyScriptRegistration } = require("./script-registration-scenarios.cjs");
    await verifyScriptRegistration({ page, webOrigin, apiBase, prisma, adminToken, backendRequire, post, api });
    assert.deepEqual(pageErrors, []);
    check("대본 등록·자료 연결 PASS");
    return;
  }
  const adminPage = await newPage(1365);
  const actorPage = await newPage(390);
  assert.equal((await api("/site/public")).ready.signup, false);
  await actorPage.goto(webOrigin + "/register");
  await actorPage.getByRole("heading", { name: "회원가입" }).waitFor();
  assert.ok(await actorPage.getByRole("button", { name: "가입하기", exact: true }).isDisabled());

  const adminToken = await login(adminPage, adminEmail, "/admin");
  await enableSignup(adminToken);
  const actorSession = await signup(actorPage);
  check("필수 문서 없을 때 가입 차단, 게시 후 이메일 인증·가입·세션 유지");

  await adminPage.goto(webOrigin + "/admin/productions?create=1");
  await adminPage.locator("#npTitle").fill(productionTitle);
  const production = await submit(adminPage, adminPage.getByRole("button", { name: "등록하고 대본 준비" }), "/productions");
  await recruitmentAndAttendance({ adminPage, actorPage }, users, production, adminToken, actorSession);
  await checkTeamCommunication(actorPage, users, production, adminToken, actorSession);
  await checkNarrowSchedule(actorPage, production, adminToken);
  await actorPage.goto(webOrigin + "/app/p/" + production.id + "/live");
  await actorPage.getByRole("heading", { name: "개인 연습", exact: true }).waitFor();
  check("모바일 개인 연습 직접 진입과 초기 탐색");
  await readScriptAndShowcase(actorPage, production, adminToken);
  await configureAiOnMobile(adminToken, actorSession.tokens.accessToken);
  await rotateAndLogoutInTwoTabs(actorPage, actorSession.user);
  await recoverAccount();
  await verifyHandoffSecurity({ api, post, prisma, apiBase, webOrigin, adminToken, memberToken: actorSession.tokens.accessToken,
    productionId: production.id, actorEmail, actorName, password, outbox, check, backendRequire, evidence });
  assert.deepEqual(pageErrors, []);
  check("PASS");
}

function cleanup() {
  return cleanupPromise ??= (async () => {
    try {
      if (browser) await browser.close();
      if (prisma) await prisma.$disconnect();
    } finally {
      for (const { child } of servers) child.kill("SIGTERM");
      try {
        await database.stop();
      } finally {
        if (sandbox) rmSync(sandbox, { recursive: true, force: true });
      }
    }
  })();
}

for (const [signal, exitCode] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.once(signal, () => {
    cleanup().catch(error => console.error("[mvp] cleanup:", error.message)).finally(() => process.exit(exitCode));
  });
}

main()
  .catch(async error => {
    if (browser) {
      mkdirSync(evidence, { recursive: true });
      let index = 0;
      for (const context of browser.contexts()) for (const page of context.pages()) {
        await page.screenshot({ path: path.join(evidence, `failure-${index++}.png`), fullPage: true }).catch(() => {});
      }
    }
    console.error("[mvp] FAIL:", error.message.replaceAll(password, "[test password]"));
    process.exitCode = 1;
  })
  .finally(cleanup)
  .catch(error => {
    console.error("[mvp] cleanup:", error.message);
    process.exitCode = 1;
  });
