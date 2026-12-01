import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AssetsModule } from "../assets/assets.module";
import { RolesGuard } from "../common/guards/roles.guard";
import { MailModule } from "../mail/mail.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ScriptsController } from "./scripts.controller";
import { ScriptsService } from "./scripts.service";
import { CompositionController } from "./composition.controller";
import { CompositionService } from "./composition.service";
import { RehearsalController } from "./rehearsal.controller";
import { RehearsalService } from "./rehearsal.service";
import { SectionSyncService } from "./section-sync.service";

@Module({
  imports: [PrismaModule, JwtModule.register({}), AssetsModule, NotificationsModule, MailModule],
  controllers: [ScriptsController, CompositionController, RehearsalController],
  providers: [ScriptsService, CompositionService, RehearsalService, SectionSyncService, RolesGuard],
  exports: [CompositionService]
})
export class ScriptsModule {}
