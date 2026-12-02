import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsString, IsUUID, Matches, MaxLength, ValidateIf } from "class-validator";

/** `no-reply@example.com` 또는 `아트브릿지 <no-reply@example.com>` 형태. */
export const SENDER_PATTERN = /^(?:[^<>\r\n"]{1,80}<[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+>|[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+)$/u;

export class MailSettingsDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsUUID("4")
  revision!: string | null;

  @ApiProperty({ description: "보내는 사람. 예: 아트브릿지 <no-reply@example.com>" })
  @IsString()
  @MaxLength(200)
  @Matches(SENDER_PATTERN, { message: "보내는 주소는 no-reply@example.com 또는 이름 <no-reply@example.com> 형식으로 입력해 주세요." })
  fromEmail!: string;

  @ApiPropertyOptional({ description: "답장을 받을 주소(선택)" })
  @ValidateIf((_object, value) => value !== undefined && value !== "")
  @IsString()
  @MaxLength(200)
  @Matches(SENDER_PATTERN, { message: "답장 받을 주소 형식을 확인해 주세요." })
  replyTo?: string;

  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((_object, value) => value !== undefined && value !== "")
  @IsString()
  @MaxLength(512)
  @Matches(/^re_[A-Za-z0-9_\-]{16,}$/, { message: "Resend API Key는 re_로 시작하는 값이에요. 공백 없이 그대로 붙여 넣어 주세요." })
  apiKey?: string;
}
