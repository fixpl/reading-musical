const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const { readFileSync } = require("node:fs");

async function verifyScriptRegistration({ page, webOrigin, apiBase, prisma, adminToken, backendRequire, post, api }) {
  const fileText = ["# 1막", "## 장면 1: 현관",
    "배우: 문을 열기 전에 조명을 끄고 나서 세 걸음 걸어요.",
    "상대 배우가 고개를 끄덕이면 다음 동선으로 이동한 후 손에 든 가방을 놓고 잠시 기다립니다."].join("\n");
  const prod = await post("/productions", { title: "가상 파일 등록·자료 연결 검증" }, adminToken);
  const base = "/productions/" + prod.id;
  const state = async () => ({
    scripts: await prisma.script.count({ where: { productionId: prod.id, deletedAt: null } }),
    sections: await prisma.performanceSection.count({ where: { productionId: prod.id, deletedAt: null } })
  });
  console.log("[script-registration] opening file upload");
  const form = page.getByRole("region", { name: "대본 등록" });
  await page.goto(webOrigin + "/app/p/" + prod.id + "/composition");
  const ai = await api(base + "/ai/status", { token: adminToken });
  assert.equal(ai.available, true, "synthetic AI status: " + (ai.reason ?? ""));
  await form.getByText(/AI를 사용할 수 있어요/).waitFor();

  const zip = new (createRequire(backendRequire.resolve("mammoth"))("jszip"))();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    fileText.split("\n").map(line => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join("") + '</w:body></w:document>');
  const docx = await zip.generateAsync({ type: "nodebuffer" });

  async function upload(name, mimeType, buffer) {
    const input = form.locator('input[type="file"]').first();
    await input.setInputFiles({ name, mimeType, buffer });
    await form.getByText(name, { exact: true }).waitFor();
  }
  await upload("가상 대본.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx);
  await form.getByText("장면 1: 현관", { exact: true }).waitFor();
  await upload("가상 대본.txt", "text/plain", Buffer.from(fileText));
  await upload("가상 대본.md", "text/markdown", Buffer.from(fileText));

  function pdf(withText) {
    const stream = withText ? "BT /F1 12 Tf 40 200 Td (Act 1 dialogue for synthetic rehearsal) Tj ET" : "0 0 m 20 20 l S";
    const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
    let content = "%PDF-1.4\n"; const offsets = [];
    objects.forEach((object, index) => { offsets.push(content.length); content += (index + 1) + " 0 obj\n" + object + "\nendobj\n"; });
    return Buffer.from(content + "xref\n0 6\n0000000000 65535 f \n" + offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + content.length + "\n%%EOF\n");
  }
  await upload("가상 텍스트.pdf", "application/pdf", pdf(true));
  await form.locator('input[type="file"]').first().setInputFiles({ name: "가상 스캔.pdf", mimeType: "application/pdf", buffer: pdf(false) });
  await form.getByRole("alert").filter({ hasText: "OCR" }).waitFor();
  await upload("가상 대본.md", "text/markdown", Buffer.from(fileText));
  await form.getByRole("button", { name: "AI로 장면 초안 만들기" }).click();
  await form.getByRole("button", { name: "검토한 초안 반영하기" }).waitFor();
  await form.getByText("대본·큐 미리보기", { exact: false }).first().click();
  await form.getByText("배우 · 문을 열기 전에 조명을 끄고 나서 세 걸음 걸어요.", { exact: true }).waitFor();
  assert.deepEqual(await state(), { scripts: 0, sections: 0 });

  console.log("[script-registration] extraction and original-line preview passed");
  const endpoint = base + "/ai/cue-draft/apply";
  await post(base + "/composition/sections", { title: "임시로 가득 찬 공연", kind: "ACT", expectedRevision: 0, durationMs: 86400000 }, adminToken);
  const button = form.getByRole("button", { name: "검토한 초안 반영하기" });
  await button.click();
  await form.getByRole("button", { name: "최신 구성 불러오기" }).click();
  await form.getByRole("button", { name: "같은 초안 다시 반영" }).click();
  await form.getByRole("alert").filter({ hasText: "24시간" }).waitFor();
  assert.deepEqual(await state(), { scripts: 0, sections: 1 });
  const cap = await prisma.performanceSection.findFirstOrThrow({ where: { productionId: prod.id } });
  await api(base + "/composition/sections/" + cap.id, { method: "PATCH", token: adminToken, body: { expectedRevision: 1, durationMs: 1000 } });
  await button.click();
  await form.getByRole("button", { name: "최신 구성 불러오기" }).click();
  const [apply] = await Promise.all([page.waitForRequest(req => req.url() === apiBase + endpoint && req.method() === "POST"),
    form.getByRole("button", { name: "같은 초안 다시 반영" }).click()]);
  await form.getByText("대본과 장면을 등록했어요", { exact: true }).waitFor();
  const final = await state();
  assert.equal(final.scripts, 1);
  assert.ok(final.sections > 1);
  const body = apply.postDataJSON();
  const replay = await post(endpoint, body, adminToken);
  const newId = await post(endpoint, { ...body, registrationId: randomUUID() }, adminToken);
  assert.equal(newId.scriptId, replay.scriptId);
  assert.deepEqual(await state(), final);
  const preview = form.getByRole("link", { name: "장면·자료로 미리보기" });
  const previewHref = await preview.getAttribute("href");
  assert.match(previewHref, /\/live\?section=/);

  console.log("[script-registration] rollback, conflict recovery and idempotent replay passed");
  await form.getByRole("button", { name: "영상·음향 연결 (선택)" }).click();
  const media = page.getByRole("region", { name: "장면 영상·음향 연결" });
  const wav = Buffer.alloc(44 + 1600);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(1600, 40);
  const videoFixture = process.env.ARTBRIDGE_SMOKE_MP4;
  const background = videoFixture
    ? { name: "선택할자료.mp4", mimeType: "video/mp4", buffer: readFileSync(videoFixture) }
    : { name: "선택할자료.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOX8AAAAASUVORK5CYII=", "base64") };
  await media.locator('input[type="file"]').first().setInputFiles([
    background,
    { name: "자동추천요청.wav", mimeType: "audio/wav", buffer: wav }
  ]);
  const backdrop = media.getByRole("combobox", { name: background.name + " 연결할 장면" });
  const sound = media.getByRole("combobox", { name: "자동추천요청.wav 연결할 장면" });
  const chosen = replay.ids[1];
  await backdrop.selectOption(chosen);
  await page.route("**/ai/match-media", route => {
    if (route.request().method() !== "POST") return route.continue();
    assert.deepEqual(route.request().postDataJSON().fileNames, ["자동추천요청.wav"]);
    return route.fulfill({ status: 201, headers: { "access-control-allow-origin": webOrigin, "access-control-allow-credentials": "true" }, json: { matches: [{ file: "자동추천요청.wav", sectionId: chosen, reason: "가상 추천" }] } });
  });
  await media.getByRole("button", { name: "AI로 미배정 자료 추천" }).click();
  await media.getByText("AI 추천 이유 · 가상 추천").waitFor();
  assert.equal(await backdrop.inputValue(), chosen);
  assert.equal(await sound.inputValue(), chosen);
  await media.getByRole("button", { name: "2개 올리고 연결" }).click();
  await media.getByText("✓ 연결한 자료를 저장했어요").waitFor();
  assert.deepEqual((await prisma.performanceMedia.findMany({ where: { sectionId: chosen }, select: { slot: true } })).map(item => item.slot).sort(), ["BACKGROUND", "MUSIC"]);
  await page.unroute("**/ai/match-media");
  console.log("[script-registration] " + (videoFixture ? "MP4" : "PNG") + " background and WAV audio persisted separately");
  await page.goto(new URL(previewHref, webOrigin).href);
  await page.getByRole("heading", { name: "개인 연습" }).waitFor();
  await page.getByText("장면 배치에 맞춰 재생해요.", { exact: false }).waitFor();
  await page.locator("summary").filter({ hasText: "배역 · 장면 · 담당 큐" }).click();
  assert.equal(await page.getByRole("combobox", { name: "장면 · 반복 구간" }).inputValue(), chosen);
  console.log("[script-registration] scene preview reuses the selected scene in personal rehearsal");

  const offline = await post("/productions", { title: "가상 AI 미연결 대본" }, adminToken);
  await page.route("**/ai/status", route => route.fulfill({ status: 200, headers: { "access-control-allow-origin": webOrigin, "access-control-allow-credentials": "true" }, json: { available: false, reason: "가상 AI 미연결" } }));
  await page.goto(webOrigin + "/app/p/" + offline.id + "/composition");
  await upload("가상 대본.md", "text/markdown", Buffer.from(fileText));
  await form.getByText(/가상 AI 미연결/).waitFor();
  assert.ok(await form.getByRole("button", { name: "AI로 장면 초안 만들기" }).isDisabled());
  await form.getByRole("button", { name: "AI 없이 제목 기준으로 나누기" }).click();
  assert.equal(await page.getByRole("textbox", { name: "전체 대본" }).inputValue(), fileText);
  await page.getByRole("button", { name: "나눠 보기" }).click();
  await page.getByText("검수할 구간 2개").waitFor();
  await page.unroute("**/ai/status");
  console.log("[script-registration] fallback preserves text and generates reviewable outline without AI");
}

module.exports = { verifyScriptRegistration };
