import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { MailService } from "./mail.service";
import { JwtModule } from "@nestjs/jwt";
import { RolesGuard } from "../common/guards/roles.guard";
import { MailStatusController } from "./mail-status.controller";
import { MailConfigService } from "./mail-config.service";
import { MailSettingsController } from "./mail-settings.controller";

@Module({
  imports: [ConfigModule, JwtModule.register({})],
  controllers: [MailStatusController, MailSettingsController],
  providers: [MailService, MailConfigService, RolesGuard],
  exports: [MailService, MailConfigService]
})
export class MailModule {}
