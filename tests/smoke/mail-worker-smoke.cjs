#!/usr/bin/env node

const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const os = require("node:os");
const { createIsolatedPostgres } = require("./isolated-postgres.cjs");

const rootDir = path.resolve(__dirname, "../..");
const backendDir = path.join(rootDir, "backend");

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  const sandbox = mkdtempSync(path.join(os.tmpdir(), "artbridge-mail-"));
  const database = createIsolatedPostgres();
  try {
    const databaseUrl = await database.start(sandbox);
    await checkDelivery(sandbox, databaseUrl);
  } finally {
    try { await database.stop(); }
    finally { rmSync(sandbox, { recursive: true, force: true }); }
  }
}

async function checkDelivery(sandbox, databaseUrl) {
  const { PrismaClient } = require(path.join(backendDir, "node_modules/@prisma/client"));
  const { PrismaPg } = require(path.join(backendDir, "node_modules/@prisma/adapter-pg"));
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl })
  });

  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  try {
    const delivery = await prisma.emailDelivery.create({
      data: {
        toEmail: `qa-mail-worker-${stamp}@example.com`,
        subject: `QA mail worker ${stamp}`,
        bodyText: "Mail worker smoke verifies outbox delivery state transitions.",
        templateKey: "qa.mail_worker",
        status: "QUEUED",
        metadata: { smoke: true, stamp }
      },
      select: { id: true }
    });
    const deliveryId = delivery.id;

    execFileSync(process.execPath, [path.join(backendDir, "node_modules/@nestjs/cli/bin/nest.js"), "build"], {
      cwd: backendDir, env: { PATH: process.env.PATH }, timeout: 120000
    });
    execFileSync(process.execPath, [path.join(backendDir, "dist/src/mail/mail.worker.js"), "--once"], {
      cwd: sandbox,
      timeout: 30000,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "test",
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
        JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
        MAIL_TRANSPORT: "json"
      }
    });

    const updated = await prisma.emailDelivery.findUnique({ where: { id: deliveryId } });
    assert(updated, "mail worker smoke delivery disappeared");
    assert(updated.status === "SENT", `expected SENT, got ${updated.status}`);
    assert(updated.sentAt, "mail worker did not set sentAt");
    assert(updated.providerMessageId, "mail worker did not set providerMessageId");
    assert(updated.attempts === 1, `expected attempts=1, got ${updated.attempts}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          deliveryId,
          status: updated.status,
          attempts: updated.attempts,
          transport: "json"
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
