import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { InquiryRetentionService } from "./inquiry-retention.service";
import { inquiryRetentionCutoff } from "./inquiry-retention";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  try {
    const retention = app.get(InquiryRetentionService);
    const cutoff = inquiryRetentionCutoff();
    const apply = process.argv.includes("--apply");
    let deleted = 0;
    let deletedDeliveries = 0;
    if (apply) {
      for (let batch = 0; batch < 20; batch += 1) {
        const result = await retention.purgeExpiredBatch(cutoff);
        deleted += result.deleted;
        deletedDeliveries += result.deletedDeliveries;
        if (!result.deleted) break;
      }
    }
    const remaining = await retention.countExpired(cutoff);
    console.log(JSON.stringify({ event: "inquiry_retention", apply, deleted, deletedDeliveries, remaining }));
  } finally {
    await app.close();
  }
}

bootstrap().catch(() => {
  console.error("INQUIRY_RETENTION_FAILED: 서버 설정과 DB 연결 상태를 확인해 주세요.");
  process.exitCode = 1;
});
