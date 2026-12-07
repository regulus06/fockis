import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { MongooseModule } from "@nestjs/mongoose";

import { AuthModule } from "../auth/auth.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { FamilyAccessInterceptor } from "./family-access.interceptor";
import { FamilyController } from "./family.controller";
import { FAMILY_SCHEMAS } from "./family.schemas";
import { FamilyService } from "./family.service";

/**
 * Family & Parental Management: guardian setup, teen invitations,
 * restrictions (enforced on every API call), requests and approvals.
 * AccountSecurityService comes from the global platform-security module.
 */
@Module({
  imports: [MongooseModule.forFeature(FAMILY_SCHEMAS), NotificationsModule, AuthModule],
  controllers: [FamilyController],
  providers: [FamilyService, { provide: APP_INTERCEPTOR, useClass: FamilyAccessInterceptor }],
  exports: [FamilyService],
})
export class FamilyModule {}
