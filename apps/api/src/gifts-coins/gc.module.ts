import { Module, OnModuleInit } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { EarningsModule } from "../earnings/earnings.module";
import { GiftsModule } from "../gifts/gifts.module";
import { GiftsService } from "../gifts/gifts.service";
import { NotificationsModule } from "../notifications/notifications.module";
import { UploadsModule } from "../uploads/uploads.module";
import { WalletModule } from "../wallet/wallet.module";
import { GcAdminService } from "./gc-admin.service";
import { GcSendService } from "./gc-send.service";
import { CoinWebhookController, GiftsCoinsAdminController, GiftsCoinsController, GiftsCoinsMediaController, LegacyGiftSendController } from "./gc.controller";
import { GC_SCHEMAS } from "./gc.schemas";
import { GcService } from "./gc.service";

/**
 * Fockis Gifts & Coins: one permission hierarchy, one wallet and one
 * earnings ledger for every feature, plus the Admin Center controls.
 * Reuses WalletModule (coins, Stripe purchases), EarningsModule (creator
 * earnings, Stripe Connect payouts) and GiftsModule (catalog, live animations).
 */
@Module({
  imports: [MongooseModule.forFeature(GC_SCHEMAS), WalletModule, EarningsModule, GiftsModule, NotificationsModule, UploadsModule],
  controllers: [GiftsCoinsController, GiftsCoinsMediaController, LegacyGiftSendController, CoinWebhookController, GiftsCoinsAdminController],
  providers: [GcService, GcSendService, GcAdminService],
  exports: [GcService, GcSendService],
})
export class GiftsCoinsModule implements OnModuleInit {
  constructor(
    private readonly gifts: GiftsService,
    private readonly sender: GcSendService,
  ) {}

  /** Any server-side caller of GiftsService.sendGift goes through the secured path. */
  onModuleInit() {
    this.gifts.setSendHandler((senderId, input) => this.sender.send(senderId, input as never));
  }
}
