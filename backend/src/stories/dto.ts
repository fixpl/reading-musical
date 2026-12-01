import { IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength, Min } from "class-validator";
import { PublicPerformanceQueryDto } from "../showcase/dto";

export class StoryDraftDto {
  @IsObject() draft!: Record<string, unknown>;
}
export class UpdateStoryDto extends StoryDraftDto {
  @IsInt() @Min(1) expectedRevision!: number;
}
export class StoryListQueryDto extends PublicPerformanceQueryDto {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsIn(["all", "draft", "published", "trash"]) status?: "all" | "draft" | "published" | "trash";
}
export class StoryVideoQueryDto {
  @IsString() @MaxLength(2048) url!: string;
}
