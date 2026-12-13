import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Model, Types } from "mongoose";

import { GiftsGateway } from "../gifts/gateway/gifts.gateway";
import { NotificationsService } from "../notifications/notifications.service";
import { IDEMPOTENCY, REASON_TEXT, giftOffered, reference, splitCoins, windowStarts, type ContentType, type FeatureKey, type Lean } from "./gc.rules";
import { GcService, type Target } from "./gc.service";

export interface SendInput {
  recipientId?: string;
  giftId: string;
  quantity?: number;
  contentType?: string;
  contentId?: string;
  feature?: string;
  idempotencyKey?: string;
  confirmHighValue?: boolean;
}

/** Errors carry a machine-readable code so the gift panel can react (e.g. show "Buy Coins"). */
export class GiftError extends HttpException {
  constructor(code: string, message: string, status = HttpStatus.BAD_REQUEST, extra: Lean = {}) {
    super({ code, message, ...extra }, status);
  }
}

const SOURCE_TYPE: Record<string, "live" | "post" | "video" | "photo" | "profile" | "other"> = { live: "live", home: "post", waves: "video", profile: "profile" };

@Injectable()
export class GcSendService {
  private readonly logger = new Logger("GiftsCoins");

  constructor(
    private readonly gc: GcService,
    private readonly gateway: GiftsGateway,
    private readonly notifications: NotificationsService,
  ) {}

  private model(name: string): Model<any> {
    const m = this.gc.connection.models[name] as Model<any> | undefined;
    if (!m) throw new Error(`${name} model is not registered.`);
    return m;
  }

  /** Coins the sender has committed to gifts in the current day / week / month. */
  private async windows(senderId: string) {
    const s = windowStarts();
    const col = this.gc.connection.collection("gifttransactions");
    const sum = async (since: Date) =>
      Number((await col.aggregate([{ $match: { senderId: new Types.ObjectId(senderId), createdAt: { $gte: since }, status: { $in: ["completed", "pending", null] } } }, { $group: { _id: null, c: { $sum: "$coinsSpent" } } }]).toArray())[0]?.c ?? 0);
    const [day, week, month] = await Promise.all([sum(s.day), sum(s.week), sum(s.month)]);
    return { day, week, month };
  }

  async send(senderId: string, input: SendInput) {
    if (!Types.ObjectId.isValid(senderId)) throw new ForbiddenException("Sign in to send gifts.");
    if (!Types.ObjectId.isValid(String(input.giftId ?? ""))) throw new BadRequestException("Choose a gift.");
    const cfg = await this.gc.config(true);
    const quantity = input.quantity === undefined ? 1 : Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > cfg.maxQuantity) throw new BadRequestException(`Quantity must be between 1 and ${cfg.maxQuantity}.`);
    const key = input.idempotencyKey ? String(input.idempotencyKey) : null;
    if (key && !IDEMPOTENCY.test(key)) throw new BadRequestException("Invalid request key.");

    const Txs = this.model("GiftTransaction");
    const sender = new Types.ObjectId(senderId);

    // A retried request returns the first result instead of sending again.
    if (key) {
      const prior = (await Txs.findOne({ senderId: sender, idempotencyKey: key }).lean()) as Lean | null;
      if (prior) return this.priorResult(prior);
    }

    const gift = (await this.model("Gift").findById(input.giftId).lean()) as Lean | null;
    if (!gift) throw new NotFoundException("That gift isn't available.");
    const total = gift.coinPrice * quantity;
    if (!Number.isSafeInteger(total) || total <= 0) throw new BadRequestException("Invalid gift amount.");

    const target: Target = {
      recipientId: input.recipientId ?? null,
      feature: (input.feature as FeatureKey) ?? null,
      content: input.contentType && input.contentId ? { type: input.contentType as ContentType, id: String(input.contentId) } : null,
    };

    // Fresh check of the whole permission hierarchy right before taking coins.
    const balance = Number(((await this.gc.connection.collection("wallets").findOne({ userId: sender })) as Lean | null)?.coins ?? 0);
    const senderFacts = await this.gc.userFacts(senderId);
    const check = await this.gc.check(
      senderId,
      target,
      {
        totalCoins: total,
        giftActive: giftOffered(gift, null, senderFacts?.country ?? ""),
        balance,
        windows: await this.windows(senderId),
        riskHold: await this.gc.riskHold(senderId),
      },
      true,
    );
    if (check.reason === "balance") {
      throw new GiftError("INSUFFICIENT_BALANCE", REASON_TEXT.balance, HttpStatus.PAYMENT_REQUIRED, { available: balance, required: total, needed: total - balance });
    }
    if (check.reason !== "ok") throw new GiftError(check.reason.toUpperCase(), REASON_TEXT[check.reason], HttpStatus.FORBIDDEN);
    // The gift has to be offered in the feature it is being sent in.
    if (!giftOffered(gift, check.resolved.feature, senderFacts?.country ?? "")) throw new GiftError("GIFT_UNAVAILABLE", REASON_TEXT.gift_unavailable, HttpStatus.FORBIDDEN);
    if (total >= cfg.highValueCoins && input.confirmHighValue !== true) {
      throw new GiftError("CONFIRM_HIGH_VALUE", `This gift costs ${total.toLocaleString("en-US")} coins. Confirm to send it.`, HttpStatus.BAD_REQUEST, { required: total });
    }

    const recipientId = check.resolved.recipientId;
    const policy = await this.gc.policy();
    const split = splitCoins(total, policy);
    const ref = reference("GFT");
    const content = check.resolved.content;

    // 1. Pending record (unique per sender + request key).
    let tx: Lean;
    try {
      tx = (
        await Txs.create({
          senderId: sender,
          receiverId: new Types.ObjectId(recipientId),
          giftId: gift._id,
          coinsSpent: total,
          quantity,
          unitCoins: gift.coinPrice,
          giftName: gift.name,
          emoji: gift.emoji ?? "",
          animation: gift.animation ?? "",
          sound: gift.sound ?? "",
          duration: gift.duration ?? 0,
          fullScreenAnimation: gift.fullScreenAnimation === true,
          postId: content?.postId && Types.ObjectId.isValid(content.postId) ? new Types.ObjectId(content.postId) : null,
          liveId: content?.type === "live" ? String(input.contentId) : null,
          feature: check.resolved.feature,
          contentType: content?.type ?? (check.resolved.feature === "profile" ? "profile" : null),
          contentId: content?.id ?? (check.resolved.feature === "profile" ? recipientId : null),
          reference: ref,
          idempotencyKey: key,
          grossCents: split.grossCents,
          creatorCents: split.creatorCents,
          platformCents: split.platformCents,
          policyVersion: policy.version,
          status: "pending",
        })
      ).toObject();
    } catch (e: any) {
      if (e?.code === 11000 && key) {
        const prior = (await Txs.findOne({ senderId: sender, idempotencyKey: key }).lean()) as Lean | null;
        if (prior) return this.priorResult(prior);
      }
      throw e;
    }

    // 2. Take the coins (atomic: only if the balance covers it).
    let remaining: number;
    try {
      const spent = await this.gc.wallet.spendCoins(senderId, total, `Sent ${quantity > 1 ? `${quantity} × ` : ""}${gift.name}`, ref);
      remaining = spent.coins;
    } catch (e) {
      await Txs.updateOne({ _id: tx._id }, { $set: { status: "failed", failureReason: e instanceof BadRequestException ? "insufficient_balance" : "debit_failed" } });
      if (e instanceof BadRequestException) {
        const now = Number(((await this.gc.connection.collection("wallets").findOne({ userId: sender })) as Lean | null)?.coins ?? 0);
        throw new GiftError("INSUFFICIENT_BALANCE", REASON_TEXT.balance, HttpStatus.PAYMENT_REQUIRED, { available: now, required: total, needed: Math.max(0, total - now) });
      }
      throw e;
    }

    // 3. Creator earning (idempotent per gift). If it can't be recorded, the coins go back.
    try {
      await this.gc.earnings.recordGiftEarning({
        creatorId: recipientId,
        coins: total,
        giftId: String(gift._id),
        giftTransactionId: String(tx._id),
        sourceType: SOURCE_TYPE[check.resolved.feature] ?? "other",
        sourceId: content?.postId ?? undefined,
        giftName: gift.name,
        amountCents: split.creatorCents,
        policyVersion: policy.version,
        feature: check.resolved.feature,
        availableAt: new Date(Date.now() + cfg.holdDays * 86_400_000),
      });
    } catch (e) {
      this.logger.error(`Earning failed for ${ref}: ${String(e)}`);
      await this.gc.wallet.refundGiftDebit(senderId, total, ref).catch((err) => this.logger.error(`Refund failed for ${ref}: ${String(err)}`));
      await Txs.updateOne({ _id: tx._id }, { $set: { status: "failed", failureReason: "earning_failed" } });
      await this.gc.flag("reconciliation", senderId, ref, { step: "earning", error: String(e).slice(0, 300) });
      throw new GiftError("SEND_FAILED", "The gift couldn't be sent. Your coins were returned.", HttpStatus.SERVICE_UNAVAILABLE);
    }

    // 4. Done.
    await Txs.updateOne({ _id: tx._id }, { $set: { status: "completed" } });

    // Side effects never undo a completed gift.
    let postGiftsCount: number | null = null;
    if (content?.postId && Types.ObjectId.isValid(content.postId)) {
      try {
        const p = (await this.gc.connection.collection("posts").findOneAndUpdate({ _id: new Types.ObjectId(content.postId) }, { $inc: { giftsCount: quantity } }, { returnDocument: "after", projection: { giftsCount: 1 } })) as Lean | null;
        postGiftsCount = Number((p?.value ?? p)?.giftsCount ?? 0) || null;
        if (postGiftsCount !== null) this.gateway.sendGiftUpdateToPost(content.postId, { postId: content.postId, giftsCount: postGiftsCount, emoji: gift.emoji });
      } catch (e) {
        this.logger.warn(`giftsCount update failed: ${String(e)}`);
      }
    }
    if (content?.type === "live" && input.contentId) {
      try {
        this.gateway.sendGiftAnimation(String(input.contentId), {
          giftId: String(gift._id),
          giftName: gift.name,
          emoji: gift.emoji ?? "",
          animation: cfg.animationsEnabled ? (gift.animation ?? "") : "",
          sound: gift.sound ?? "",
          duration: gift.duration ?? 8,
          fullScreenAnimation: cfg.animationsEnabled && gift.fullScreenAnimation === true,
          senderId,
          receiverId: recipientId,
          liveId: String(input.contentId),
        });
      } catch (e) {
        this.logger.warn(`Live animation failed: ${String(e)}`);
      }
    }
    void this.notify(senderId, recipientId, gift, quantity, check.resolved.feature, check.facts?.recipient.prefs.notifications !== false, content);

    return {
      success: true,
      reference: ref,
      status: "completed",
      giftName: gift.name,
      quantity,
      spentCoins: total,
      remainingCoins: remaining,
      postId: content?.postId ?? null,
      postGiftsCount,
      liveId: content?.type === "live" ? String(input.contentId) : null,
    };
  }

  private priorResult(prior: Lean) {
    if (prior.status === "pending") throw new ConflictException("This gift is still being sent.");
    if (prior.status === "failed") throw new GiftError("SEND_FAILED", "This gift wasn't sent. No coins were taken, or they were returned.", HttpStatus.CONFLICT, { reference: prior.reference });
    return { success: true, alreadyProcessed: true, reference: prior.reference, status: prior.status ?? "completed", giftName: prior.giftName, quantity: prior.quantity ?? 1, spentCoins: prior.coinsSpent, postId: prior.postId ? String(prior.postId) : null, postGiftsCount: null, liveId: prior.liveId ?? null };
  }

  private async notify(senderId: string, recipientId: string, gift: Lean, quantity: number, feature: string, wanted: boolean, content: Lean | null) {
    if (!wanted) return;
    try {
      const s = await this.gc.userFacts(senderId);
      const where: Record<string, string> = { home: "post", waves: "Wave", live: "livestream", profile: "profile" };
      const giftLabel = quantity > 1 ? `${quantity} × ${gift.name}` : `a ${gift.name}`;
      await this.notifications.create({
        recipientId,
        senderId,
        type: "gift_received",
        title: "You received a gift",
        message: `${s?.name ?? "Someone"} sent you ${giftLabel} on your ${where[feature] ?? "content"}.`,
        entityType: content?.type ?? "profile",
        entityId: content?.id ?? recipientId,
        link: "/gifts/history?tab=received",
      } as any);
    } catch (e) {
      this.logger.warn(`Gift notification failed: ${String(e)}`);
    }
  }
}
