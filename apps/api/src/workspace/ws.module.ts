import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { MeetingsModule } from "../meetings/meetings.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { SubscriptionPlanConfig, SubscriptionPlanConfigSchema } from "../subscriptions/schemas/subscription-plan.schema";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { WsAccessService } from "./ws.access.service";
import { WsAdminService } from "./ws.admin.service";
import { WsAdminController, WsController } from "./ws.controller";
import { WsJobsService } from "./ws.jobs.service";
import { WsMailService } from "./ws.mail.service";
import { WsMailer } from "./ws.mailer";
import { WsMeetingsService } from "./ws.meetings.service";
import { WsRecordsService } from "./ws.records.service";
import { WS_SCHEMAS } from "./ws.schemas";
import { WsStore } from "./ws.store";

/**
 * Fockis Personal Workspace. Reuses: JWT auth and the global RbacGuard,
 * the existing subscription records and plan configuration
 * (SubscriptionsModule), the existing Fockis Meeting service (MeetingsModule),
 * the notification system, the Fockis email delivery settings and MongoDB as
 * the durable job store. WsAccessService is exported so other modules can
 * reuse the entitlement checks.
 */
@Module({
  imports: [MongooseModule.forFeature([...WS_SCHEMAS, { name: SubscriptionPlanConfig.name, schema: SubscriptionPlanConfigSchema }]), SubscriptionsModule, MeetingsModule, NotificationsModule],
  controllers: [WsController, WsAdminController],
  providers: [WsStore, WsAccessService, WsRecordsService, WsMailService, WsMailer, WsJobsService, WsMeetingsService, WsAdminService],
  exports: [WsAccessService],
})
export class PersonalWorkspaceModule {}
