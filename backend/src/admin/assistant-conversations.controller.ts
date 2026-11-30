import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { RateLimit } from "../common/decorators/rate-limit.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RateLimitGuard } from "../common/guards/rate-limit.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import { AssistantConversationQueryDto, AssistantConversationTurnsQueryDto, CreateAssistantConversationDto, CreateAssistantConversationTurnDto, RenameAssistantConversationDto } from "./assistant-conversations.dto";
import { AssistantConversationsService } from "./assistant-conversations.service";

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@PlatformRoles("SUPER_ADMIN")
@Controller("admin/production-assistant/conversations")
export class AssistantConversationsController {
  constructor(private readonly conversations: AssistantConversationsService) {}

  @Header("Cache-Control", "no-store")
  @Get()
  list(@Query() query: AssistantConversationQueryDto, @CurrentUser() user: RequestUser) {
    return this.conversations.list(user, query.cursor);
  }

  @Header("Cache-Control", "no-store")
  @Post()
  create(@Body() dto: CreateAssistantConversationDto, @CurrentUser() user: RequestUser) {
    return this.conversations.create(user, dto.title);
  }

  @Header("Cache-Control", "no-store")
  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string, @Query() query: AssistantConversationTurnsQueryDto, @CurrentUser() user: RequestUser) {
    return this.conversations.detail(id, user, query.before);
  }

  @Header("Cache-Control", "no-store")
  @Patch(":id")
  rename(@Param("id", ParseUUIDPipe) id: string, @Body() dto: RenameAssistantConversationDto, @CurrentUser() user: RequestUser) {
    return this.conversations.rename(id, dto.title, user);
  }

  @Header("Cache-Control", "no-store")
  @Delete(":id")
  remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.conversations.remove(id, user);
  }

  @Header("Cache-Control", "no-store")
  @Post(":id/turns")
  @HttpCode(202)
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: "admin.production-assistant.conversation", defaultLimit: 10, defaultWindowMs: 60_000, keyMode: "user-or-ip" })
  enqueue(@Param("id", ParseUUIDPipe) id: string, @Body() dto: CreateAssistantConversationTurnDto, @CurrentUser() user: RequestUser) {
    return this.conversations.enqueue(id, dto, user);
  }

  @Header("Cache-Control", "no-store")
  @Post(":id/turns/:turnId/cancel")
  @HttpCode(200)
  cancel(@Param("id", ParseUUIDPipe) id: string, @Param("turnId", ParseUUIDPipe) turnId: string, @CurrentUser() user: RequestUser) {
    return this.conversations.cancel(id, turnId, user);
  }
}
