import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import type { ConfirmEmailChangeDto, RequestEmailChangeDto } from "./email-change.dto";
import { RegistrationEmailService } from "./registration-email.service";

const unavailable = () => new BadRequestException("사용할 수 없는 이메일이에요. 다른 주소를 입력해 주세요.");

/**
 * 로그인한 회원이 스스로 이메일을 바꾼다. 현재 비밀번호로 본인을 확인하고, 새 주소로 보낸 인증번호를 입력해야 바뀐다.
 * 바뀌면 모든 로그인 세션을 끊고 예전 주소로 변경 알림을 보낸다(도용 대비).
 */
@Injectable()
export class EmailChangeService {
  constructor(private readonly prisma: PrismaService, private readonly registrationEmail: RegistrationEmailService) {}

  async request(userId: string, dto: RequestEmailChangeDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, passwordHash: true, status: true } });
    if (user.status !== "ACTIVE" || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new BadRequestException("현재 비밀번호를 확인해 주세요.");
    }
    const email = dto.email.trim();
    if (email.toLowerCase() === user.email.toLowerCase()) throw new BadRequestException("지금 쓰는 이메일과 다른 주소를 입력해 주세요.");
    // 다른 회원이 쓰는 주소인지는 알려 주지 않고 같은 문구로 거절한다(주소 노출 방지).
    if (await this.prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, NOT: { id: user.id } }, select: { id: true } })) throw unavailable();
    return this.registrationEmail.requestForEmailChange(user.id, email, await this.registrationEmail.readiness());
  }

  async confirm(userId: string, dto: ConfirmEmailChangeDto) {
    const email = dto.email.trim();
    await this.registrationEmail.confirmForEmailChange(userId, { email, challengeId: dto.challengeId, code: dto.code });
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true, status: true } });
        if (user.status !== "ACTIVE") throw new ConflictException("계정 상태가 바뀌었어요. 다시 로그인해 주세요.");
        if (await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, NOT: { id: userId } }, select: { id: true } })) throw unavailable();
        await tx.user.update({ where: { id: userId }, data: { email } });
        await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "EMAIL_CHANGE" } });
        await tx.emailDelivery.create({ data: {
          userId, toEmail: user.email, subject: "[아트브릿지] 이메일 주소가 변경됐어요", templateKey: "auth.email_changed", status: "QUEUED",
          bodyText: `${user.name}님의 아트브릿지 계정 이메일이 ${maskEmail(email)}(으)로 변경됐어요.\n\n본인이 한 변경이 아니라면 바로 운영팀에 알려 주세요. 이 주소로는 더 이상 로그인할 수 없어요.`,
          metadata: { transactional: true, purpose: "email-change-notice" }
        } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw unavailable();
      throw error;
    }
    return { ok: true, email, reloginRequired: true };
  }
}

/** 알림 메일에 새 주소 전체를 싣지 않는다. */
export function maskEmail(value: string) {
  const [local, domain = ""] = value.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}
