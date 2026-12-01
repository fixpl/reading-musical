import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Put, Query, Res, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { PublicPerformanceQueryDto, ShowcaseRevisionDto } from "../showcase/dto";
import { StoryDraftDto, StoryListQueryDto, StoryVideoQueryDto, UpdateStoryDto } from "./dto";
import { StoriesService } from "./stories.service";

@ApiTags("admin/stories")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@PlatformRoles("SUPER_ADMIN")
@Controller("admin/stories")
export class AdminStoriesController {
  constructor(private readonly stories: StoriesService) {}
  @Get() @Header("Cache-Control", "private, no-store")
  list(@Query() query: StoryListQueryDto) { return this.stories.adminList(query); }
  @Get("youtube")
  video(@Query() query: StoryVideoQueryDto) { return this.stories.videoInfo(query.url); }
  @Get(":id") @Header("Cache-Control", "private, no-store")
  detail(@Param("id", ParseUUIDPipe) id: string) { return this.stories.adminDetail(id); }
  @Post()
  create(@Body() data: StoryDraftDto) { return this.stories.create(data.draft); }
  @Put(":id")
  save(@Param("id", ParseUUIDPipe) id: string, @Body() data: UpdateStoryDto) { return this.stories.save(id, data.expectedRevision, data.draft); }
  @Post(":id/publish")
  publish(@Param("id", ParseUUIDPipe) id: string, @Body() data: ShowcaseRevisionDto) { return this.stories.transition(id, data.expectedRevision, "publish"); }
  @Post(":id/unpublish")
  unpublish(@Param("id", ParseUUIDPipe) id: string, @Body() data: ShowcaseRevisionDto) { return this.stories.transition(id, data.expectedRevision, "unpublish"); }
  @Post(":id/trash")
  trash(@Param("id", ParseUUIDPipe) id: string, @Body() data: ShowcaseRevisionDto) { return this.stories.transition(id, data.expectedRevision, "trash"); }
  @Post(":id/restore")
  restore(@Param("id", ParseUUIDPipe) id: string, @Body() data: ShowcaseRevisionDto) { return this.stories.transition(id, data.expectedRevision, "restore"); }
}

@ApiTags("public/stories")
@Controller("public/stories")
export class PublicStoriesController {
  constructor(private readonly stories: StoriesService) {}
  @Get() @Header("Cache-Control", "no-store")
  list(@Query() query: PublicPerformanceQueryDto) { return this.stories.publicList(query.limit, query.offset); }
  @Get(":id") @Header("Cache-Control", "no-store")
  detail(@Param("id", ParseUUIDPipe) id: string) { return this.stories.publicDetail(id); }
  @Get(":id/images/:assetId") @Header("Cache-Control", "no-store")
  async image(@Param("id", ParseUUIDPipe) id: string, @Param("assetId", ParseUUIDPipe) assetId: string, @Res() res: Response) {
    const image = await this.stories.publicImage(id, assetId);
    res.setHeader("Content-Type", image.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.end(image.body);
  }
}
