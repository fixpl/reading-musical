import { Type } from "class-transformer";
import { IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from "class-validator";
import { AssistantContextDto } from "./dto";

export class CreateAssistantConversationDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) @Matches(/\S/)
  title?: string;
}

export class RenameAssistantConversationDto {
  @IsString() @MinLength(1) @MaxLength(120) @Matches(/\S/)
  title!: string;
}

export class AssistantConversationQueryDto {
  @IsOptional() @IsUUID()
  cursor?: string;
}

export class AssistantConversationTurnsQueryDto {
  @IsOptional() @IsUUID()
  before?: string;
}

export class CreateAssistantConversationTurnDto {
  @IsUUID()
  clientRequestId!: string;

  @IsString() @MinLength(2) @MaxLength(1000) @Matches(/\S/)
  question!: string;

  @IsObject() @ValidateNested() @Type(() => AssistantContextDto)
  context!: AssistantContextDto;

  @IsOptional() @IsUUID()
  eventId?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  previousRequest?: string;
}
