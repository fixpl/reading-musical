import { Body, Controller, Header, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { RateLimit } from "../common/decorators/rate-limit.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RateLimitGuard } from "../common/guards/rate-limit.guard";
import type { RequestUser } from "../common/types/request-user";
import { ConfirmEmailChangeDto, RequestEmailChangeDto } from "./email-change.dto";
import { EmailChangeService } from "./email-change.service";

@ApiTags("users")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller("users/me/email")
export class EmailChangeController {
  constructor(private readonly emailChange: EmailChangeService) {}

  @Post("request") @HttpCode(200) @Header("Cache-Control", "no-store")
  @RateLimit({ name: "users.email.request", defaultLimit: 10, defaultWindowMs: 60_000, keyMode: "user-or-ip" })
  request(@CurrentUser() user: RequestUser, @Body() dto: RequestEmailChangeDto) { return this.emailChange.request(user.id, dto); }

  @Post("confirm") @HttpCode(200) @Header("Cache-Control", "no-store")
  @RateLimit({ name: "users.email.confirm", defaultLimit: 20, defaultWindowMs: 60_000, keyMode: "user-or-ip" })
  confirm(@CurrentUser() user: RequestUser, @Body() dto: ConfirmEmailChangeDto) { return this.emailChange.confirm(user.id, dto); }
}
