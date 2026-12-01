import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { LlmConfigService } from "./llm-config.service";
import { PromptConfigService } from "./prompt-config.service";

import { ScriptsModule } from "../scripts/scripts.module";

@Module({
  imports: [JwtModule.register({}), ScriptsModule],
  controllers: [AiController],
  providers: [AiService, LlmConfigService, PromptConfigService],
  exports: [LlmConfigService, PromptConfigService]
})
export class AiModule {}
