import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { NotificationsModule } from "../notifications/notifications.module";
import { UploadsModule } from "../uploads/uploads.module";
import { PortfolioAdminController, PortfolioOwnerController, PortfolioPublicController, PortfolioSavedController } from "./portfolio.controller";
import { PortfolioAdminService } from "./portfolio-admin.service";
import { PortfolioFilesService } from "./portfolio-files.service";
import { PORTFOLIO_SCHEMAS } from "./portfolio.schemas";
import { PortfolioService } from "./portfolio.service";

/** Fockis Portfolio: private building, publishing, public pages and Explore. Messages, uploads and notifications are reused. */
@Module({
  imports: [MongooseModule.forFeature(PORTFOLIO_SCHEMAS), NotificationsModule, UploadsModule],
  controllers: [PortfolioOwnerController, PortfolioPublicController, PortfolioSavedController, PortfolioAdminController],
  providers: [PortfolioService, PortfolioFilesService, PortfolioAdminService],
  exports: [PortfolioService],
})
export class PortfolioModule {}
