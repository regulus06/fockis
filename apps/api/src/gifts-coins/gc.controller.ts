import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, HttpStatus, InternalServerErrorException, Logger, Param, Patch, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import type { Model } from "mongoose";
import { memoryStorage } from "multer";
import Stripe from "stripe";

import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Permission } from "../admin/rbac/permissions.enum";
import { Permissions } from "../admin/rbac/permissions.decorator";
import { RbacGuard } from "../admin/rbac/rbac.guard";
import { actorId, type Actor } from "../reports/utils/actor";
import { FEATURES, type ContentType, type FeatureKey, type Lean } from "./gc.rules";
import { GC_MODELS } from "./gc.schemas";
import { GcAdminService } from "./gc-admin.service";
import { GcSendService } from "./gc-send.service";
import { GcService, type Target } from "./gc.service";

const P = Permission;
const actorOf = (req: Request): Actor => ((req as any).user ?? {}) as Actor;
const me = (req: Request) => {
  const id = actorId(actorOf(req));
  if (!id) throw new ForbiddenException("Sign in first.");
  return id;
};
const feature = (v: unknown): FeatureKey | null => ((FEATURES as readonly string[]).includes(String(v)) ? (v as FeatureKey) : null);
const target = (q: Lean): Target => ({
  recipientId: q.recipientId ? String(q.recipientId) : null,
  feature: feature(q.feature),
  content: q.contentType && q.contentId ? { type: String(q.contentType) as ContentType, id: String(q.contentId).slice(0, 80) } : null,
});

/* ======================================================================== people */

@Controller("gifts-coins")
@UseGuards(JwtAuthGuard)
export class GiftsCoinsController {
  constructor(
    private readonly gc: GcService,
    private readonly sender: GcSendService,
  ) {}

  /** Settings page: preferences, wallet summary for the period, catalog preview. */
  @Get("me")
  summary(@Req() req: Request, @Query("days") days?: string) {
    return this.gc.summary(me(req), Number(days) || 30);
  }

  @Put("me/prefs")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  save(@Req() req: Request, @Body() body: Lean) {
    return this.gc.savePrefs(me(req), body);
  }

  @Post("me/block-sender")
  block(@Req() req: Request, @Body() body: Lean) {
    return this.gc.blockSender(me(req), String(body?.senderId ?? ""), body?.block !== false);
  }

  @Get("catalog")
  async catalog(@Req() req: Request, @Query("feature") f?: string) {
    const u = await this.gc.userFacts(me(req));
    return { gifts: await this.gc.catalog(feature(f), u?.country ?? ""), categories: await this.gc.categoryList() };
  }

  /** Should a gift button be shown here? (The send endpoint checks everything again.) */
  @Get("eligibility")
  eligibility(@Req() req: Request, @Query() q: Lean) {
    return this.gc.eligibility(me(req), target(q));
  }

  @Post("eligibility/batch")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async batch(@Req() req: Request, @Body() body: Lean) {
    const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 50);
    const id = me(req);
    return { results: await Promise.all(items.map((i: Lean) => this.gc.eligibility(id, target(i ?? {})))) };
  }

  @Get("content-pref")
  async contentPref(@Req() req: Request, @Query("type") type: string, @Query("id") id: string) {
    const r = await this.gc.resolve({ content: { type: type as ContentType, id } });
    if (r.content?.ownerId !== me(req)) throw new ForbiddenException("Only the owner can see this setting.");
    return { mode: await this.gc.contentPref(type, String(r.content.id)) };
  }

  @Put("content-pref")
  setContentPref(@Req() req: Request, @Body() body: Lean) {
    return this.gc.setContentPref(me(req), String(body?.type ?? ""), String(body?.id ?? ""), String(body?.mode ?? "default"));
  }

  @Post("send")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(@Req() req: Request, @Body() body: Lean) {
    return this.sender.send(me(req), {
      recipientId: body?.recipientId ? String(body.recipientId) : undefined,
      giftId: String(body?.giftId ?? ""),
      quantity: body?.quantity,
      contentType: body?.contentType ? String(body.contentType) : undefined,
      contentId: body?.contentId ? String(body.contentId) : undefined,
      feature: body?.feature ? String(body.feature) : undefined,
      idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
      confirmHighValue: body?.confirmHighValue === true,
    });
  }

  @Get("history")
  history(@Req() req: Request, @Query() q: Lean) {
    return this.gc.history(me(req), q);
  }

  @Get("wallet-history")
  walletHistory(@Req() req: Request, @Query() q: Lean) {
    return this.gc.walletHistory(me(req), q);
  }
}

/** Gift illustrations (stored privately; redirected to a short-lived link). */
@Controller("gifts-coins/media")
export class GiftsCoinsMediaController {
  constructor(private readonly admin: GcAdminService) {}

  @Get(":name")
  async media(@Param("name") name: string, @Res() res: Response) {
    const url = await this.admin.mediaUrl(name);
    res.setHeader("Cache-Control", "public, max-age=1800");
    res.redirect(302, url);
  }
}

/**
 * The existing POST /gifts/send, now secured: the sender is the signed-in
 * person, never a value from the request body. Existing app screens keep
 * working with the same request shape.
 */
@Controller("gifts")
@UseGuards(JwtAuthGuard)
export class LegacyGiftSendController {
  constructor(private readonly sender: GcSendService) {}

  @Post("send")
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(@Req() req: Request, @Body() body: Lean) {
    const id = me(req);
    if (body?.senderId && String(body.senderId) !== id) throw new ForbiddenException("You can only send gifts from your own account.");
    return this.sender.send(id, {
      recipientId: body?.receiverId ? String(body.receiverId) : undefined,
      giftId: String(body?.giftId ?? ""),
      quantity: body?.quantity,
      contentType: body?.postId ? "post" : body?.liveId ? "live" : undefined,
      contentId: body?.postId ? String(body.postId) : body?.liveId ? String(body.liveId) : undefined,
      feature: body?.postId || body?.liveId ? undefined : "profile",
      idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
      confirmHighValue: body?.confirmHighValue === true,
    });
  }
}

/* ======================================================================== Stripe */

/**
 * Stripe webhook for coin purchases: credits coins even if the browser closes
 * before confirming. Same idempotent credit as the browser path.
 * Configure STRIPE_COINS_WEBHOOK_SECRET (falls back to STRIPE_WEBHOOK_SECRET).
 */
@Controller("wallet/webhooks")
export class CoinWebhookController {
  private readonly logger = new Logger("CoinWebhook");

  constructor(
    private readonly gc: GcService,
    @InjectModel(GC_MODELS.webhook) private readonly events: Model<any>,
  ) {}

  @Post("stripe")
  @HttpCode(HttpStatus.OK)
  async stripe(@Req() req: RawBodyRequest<Request>, @Headers("stripe-signature") signature?: string) {
    const secret = process.env.STRIPE_COINS_WEBHOOK_SECRET?.trim() || process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) throw new InternalServerErrorException("Coin webhook is not configured.");
    if (!signature || !req.rawBody?.length) throw new BadRequestException("Missing signature.");
    let event: Stripe.Event;
    try {
      event = this.gc.wallet.stripeClient.webhooks.constructEvent(req.rawBody, signature, secret);
    } catch {
      throw new BadRequestException("Invalid Stripe webhook signature.");
    }
    try {
      await this.events.create({ eventId: event.id, type: event.type });
    } catch (e: any) {
      if (e?.code === 11000) {
        const prior = (await this.events.findOne({ eventId: event.id }).lean()) as Lean | null;
        if (prior?.status !== "failed") return { received: true };
        await this.events.updateOne({ eventId: event.id }, { $set: { status: "processing" } });
      } else throw e;
    }
    try {
      if (event.type === "payment_intent.succeeded") {
        const pi = event.data.object as Stripe.PaymentIntent;
        if (pi.metadata?.type === "coin_purchase") await this.gc.wallet.creditCoinPurchase(pi);
      } else if (event.type === "charge.dispute.created" || event.type === "charge.refunded") {
        const obj = event.data.object as Stripe.Dispute | Stripe.Charge;
        const piId = typeof obj.payment_intent === "string" ? obj.payment_intent : obj.payment_intent?.id;
        if (piId) {
          const pi = await this.gc.wallet.stripeClient.paymentIntents.retrieve(piId);
          if (pi.metadata?.type === "coin_purchase") {
            // Flagged for review; coins and earnings are only adjusted through an approved, audited correction.
            await this.gc.flag(event.type === "charge.refunded" ? "refund" : "chargeback", String(pi.metadata.userId ?? ""), `PAY-${piId.slice(-8).toUpperCase()}`, { event: event.type, amount: pi.amount });
          }
        }
      }
      await this.events.updateOne({ eventId: event.id }, { $set: { status: "done" } });
    } catch (e) {
      this.logger.error(`Coin webhook ${event.id} failed: ${String(e)}`);
      await this.events.updateOne({ eventId: event.id }, { $set: { status: "failed", error: String(e).slice(0, 300) } });
      throw new InternalServerErrorException("Webhook processing failed.");
    }
    return { received: true };
  }
}

/* ======================================================================== Admin Center */

@Controller("admin/gifts-coins")
@UseGuards(JwtAuthGuard, RbacGuard)
export class GiftsCoinsAdminController {
  constructor(private readonly admin: GcAdminService) {}

  /** Which Gifts & Coins permissions the signed-in staff member has. */
  @Get("me")
  me(@Req() req: Request) {
    return this.admin.me(actorOf(req));
  }

  @Get("overview")
  @Permissions(P.GIFTS_VIEW)
  overview(@Query("days") days?: string) {
    return this.admin.overview(Number(days) || 30);
  }

  @Get("settings")
  @Permissions(P.GIFTS_VIEW)
  settings() {
    return this.admin.getConfig();
  }

  @Put("settings")
  @Permissions(P.GIFTS_SETTINGS_MANAGE)
  saveSettings(@Req() req: Request, @Body() body: Lean) {
    return this.admin.setConfig(actorOf(req), body);
  }

  @Get("features")
  @Permissions(P.GIFTS_VIEW)
  features() {
    return this.admin.featureList();
  }

  @Put("features/:key")
  @Permissions(P.GIFTS_FEATURES_MANAGE)
  setFeature(@Req() req: Request, @Param("key") key: string, @Body() body: Lean) {
    return this.admin.setFeature(actorOf(req), key, body);
  }

  @Get("categories")
  @Permissions(P.GIFTS_VIEW)
  categories() {
    return this.admin.categoryList();
  }

  @Post("categories")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  createCategory(@Req() req: Request, @Body() body: Lean) {
    return this.admin.saveCategory(actorOf(req), null, body);
  }

  @Patch("categories/:key")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  updateCategory(@Req() req: Request, @Param("key") key: string, @Body() body: Lean) {
    return this.admin.saveCategory(actorOf(req), key, body);
  }

  @Get("gifts")
  @Permissions(P.GIFTS_VIEW)
  gifts(@Query() q: Lean) {
    return this.admin.giftList(q);
  }

  @Post("gifts")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  createGift(@Req() req: Request, @Body() body: Lean) {
    return this.admin.createGift(actorOf(req), body);
  }

  @Patch("gifts/:id")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  updateGift(@Req() req: Request, @Param("id") id: string, @Body() body: Lean) {
    return this.admin.updateGift(actorOf(req), id, body);
  }

  @Post("gifts/reorder")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  reorder(@Req() req: Request, @Body() body: Lean) {
    return this.admin.reorderGifts(actorOf(req), body?.ids);
  }

  @Post("gifts/:id/image")
  @Permissions(P.GIFTS_CATALOG_MANAGE)
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }))
  image(@Req() req: Request, @Param("id") id: string, @UploadedFile() file: Express.Multer.File) {
    const origin = `${req.protocol}://${req.get("host")}`;
    return this.admin.uploadGiftImage(actorOf(req), id, file, origin);
  }

  @Get("packages")
  @Permissions(P.GIFTS_VIEW)
  packages() {
    return this.admin.packageList();
  }

  @Post("packages")
  @Permissions(P.GIFTS_PACKAGES_MANAGE)
  createPackage(@Req() req: Request, @Body() body: Lean) {
    return this.admin.createPackage(actorOf(req), body);
  }

  @Patch("packages/:id")
  @Permissions(P.GIFTS_PACKAGES_MANAGE)
  updatePackage(@Req() req: Request, @Param("id") id: string, @Body() body: Lean) {
    return this.admin.updatePackage(actorOf(req), id, body);
  }

  @Get("commissions")
  @Permissions(P.GIFTS_VIEW)
  policies() {
    return this.admin.policies();
  }

  @Post("commissions/preview")
  @Permissions(P.GIFTS_COMMISSIONS_MANAGE)
  preview(@Body() body: Lean) {
    return this.admin.previewPolicy(body);
  }

  @Post("commissions")
  @Permissions(P.GIFTS_COMMISSIONS_MANAGE)
  publish(@Req() req: Request, @Body() body: Lean) {
    return this.admin.publishPolicy(actorOf(req), body);
  }

  @Get("users")
  @Permissions(P.GIFTS_WALLETS_REVIEW)
  users(@Query("q") q: string) {
    return this.admin.searchUsers(q);
  }

  @Get("users/:id")
  @Permissions(P.GIFTS_WALLETS_REVIEW)
  user(@Param("id") id: string) {
    return this.admin.userDetail(id);
  }

  @Put("users/:id/restrictions")
  @Permissions(P.GIFTS_USERS_RESTRICT)
  restrict(@Req() req: Request, @Param("id") id: string, @Body() body: Lean) {
    return this.admin.restrict(actorOf(req), id, body);
  }

  @Get("gift-transactions")
  @Permissions(P.GIFTS_TRANSACTIONS_VIEW)
  giftTx(@Query() q: Lean) {
    return this.admin.giftTransactions(q);
  }

  @Get("coin-transactions")
  @Permissions(P.GIFTS_TRANSACTIONS_VIEW)
  coinTx(@Query() q: Lean) {
    return this.admin.coinTransactions(q);
  }

  @Get("export/:kind")
  @Permissions(P.GIFTS_REPORTS_EXPORT)
  async export(@Req() req: Request, @Param("kind") kind: string, @Query() q: Lean, @Res() res: Response) {
    if (kind !== "gifts" && kind !== "coins") throw new BadRequestException("Unknown export.");
    const file = await this.admin.exportCsv(kind, q, actorOf(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(file.body);
  }

  @Get("reconciliation")
  @Permissions(P.GIFTS_RECONCILIATION_VIEW)
  reconciliation(@Query("page") page?: string) {
    return this.admin.reconciliation(Number(page) || 1);
  }

  @Get("risk")
  @Permissions(P.GIFTS_RISK_REVIEW)
  risk(@Query() q: Lean) {
    return this.admin.riskList(q);
  }

  @Patch("risk/:ref")
  @Permissions(P.GIFTS_RISK_REVIEW)
  resolveRisk(@Req() req: Request, @Param("ref") ref: string, @Body() body: Lean) {
    return this.admin.resolveRisk(actorOf(req), ref, body);
  }

  @Get("audit")
  @Permissions(P.GIFTS_AUDIT_VIEW)
  audit(@Query() q: Lean) {
    return this.admin.auditList(q);
  }
}
