import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { maskEmail } from "../common/email-mask";
import type { RequestUser } from "../common/types/request-user";
import { PrismaService } from "../prisma/prisma.service";
import type { AdminChangeUserEmailDto } from "./admin-email-change.dto";

/**
 * 운영자가 회원의 로그인 이메일을 대신 바꾼다. 비밀번호나 예전 이메일을 잃어 스스로 바꿀 수 없는 회원을 위한 마지막 수단이다.
 * 본인 확인은 운영자 책임이라 방법과 사유를 필수로 받아 활동 기록에 남기고, 두 주소 모두에 알린다.
 * 계정은 사용자 ID로 연결돼 있어 이메일을 바꿔도 공연 참여·배역·일정 기록은 그대로다.
 */
@Injectable()
export class AdminUserEmailService {
  constructor(private readonly prisma: PrismaService) {}

  async change(userId: string, dto: AdminChangeUserEmailDto, actor: RequestUser) {
    if (userId === actor.id) throw new BadRequestException("본인 이메일은 내 정보 화면에서 인증번호로 바꿔 주세요.");
    const email = dto.email.trim();
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
        const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, organizationId: true } });
        if (!target) throw new NotFoundException("회원을 찾을 수 없어요");
        if (target.email.toLowerCase() === email.toLowerCase()) throw new BadRequestException("지금 쓰는 이메일과 다른 주소를 입력해 주세요.");
        if (await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, NOT: { id: userId } }, select: { id: true } })) {
          throw new BadRequestException("이미 다른 회원이 쓰는 이메일이에요.");
        }
        await tx.user.update({ where: { id: userId }, data: { email } });
        await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "ADMIN_EMAIL_CHANGE" } });
        // 예전 주소로 온 공연 초대는 새 이메일로 받을 수 없어 운영자에게 알린다.
        const pendingInvitations = await tx.invitation.count({ where: { email: { equals: target.email, mode: "insensitive" }, status: "PENDING", expiresAt: { gt: new Date() } } });
        const notice = (toEmail: string, subject: string, bodyText: string) => tx.emailDelivery.create({ data: {
          userId, toEmail, subject, bodyText, templateKey: "auth.email_changed", status: "QUEUED", metadata: { transactional: true, purpose: "admin-email-change-notice" }
        } });
        await notice(target.email, "[아트브릿지] 이메일 주소가 변경됐어요",
          `${target.name}님의 아트브릿지 계정 이메일이 운영팀에 의해 ${maskEmail(email)}(으)로 변경됐어요.\n\n본인이 요청한 변경이 아니라면 바로 운영팀에 알려 주세요. 이 주소로는 더 이상 로그인할 수 없어요.`);
        await notice(email, "[아트브릿지] 이 이메일로 계정이 변경됐어요",
          `${target.name}님의 아트브릿지 계정 이메일이 이 주소로 변경됐어요.\n\n이제 이 이메일로 로그인해 주세요. 비밀번호는 그대로예요. 비밀번호가 기억나지 않으면 로그인 화면의 비밀번호 찾기를 이용해 주세요.\n본인이 요청하지 않았다면 운영팀에 알려 주세요.`);
        await tx.activityLog.create({ data: {
          actorId: actor.id, action: "admin.user.email.change", entity: "User", entityId: userId,
          organizationId: target.organizationId ?? undefined, reason: dto.reason.trim(),
          beforeJson: { email: maskEmail(target.email) } as Prisma.InputJsonValue, afterJson: { email: maskEmail(email) } as Prisma.InputJsonValue
        } });
        return { ok: true, pendingInvitations };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new BadRequestException("이미 다른 회원이 쓰는 이메일이에요.");
      throw error;
    }
  }
}
