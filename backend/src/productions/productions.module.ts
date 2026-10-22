import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { RolesGuard } from "../common/guards/roles.guard";
import { MailModule } from "../mail/mail.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { InvitationsController, ProductionsController } from "./productions.controller";
import { ProductionsService } from "./productions.service";
import { ProductionDeletionImpactController } from "./deletion-impact.controller";
import { ActiveInvitationProductionGuard, NoRunningReadingGuard } from "./production-availability.guard";

@Module({
  imports: [JwtModule.register({}), MailModule, NotificationsModule],
  controllers: [ProductionsController, InvitationsController, ProductionDeletionImpactController],
  providers: [ProductionsService, RolesGuard, ActiveInvitationProductionGuard, NoRunningReadingGuard],
  exports: [ProductionsService]
})
export class ProductionsModule {}
