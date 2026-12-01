const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { randomBytes, randomUUID } = require("node:crypto");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");

const exec = promisify(execFile);
const backend = path.resolve(__dirname, "../../backend");

async function docker(args, timeout = 120000) {
  const { stdout } = await exec("docker", args, { timeout });
  return stdout.trim();
}

function createIsolatedPostgres() {
  const container = "artbridge-qa-" + randomUUID();
  let started = false;
  return {
    async start(sandbox) {
      const endpoint = (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST)
        || await docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
      assert.match(endpoint, /^(unix|npipe):\/\//, "QA requires a local Docker socket");
      const password = randomBytes(18).toString("hex");
      await docker(["run", "--detach", "--rm", "--name", container, "-p", "127.0.0.1::5432",
        "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_USER=mvp", "-e", "POSTGRES_DB=artbridge_mvp",
        "-e", "POSTGRES_PASSWORD=" + password, "postgres:16"]);
      started = true;
      const endpointPort = await docker(["port", container, "5432/tcp"]);
      assert.match(endpointPort, /^127\.0\.0\.1:\d+$/, "The test database must bind to loopback");
      const deadline = Date.now() + 30000;
      while (true) {
        try {
          await docker(["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "mvp", "-d", "artbridge_mvp"], 2000);
          break;
        } catch (error) {
          if (Date.now() >= deadline) throw error;
          await delay(200);
        }
      }
      const url = "postgresql://mvp:" + password + "@" + endpointPort + "/artbridge_mvp?schema=public";
      await exec(process.execPath, [path.join(backend, "node_modules/prisma/build/index.js"), "migrate", "deploy",
        "--config", path.join(backend, "prisma.config.ts")], {
        cwd: sandbox, env: { PATH: process.env.PATH, DATABASE_URL: url }, timeout: 120000
      });
      return url;
    },
    async stop() {
      if (started) {
        await docker(["stop", "-t", "5", container], 15000);
        started = false;
      }
    }
  };
}

module.exports = { createIsolatedPostgres };
