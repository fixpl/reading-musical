const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { existsSync, mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { createRequire } = require("node:module");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { createIsolatedPostgres } = require("./isolated-postgres.cjs");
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
const servers = [];
const pageErrors = [];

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
  await page.getByLabel("공연 지원").getByRole("link", { name: "참여할 공연 찾기" }).waitFor();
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
  await actorPage.getByLabel("공연 지원").getByRole("link", { name: "참여할 공연 찾기" }).click();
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
  await dialog.getByText("추가할 팀원이 없어요.", { exact: false }).waitFor();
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
    await actorPage.getByRole("button", { name: /새 공지가 올라왔어요.*무대 리허설 확인/ }).click();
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
  await actorPage.getByRole("button", { name: "공연 메뉴 열기" }).click();
  await actorPage.getByRole("button", { name: new RegExp(actor.name) }).click();
  await actorPage.getByRole("menuitem", { name: "로그아웃", exact: true }).click();
  await Promise.all([actorPage, secondTab].map(tab => tab.waitForURL(url => url.pathname === "/login")));
  assert.equal((await context.cookies()).filter(cookie => cookieNames.test(cookie.name)).length, 0);
  assert.equal((await prisma.authSession.findUniqueOrThrow({ where: { id: sessionId } })).revokedReason, "LOGOUT");
  await secondTab.close();
  check("모바일 메뉴에서 로그아웃하면 다른 탭도 로그인 화면으로 이동하고 서버 세션과 구 쿠키가 폐기됨");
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
  await page.getByRole("link", { name: "AI 연결 설정", exact: true }).click();
  await page.getByText("연결 정보 없음", { exact: true }).waitFor();
  const form = page.getByRole("form", { name: "OpenAI 호환 API" });
  await form.getByLabel("Base URL", { exact: true }).fill(baseUrl);
  await form.getByLabel("모델 ID", { exact: true }).fill("mvp-model");
  const keyField = form.getByLabel("API Key", { exact: true });
  assert.equal(await keyField.getAttribute("type"), "password");
  await keyField.fill("invalid-mvp-key");
  await form.getByRole("button", { name: "연결 확인", exact: true }).click();
  await form.getByRole("alert").filter({ hasText: "API Key를 거부했습니다" }).waitFor();
  await keyField.fill(secret);
  await form.getByRole("button", { name: "연결 확인", exact: true }).click();
  await form.getByRole("status").filter({ hasText: "입력한 모델이 응답했어요" }).waitFor();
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
  const question = page.getByLabel("확인할 공연 업무");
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
  await page.getByRole("button", { name: "환경변수 설정으로 되돌리기" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "설정 되돌리기" }).click();
  await page.getByText("연결 정보 없음", { exact: true }).waitFor();
  assert.equal(await prisma.llmConfiguration.count(), 0);
  await page.close();
  check("320px 관리자 AI 설정에서 권한, 연결 성공·실패, 키 비노출·암호화, 재조회, 도우미 사용, 설정 복구 확인");
}

async function main() {
  await startIsolatedApp();
  const users = await usersFixture();
  browser = await chromium.launch({ headless: true });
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
  await readScriptAndShowcase(actorPage, production, adminToken);
  await configureAiOnMobile(adminToken, actorSession.tokens.accessToken);
  await rotateAndLogoutInTwoTabs(actorPage, actorSession.user);
  await recoverAccount();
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
  .catch(error => {
    console.error("[mvp] FAIL:", error.message.replaceAll(password, "[test password]"));
    process.exitCode = 1;
  })
  .finally(cleanup)
  .catch(error => {
    console.error("[mvp] cleanup:", error.message);
    process.exitCode = 1;
  });
