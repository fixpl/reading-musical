import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsString, IsUUID, Matches, MaxLength } from "class-validator";

export class RequestEmailChangeDto {
  @ApiProperty({ description: "새 이메일 주소" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ description: "현재 비밀번호(본인 확인)", writeOnly: true })
  @IsString()
  @MaxLength(200)
  password!: string;
}

export class ConfirmEmailChangeDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsUUID()
  challengeId!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d{6}$/, { message: "인증번호 6자리를 입력해 주세요" })
  code!: string;
}
