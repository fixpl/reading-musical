import { AdminUserEmailService } from "./admin-user-email.service";
import { AssistantConversationsController } from "./assistant-conversations.controller";
import { AssistantConversationsService } from "./assistant-conversations.service";
import { AssistantWorkDraftsController } from "./assistant-work-drafts.controller";
import { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import { AssistantSavedTasksController } from "./assistant-saved-tasks.controller";
import { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import { AssistantWorkReadService } from "./assistant-work-read.service";
import { InquiriesModule } from "../inquiries/inquiries.module";
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { RolesGuard } from "../common/guards/roles.guard";
import { MailModule } from "../mail/mail.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ScheduleModule } from "../schedule/schedule.module";
import { AiModule } from "../ai/ai.module";
import { AdminController, OrgController } from "./admin.controller";
import { AdminOpsService } from "./admin-ops.service";
import { AdminService } from "./admin.service";
import { AssistantScheduleService } from "./assistant-schedule.service";
import { ProductionAssistantService } from "./production-assistant.service";
import { AssistantSettingsController } from "./assistant-settings.controller";
import { AssistantSettingsService } from "./assistant-settings.service";

@Module({
  imports: [InquiriesModule, PrismaModule, JwtModule.register({}), NotificationsModule, MailModule, ScheduleModule, AiModule],
  controllers: [AssistantSettingsController, AssistantConversationsController, AssistantWorkDraftsController, AssistantSavedTasksController, AdminController, OrgController],
  providers: [AssistantSettingsService, AssistantConversationsService, AssistantSavedTasksService, AssistantWorkReadService, AssistantWorkDraftsService, AdminService, AdminUserEmailService, AdminOpsService, AssistantScheduleService, ProductionAssistantService, RolesGuard]
})
export class AdminModule {}
