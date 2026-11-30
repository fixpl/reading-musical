import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsString, IsUUID, Matches, MaxLength, ValidateIf } from "class-validator";

export class LlmConfigRevisionDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsUUID("4")
  revision!: string | null;
}

export class LlmConfigDto extends LlmConfigRevisionDto {
  @ApiProperty()
  @IsString()
  @MaxLength(512)
  baseUrl!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s\u0000-\u001f\u007f]+$/u, { message: "모델 ID에는 공백이나 제어 문자를 넣을 수 없습니다." })
  model!: string;

  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(2048)
  @Matches(/^[!-~]+$/, { message: "API Key에 공백이나 지원하지 않는 문자가 있습니다." })
  apiKey?: string;
}
