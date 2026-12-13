import {
  Prop,
  Schema,
  SchemaFactory,
} from "@nestjs/mongoose";

import {
  Document,
} from "mongoose";

import {
  GiftCategory,
} from "../enums/gift-category.enum";

import {
  GiftRarity,
} from "../enums/gift-rarity.enum";

export type GiftDocument = Gift & Document;

@Schema({
  timestamps: true,
})
export class Gift {

  @Prop({
    required: true,
    unique: true,
    trim: true,
  })
  name!: string;

  @Prop({
    required: true,
  })
  emoji!: string;

  @Prop({
    required: true,
  })
  description!: string;

  /**
   * Gift category.
   *
   * POPULAR is supported for manually featured gifts.
   *
   * LOVE / FUN / SPECIAL are the main
   * content categories.
   */
  @Prop({
    required: true,
    enum: Object.values(GiftCategory),
    index: true,
  })
  category!: GiftCategory;

  /**
   * Gift rarity.
   */
  @Prop({
    required: true,
    enum: Object.values(GiftRarity),
    index: true,
  })
  rarity!: GiftRarity;

  @Prop({
    required: true,
    min: 1,
  })
  coinPrice!: number;

  /**
   * Gift image displayed
   * in the gift picker.
   */
  @Prop({
    default: "",
  })
  image!: string;

  /**
   * Large LIVE animation.
   */
  @Prop({
    default: "",
  })
  animation!: string;

  /**
   * Sound effect.
   */
  @Prop({
    default: "",
  })
  sound!: string;

  /**
   * Seconds animation stays
   * on screen.
   */
  @Prop({
    default: 8,
    min: 1,
  })
  duration!: number;

  /**
   * Controls whether the gift
   * is available.
   */
  @Prop({
    default: true,
    index: true,
  })
  isActive!: boolean;

  /**
   * Full screen LIVE effect.
   */
  @Prop({
    default: false,
  })
  fullScreenAnimation!: boolean;

  /*
   * ============================================================
   * GIFTS & COINS ADMIN (all optional; older gifts keep working)
   * ============================================================
   */

  /** Stable identifier set by administrators, e.g. "rose". */
  @Prop({ type: String, default: undefined })
  key?: string;

  /** Admin-managed category (fockis_gc_categories.key). */
  @Prop({ type: String, default: undefined, index: true })
  categoryKey?: string;

  /** Fockis features where this gift is offered. Empty = everywhere gifting is on. */
  @Prop({ type: [String], default: undefined })
  features?: string[];

  /** ISO-2 countries where this gift is offered. Empty = everywhere. */
  @Prop({ type: [String], default: undefined })
  countries?: string[];

  @Prop({ type: Date, default: null })
  startsAt?: Date | null;

  @Prop({ type: Date, default: null })
  endsAt?: Date | null;

  @Prop({ type: Number, default: 0 })
  order?: number;

  /**
   * active | inactive | archived. Missing on older gifts: isActive decides.
   * Gifts are archived, never deleted, so past transactions keep their details.
   */
  @Prop({ type: String, enum: ["active", "inactive", "archived"], default: undefined, index: true })
  status?: "active" | "inactive" | "archived";
}

export const GiftSchema =
  SchemaFactory.createForClass(Gift);

GiftSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } } });