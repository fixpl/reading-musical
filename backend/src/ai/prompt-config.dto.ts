import { ApiProperty } from "@nestjs/swagger";
import { IsString, IsUUID, MaxLength, ValidateIf } from "class-validator";

export class PromptRevisionDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsUUID("4")
  revision!: string | null;
}

export class SavePromptDto extends PromptRevisionDto {
  @ApiProperty()
  @IsString()
  @MaxLength(5_000)
  content!: string;
}
