import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { setTimeout as sleep } from "node:timers/promises";
import { AppModule } from "../app.module";
import { AssistantConversationsService } from "./assistant-conversations.service";

const logger = new Logger("AssistantWorker");

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn", "log"] });
  const conversations = app.get(AssistantConversationsService);
  const abort = new AbortController();
  const once = process.argv.includes("--once");
  const stop = () => abort.abort();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  async function consume() {
    while (!abort.signal.aborted) {
      try {
        const processed = await conversations.processNext(abort.signal);
        if (once) return;
        if (processed) continue;
      } catch {
        logger.error("ASSISTANT_WORKER_BATCH_FAILED: retrying the database queue.");
        if (once) { process.exitCode = 1; return; }
      }
      try { await sleep(1500, undefined, { signal: abort.signal }); }
      catch { if (!abort.signal.aborted) throw new Error("Assistant worker timer interrupted"); }
    }
  }
  try {
    await Promise.all([consume(), consume()]);
  } finally {
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
    await app.close();
  }
}

bootstrap().catch(() => {
  logger.error("ASSISTANT_WORKER_STARTUP_FAILED: check validated server configuration.");
  process.exitCode = 1;
});
