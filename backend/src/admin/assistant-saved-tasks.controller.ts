import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import { AssistantContextDto } from "./dto";

class SaveTaskDto extends AssistantContextDto {
  @IsString() @Length(1, 120) @Matches(/\S/)
  label!: string;
}

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@PlatformRoles("SUPER_ADMIN")
@Controller("admin/production-assistant/saved-tasks")
export class AssistantSavedTasksController {
  constructor(private readonly tasks: AssistantSavedTasksService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentUser() user: RequestUser) {
    return this.tasks.list(user.id);
  }

  @Put(":id")
  save(@Param("id", new ParseUUIDPipe()) id: string, @Body() dto: SaveTaskDto, @CurrentUser() user: RequestUser) {
    return this.tasks.save(user.id, id, dto);
  }

  @Delete(":id")
  complete(@Param("id", new ParseUUIDPipe()) id: string, @CurrentUser() user: RequestUser) {
    return this.tasks.complete(user.id, id);
  }
}
