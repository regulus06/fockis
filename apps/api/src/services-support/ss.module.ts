import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { RegistrationMailer } from "../events/registrations/registration-mailer";
import { NotificationsModule } from "../notifications/notifications.module";
import { SupportAttachmentsService } from "../support/services/support-attachments.service";
import { UploadsModule } from "../uploads/uploads.module";
import { SsAdminController, SsPublicController } from "./ss.controller";
import { SsAdminService } from "./ss-admin.service";
import { SsCasesService } from "./ss-cases.service";
import { SsPublicService } from "./ss-public.service";
import { SS_SCHEMAS } from "./ss.schemas";
import { SsStore } from "./ss.store";

/**
 * Official Fockis Services & Support Center (platform scope, Fockis LLC).
 * Independent from organization / business / school support. Reuses the
 * Help & Support private file storage, Help Center FAQs and articles, the
 * notification system, the Fockis mail settings and the Admin Center RBAC.
 */
@Module({
  imports: [MongooseModule.forFeature(SS_SCHEMAS), NotificationsModule, UploadsModule],
  controllers: [SsPublicController, SsAdminController],
  providers: [SsStore, SsCasesService, SsPublicService, SsAdminService, SupportAttachmentsService, RegistrationMailer],
})
export class ServicesSupportModule {}
