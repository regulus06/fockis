import {
  Prop,
  Schema,
  SchemaFactory,
} from "@nestjs/mongoose";

import {
  Document,
  Types,
} from "mongoose";

export type GiftTransactionDocument =
  GiftTransaction & Document;

@Schema({
  timestamps: true,
})
export class GiftTransaction {

  /*
   * ============================================================
   * PERSON WHO SENDS THE GIFT
   * ============================================================
   */

  @Prop({
    type: Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  })
  senderId!: Types.ObjectId;

  /*
   * ============================================================
   * PERSON RECEIVING THE GIFT
   * ============================================================
   */

  @Prop({
    type: Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  })
  receiverId!: Types.ObjectId;

  /*
   * ============================================================
   * GIFT SELECTED
   * ============================================================
   */

  @Prop({
    type: Types.ObjectId,
    ref: "Gift",
    required: true,
    index: true,
  })
  giftId!: Types.ObjectId;

  /*
   * ============================================================
   * COINS REMOVED FROM SENDER
   * ============================================================
   */

  @Prop({
    type: Number,
    required: true,
    min: 1,
  })
  coinsSpent!: number;

  /*
   * ============================================================
   * LIVE SESSION ID
   *
   * Optional because the same gift system can now be used for:
   *
   * - LIVE gifts
   * - Post gifts
   * - Feed gifts
   *
   * Explicit type is required because the default is null.
   * ============================================================
   */

  @Prop({
    type: String,
    default: null,
    index: true,
  })
  liveId!: string | null;

  /*
   * ============================================================
   * POST ID
   *
   * This allows gifts to be sent directly under a Fockis post,
   * photo, or video.
   *
   * Optional for LIVE gifts.
   * ============================================================
   */

  @Prop({
    type: Types.ObjectId,
    ref: "Post",
    default: null,
    index: true,
  })
  postId!: Types.ObjectId | null;

  /*
   * ============================================================
   * ANIMATION
   *
   * Example:
   *
   * volcano.webm
   * dragon.webm
   * heart.webm
   * ============================================================
   */

  @Prop({
    type: String,
    default: "",
  })
  animation!: string;

  /*
   * ============================================================
   * GIFT EMOJI
   *
   * Stored on the transaction so historical gift records
   * still have display information even if the gift catalog
   * changes later.
   * ============================================================
   */

  @Prop({
    type: String,
    default: "",
  })
  emoji!: string;

  /*
   * ============================================================
   * GIFT NAME
   *
   * Stored for historical display.
   * ============================================================
   */

  @Prop({
    type: String,
    default: "",
  })
  giftName!: string;

  /*
   * ============================================================
   * SOUND
   * ============================================================
   */

  @Prop({
    type: String,
    default: "",
  })
  sound!: string;

  /*
   * ============================================================
   * DURATION
   * ============================================================
   */

  @Prop({
    type: Number,
    default: 0,
    min: 0,
  })
  duration!: number;

  /*
   * ============================================================
   * FULL SCREEN ANIMATION
   * ============================================================
   */

  @Prop({
    type: Boolean,
    default: false,
  })
  fullScreenAnimation!: boolean;

  /*
   * ============================================================
   * GIFTS & COINS LEDGER FIELDS
   *
   * Optional so older records stay valid. Older records are
   * treated as completed, quantity 1.
   * ============================================================
   */

  /** pending → completed, or failed (coins returned / never taken). */
  @Prop({ type: String, enum: ["pending", "completed", "failed", "reversed"], default: "completed", index: true })
  status!: "pending" | "completed" | "failed" | "reversed";

  @Prop({ type: Number, default: 1, min: 1 })
  quantity!: number;

  /** Coin cost of one gift at the time it was sent. */
  @Prop({ type: Number, default: null })
  unitCoins?: number | null;

  /** Fockis feature (home, waves, live, profile, ...). */
  @Prop({ type: String, default: null, index: true })
  feature?: string | null;

  @Prop({ type: String, default: null })
  contentType?: string | null;

  @Prop({ type: String, default: null })
  contentId?: string | null;

  /** Human-readable reference shown to people and support, e.g. GFT-8K2M9Q4X. */
  @Prop({ type: String, default: null })
  reference?: string | null;

  /** Client-provided key so a retried request can't send the same gift twice. */
  @Prop({ type: String, default: null })
  idempotencyKey?: string | null;

  /** Money in integer cents, using the commission policy in force when sent. */
  @Prop({ type: Number, default: null })
  grossCents?: number | null;

  @Prop({ type: Number, default: null })
  creatorCents?: number | null;

  @Prop({ type: Number, default: null })
  platformCents?: number | null;

  @Prop({ type: Number, default: null })
  policyVersion?: number | null;

  @Prop({ type: String, default: null })
  failureReason?: string | null;
}

export const GiftTransactionSchema =
  SchemaFactory.createForClass(
    GiftTransaction,
  );

GiftTransactionSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: "string" } } });
GiftTransactionSchema.index({ senderId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } });
GiftTransactionSchema.index({ senderId: 1, createdAt: -1 });
GiftTransactionSchema.index({ receiverId: 1, createdAt: -1 });
