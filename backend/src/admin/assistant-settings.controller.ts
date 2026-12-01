import { Body, Controller, Get, Header, HttpCode, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import { PublishAssistantSettingsDto, SaveAssistantSettingsDto } from "./assistant-settings.dto";
import { AssistantSettingsService } from "./assistant-settings.service";

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@PlatformRoles("SUPER_ADMIN")
@Controller("admin/assistant-settings")
export class AssistantSettingsController {
  constructor(private readonly settings: AssistantSettingsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  get(@CurrentUser() user: RequestUser) {
    return this.settings.getSettings(user);
  }

  @Put()
  @Header("Cache-Control", "no-store")
  save(@Body() dto: SaveAssistantSettingsDto, @CurrentUser() user: RequestUser) {
    return this.settings.save(dto, user);
  }

  @Post("publish")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  publish(@Body() dto: PublishAssistantSettingsDto, @CurrentUser() user: RequestUser) {
    return this.settings.publish(dto, user);
  }
}
