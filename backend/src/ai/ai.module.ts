import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { LlmConfigService } from "./llm-config.service";

@Module({
  imports: [JwtModule.register({})],
  controllers: [AiController],
  providers: [AiService, LlmConfigService],
  exports: [LlmConfigService]
})
export class AiModule {}
