import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import { AssistantWorkRevisionDto, CreateAssistantWorkDto, PreviewAssistantWorkDto, UpdateAssistantWorkDto } from "./assistant-work-drafts.dto";
import { AssistantWorkDraftsService } from "./assistant-work-drafts.service";

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@PlatformRoles("SUPER_ADMIN")
@Controller("admin/production-assistant/work-drafts")
export class AssistantWorkDraftsController {
  constructor(private readonly drafts: AssistantWorkDraftsService) {}

  @Post("preview")
  @Header("Cache-Control", "no-store")
  preview(@Body() dto: PreviewAssistantWorkDto, @CurrentUser() user: RequestUser) {
    return this.drafts.preview(dto.kind, dto.targetId, user);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentUser() user: RequestUser) { return this.drafts.list(user); }

  @Get("by-request/:clientRequestId")
  @Header("Cache-Control", "no-store")
  byRequest(@Param("clientRequestId", ParseUUIDPipe) clientRequestId: string, @CurrentUser() user: RequestUser) {
    return this.drafts.byRequest(clientRequestId, user);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@Param("id") id: string, @CurrentUser() user: RequestUser) { return this.drafts.get(id, user); }

  @Post()
  create(@Body() dto: CreateAssistantWorkDto, @CurrentUser() user: RequestUser) { return this.drafts.create(dto, user); }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateAssistantWorkDto, @CurrentUser() user: RequestUser) {
    return this.drafts.update(id, dto, user);
  }

  @Delete(":id")
  discard(@Param("id") id: string, @Query() dto: AssistantWorkRevisionDto, @CurrentUser() user: RequestUser) {
    return this.drafts.discard(id, dto.revision, user);
  }

  @Post(":id/confirm")
  confirm(@Param("id") id: string, @Body() dto: AssistantWorkRevisionDto, @CurrentUser() user: RequestUser) {
    return this.drafts.confirm(id, dto.revision, user);
  }
}
