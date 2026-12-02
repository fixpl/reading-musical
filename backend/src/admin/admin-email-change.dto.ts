import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";

export class AdminChangeUserEmailDto {
  @ApiProperty({ description: "새 이메일 주소" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ description: "본인 확인 방법과 변경 사유(활동 기록에 남습니다)" })
  @IsString()
  @MinLength(5, { message: "본인 확인 방법과 변경 사유를 5자 이상 적어 주세요." })
  @MaxLength(200)
  reason!: string;
}
