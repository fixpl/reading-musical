import { Body, Controller, Get, Header, HttpCode, Post, Put, UseGuards } from "@nestjs/common";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { RateLimit } from "../common/decorators/rate-limit.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RateLimitGuard } from "../common/guards/rate-limit.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import { MailConfigService } from "./mail-config.service";
import { MailSettingsDto } from "./mail-config.dto";

@Controller("admin/mail-settings")
@UseGuards(JwtAuthGuard, RolesGuard, RateLimitGuard)
@PlatformRoles("SUPER_ADMIN")
export class MailSettingsController {
  constructor(private readonly mailConfig: MailConfigService) {}

  @Get() @Header("Cache-Control", "no-store")
  describe() { return this.mailConfig.describe(); }

  @Put() @Header("Cache-Control", "no-store")
  @RateLimit({ name: "admin.mail-settings.save", defaultLimit: 10, defaultWindowMs: 60_000, keyMode: "user-or-ip" })
  save(@Body() dto: MailSettingsDto, @CurrentUser() user: RequestUser) { return this.mailConfig.save(dto, user.id); }

  @Post("test") @Header("Cache-Control", "no-store") @HttpCode(200)
  @RateLimit({ name: "admin.mail-settings.test", defaultLimit: 5, defaultWindowMs: 60_000, keyMode: "user-or-ip" })
  test(@Body() dto: MailSettingsDto, @CurrentUser() user: RequestUser) { return this.mailConfig.test(dto, user.email); }
}
