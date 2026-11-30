import { Type } from "class-transformer";
import { IsEnum, IsInt, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from "class-validator";
import { AssistantWorkKind } from "@prisma/client";

export class PreviewAssistantWorkDto {
  @IsEnum(AssistantWorkKind) kind!: AssistantWorkKind;
  @IsString() @MinLength(1) @MaxLength(200) targetId!: string;
}

export class CreateAssistantWorkDto extends PreviewAssistantWorkDto {
  @IsUUID() clientRequestId!: string;
  @Matches(/^[a-f0-9]{64}$/) previewKey!: string;
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}

export class AssistantWorkRevisionDto {
  @Type(() => Number) @IsInt() @Min(1) revision!: number;
}

export class UpdateAssistantWorkDto extends AssistantWorkRevisionDto {
  @Matches(/^[a-f0-9]{64}$/) previewKey!: string;
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}
