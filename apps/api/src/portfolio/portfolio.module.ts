import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { NotificationsModule } from "../notifications/notifications.module";
import { UploadsModule } from "../uploads/uploads.module";
import { PortfolioOwnerController, PortfolioPublicController } from "./portfolio.controller";
import { PortfolioFilesService } from "./portfolio-files.service";
import { PORTFOLIO_SCHEMAS } from "./portfolio.schemas";
import { PortfolioService } from "./portfolio.service";

/** Fockis Portfolio: private building, publishing, public pages and Explore. Messages, uploads and notifications are reused. */
@Module({
  imports: [MongooseModule.forFeature(PORTFOLIO_SCHEMAS), NotificationsModule, UploadsModule],
  controllers: [PortfolioOwnerController, PortfolioPublicController],
  providers: [PortfolioService, PortfolioFilesService],
  exports: [PortfolioService],
})
export class PortfolioModule {}
