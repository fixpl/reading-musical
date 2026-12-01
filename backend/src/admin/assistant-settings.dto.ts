import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsObject, IsString, IsUUID, Matches, MaxLength, ValidateIf, ValidateNested } from "class-validator";

export const ASSISTANT_ADMIN_PATHS = [
  "/admin", "/admin/productions", "/admin/members", "/admin/inquiries", "/admin/stories",
  "/admin/settings", "/admin/faq", "/admin/support", "/admin/system",
  "/admin/system/ai", "/admin/system/assistant"
] as const;

export const ASSISTANT_PRODUCTION_PATHS = [
  "", "/composition", "/script", "/live", "/cuesheet", "/schedule", "/board", "/checklist",
  "/manage/members", "/manage/casting", "/manage/recruitment", "/manage/planning", "/manage/settings"
] as const;

export class AssistantArticleDto {
  @IsUUID("4")
  id!: string;

  @IsString() @MaxLength(100) @Matches(/\S/)
  title!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12)
  @IsString({ each: true }) @MaxLength(40, { each: true }) @Matches(/\S/, { each: true })
  keywords!: string[];

  @IsString() @MaxLength(500) @Matches(/\S/)
  summary!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12)
  @IsString({ each: true }) @MaxLength(500, { each: true }) @Matches(/\S/, { each: true })
  steps!: string[];

  @IsString() @IsIn([...ASSISTANT_ADMIN_PATHS, ...ASSISTANT_PRODUCTION_PATHS])
  path!: string;

  @IsBoolean()
  production!: boolean;
}

export class AssistantSettingsContentDto {
  @IsString() @MaxLength(80)
  organizationName!: string;

  @IsIn(["guided", "concise"])
  responseStyle!: "guided" | "concise";

  @IsString() @MaxLength(2000)
  instructions!: string;

  @IsArray() @ArrayMaxSize(24) @ValidateNested({ each: true }) @Type(() => AssistantArticleDto)
  articles!: AssistantArticleDto[];
}

export class SaveAssistantSettingsDto {
  @ValidateIf((_object, value) => value !== null) @IsUUID("4")
  revision!: string | null;

  @IsObject() @ValidateNested() @Type(() => AssistantSettingsContentDto)
  content!: AssistantSettingsContentDto;
}

export class PublishAssistantSettingsDto {
  @IsUUID("4")
  revision!: string;
}
