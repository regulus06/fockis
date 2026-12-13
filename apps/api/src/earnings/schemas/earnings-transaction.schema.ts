import {
  Prop,
  Schema,
  SchemaFactory,
} from "@nestjs/mongoose";

import {
  Document,
  Types,
} from "mongoose";

export type EarningsTransactionDocument =
  EarningsTransaction & Document;

@Schema({
  timestamps: true,
})
export class EarningsTransaction {
  @Prop({
    type: Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  })
  creatorId!: Types.ObjectId;

  @Prop({
    type: String,
    enum: [
      "gift_received",
      "withdrawal",
      "withdrawal_reversed",
      "adjustment",
      "refund",
    ],
    required: true,
  })
  type!:
    | "gift_received"
    | "withdrawal"
    | "withdrawal_reversed"
    | "adjustment"
    | "refund";

  @Prop({
    type: Number,
    required: true,
  })
  amount!: number;

  @Prop({
    type: Number,
    default: 0,
  })
  coins!: number;

  @Prop({
    type: String,
    enum: [
      "live",
      "post",
      "video",
      "photo",
      "profile",
      "other",
    ],
    default: "other",
  })
  sourceType!:
    | "live"
    | "post"
    | "video"
    | "photo"
    | "profile"
    | "other";

  @Prop({
    type: Types.ObjectId,
    default: null,
  })
  sourceId?: Types.ObjectId | null;

  @Prop({
    type: Types.ObjectId,
    ref: "Gift",
    default: null,
  })
  giftId?: Types.ObjectId | null;

  @Prop({
    type: Types.ObjectId,
    ref: "GiftTransaction",
    default: null,
  })
  giftTransactionId?: Types.ObjectId | null;

  @Prop({
    type: String,
    default: null,
  })
  description?: string | null;

  @Prop({
    type: String,
    default: null,
  })
  referenceId?: string | null;

  @Prop({
    type: String,
    default: "usd",
  })
  currency!: string;

  // GIFTS & COINS (optional; older records keep working)

  /** Exact earning in integer cents (amount above is kept for compatibility). */
  @Prop({ type: Number, default: null })
  amountCents?: number | null;

  /** Fockis feature the gift came from. */
  @Prop({ type: String, default: null })
  feature?: string | null;

  /** Commission policy version used for this earning. */
  @Prop({ type: Number, default: null })
  policyVersion?: number | null;

  /** When this earning can move from pending to available (refund / fraud window). */
  @Prop({ type: Date, default: null })
  availableAt?: Date | null;

  /** When it was moved to available. */
  @Prop({ type: Date, default: null })
  settledAt?: Date | null;
}

export const EarningsTransactionSchema =
  SchemaFactory.createForClass(
    EarningsTransaction,
  );

// A gift can only create one earning, even if the send is retried.
EarningsTransactionSchema.index(
  { giftTransactionId: 1 },
  {
    name: "unique_gift_earning",
    unique: true,
    partialFilterExpression: { type: "gift_received", giftTransactionId: { $type: "objectId" } },
  },
);
EarningsTransactionSchema.index({ creatorId: 1, type: 1, settledAt: 1, availableAt: 1 });
