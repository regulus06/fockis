import { Schema } from "mongoose";

import { AUDIENCES, CONTENT_MODES, CONTENT_TYPES, FEATURES } from "./gc.rules";

/**
 * Fockis Gifts & Coins — new collections. Existing collections (wallets,
 * cointransactions, gifts, gifttransactions, creatorearnings,
 * earningstransactions, withdrawals) stay the source of truth for money; only
 * optional fields and safety indexes are added to them, never removed.
 *
 *  - fockis_gc_config          global switches and limits (one document, _id "global")
 *  - fockis_gc_features        availability per Fockis feature
 *  - fockis_gc_categories      gift categories
 *  - fockis_gc_packages        coin packages (prices in integer cents)
 *  - fockis_gc_policies        versioned commission policies (never edited after publishing)
 *  - fockis_gc_user_prefs      each person's gifting preferences
 *  - fockis_gc_content_prefs   per-post / per-live "allow / disable / use my default"
 *  - fockis_gc_restrictions    administrative restrictions per account
 *  - fockis_gc_audit           administrative audit trail (append-only)
 *  - fockis_gc_risk_events     flagged financial activity
 *  - fockis_gc_webhook_events  Stripe events already processed (replay protection)
 */
export const GC_MODELS = {
  config: "FockisGcConfig",
  feature: "FockisGcFeature",
  category: "FockisGcCategory",
  pkg: "FockisGcPackage",
  policy: "FockisGcPolicy",
  prefs: "FockisGcUserPrefs",
  content: "FockisGcContentPref",
  restriction: "FockisGcRestriction",
  audit: "FockisGcAudit",
  risk: "FockisGcRiskEvent",
  webhook: "FockisGcWebhookEvent",
} as const;

const opts = (collection: string) => ({ collection, timestamps: true, minimize: false });

export const GcConfigSchema = new Schema(
  {
    _id: { type: String, default: "global" },
    enabled: { type: Boolean, default: true },
    purchasesEnabled: { type: Boolean, default: true },
    sendingEnabled: { type: Boolean, default: true },
    receivingEnabled: { type: Boolean, default: true },
    monetizationEnabled: { type: Boolean, default: true },
    payoutRequestsEnabled: { type: Boolean, default: true },
    animationsEnabled: { type: Boolean, default: true },
    optInSince: { type: Date, default: null },
    holdDays: { type: Number, default: 7, min: 0, max: 180 },
    highValueCoins: { type: Number, default: 1000, min: 1 },
    maxQuantity: { type: Number, default: 99, min: 1, max: 999 },
    dailyCoinsMax: { type: Number, default: null },
    weeklyCoinsMax: { type: Number, default: null },
    monthlyCoinsMax: { type: Number, default: null },
    maxGiftCoins: { type: Number, default: null },
    unknownAge: { type: String, enum: ["allow", "block"], default: "allow" },
    blockedCountries: { type: [String], default: [] },
    seeded: { type: [String], default: [] },
    updatedBy: { type: String, default: null },
  },
  opts("fockis_gc_config"),
);

export const GcFeatureSchema = new Schema(
  {
    key: { type: String, enum: FEATURES, required: true, unique: true },
    sendEnabled: { type: Boolean, default: false },
    receiveEnabled: { type: Boolean, default: false },
    blockedCountries: { type: [String], default: [] },
    notes: { type: String, default: "" },
    updatedBy: { type: String, default: null },
  },
  opts("fockis_gc_features"),
);

export const GcCategorySchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    icon: { type: String, default: "gift" },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  opts("fockis_gc_categories"),
);

export const GcPackageSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    coins: { type: Number, required: true, min: 1 },
    bonus: { type: Number, default: 0, min: 0 },
    priceCents: { type: Number, required: true, min: 50 },
    currency: { type: String, default: "usd" },
    platforms: { type: [String], default: ["web"] },
    countries: { type: [String], default: [] },
    appleProductId: { type: String, default: "" },
    googleProductId: { type: String, default: "" },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    order: { type: Number, default: 0 },
    popular: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "inactive", "archived"], default: "active", index: true },
  },
  opts("fockis_gc_packages"),
);

export const GcPolicySchema = new Schema(
  {
    version: { type: Number, required: true, unique: true },
    centsPer100Coins: { type: Number, required: true },
    creatorShareBps: { type: Number, required: true },
    currency: { type: String, default: "usd" },
    effectiveAt: { type: Date, required: true },
    createdBy: { type: String, default: null },
    note: { type: String, default: "" },
  },
  opts("fockis_gc_policies"),
);

export const GcUserPrefsSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    receiving: { type: Boolean, required: true },
    sending: { type: Boolean, default: true },
    features: { type: Schema.Types.Mixed, default: {} },
    audience: { type: String, enum: AUDIENCES, default: "everyone" },
    blockedSenders: { type: [String], default: [] },
    showTotals: { type: Boolean, default: false },
    showSenders: { type: Boolean, default: true },
    showLeaderboard: { type: Boolean, default: false },
    animations: { type: Boolean, default: true },
    sounds: { type: Boolean, default: true },
    notifications: { type: Boolean, default: true },
    dailyLimit: { type: Number, default: null },
    weeklyLimit: { type: Number, default: null },
    monthlyLimit: { type: Number, default: null },
    maxGiftCoins: { type: Number, default: null },
    confirmGifts: { type: Boolean, default: true },
    pausedUntil: { type: Date, default: null },
  },
  opts("fockis_gc_user_prefs"),
);

export const GcContentPrefSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, index: true },
    contentType: { type: String, enum: CONTENT_TYPES, required: true },
    contentId: { type: String, required: true },
    mode: { type: String, enum: CONTENT_MODES, default: "default" },
  },
  opts("fockis_gc_content_prefs"),
);
GcContentPrefSchema.index({ contentType: 1, contentId: 1 }, { unique: true });

export const GcRestrictionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    sendBlocked: { type: Boolean, default: false },
    receiveBlocked: { type: Boolean, default: false },
    monetizationSuspended: { type: Boolean, default: false },
    earningsHold: { type: Boolean, default: false },
    reason: { type: String, default: "" },
    updatedBy: { type: String, default: null },
  },
  opts("fockis_gc_restrictions"),
);

export const GcAuditSchema = new Schema(
  {
    actorId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    target: { type: String, default: "" },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, default: "" },
    requestRef: { type: String, default: "" },
  },
  opts("fockis_gc_audit"),
);
GcAuditSchema.index({ createdAt: -1 });
// Audit entries are append-only: no updates or deletes through the model.
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "replaceOne"] as const) {
  GcAuditSchema.pre(op, function () {
    throw new Error("Gifts & Coins audit records can't be changed.");
  });
}

export const GcRiskEventSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    category: {
      type: String,
      enum: ["purchase_replay", "duplicate_gift", "chargeback", "refund", "negative_balance", "self_gifting", "suspicious_pattern", "unauthorized", "reconciliation"],
      required: true,
    },
    userId: { type: String, default: null, index: true },
    transactionRef: { type: String, default: "" },
    details: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["open", "reviewing", "resolved", "dismissed"], default: "open", index: true },
    assignedTo: { type: String, default: null },
    resolution: { type: String, default: "" },
  },
  opts("fockis_gc_risk_events"),
);

export const GcWebhookEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    status: { type: String, enum: ["processing", "done", "failed"], default: "processing" },
    error: { type: String, default: "" },
  },
  opts("fockis_gc_webhook_events"),
);

export const GC_SCHEMAS = [
  { name: GC_MODELS.config, schema: GcConfigSchema },
  { name: GC_MODELS.feature, schema: GcFeatureSchema },
  { name: GC_MODELS.category, schema: GcCategorySchema },
  { name: GC_MODELS.pkg, schema: GcPackageSchema },
  { name: GC_MODELS.policy, schema: GcPolicySchema },
  { name: GC_MODELS.prefs, schema: GcUserPrefsSchema },
  { name: GC_MODELS.content, schema: GcContentPrefSchema },
  { name: GC_MODELS.restriction, schema: GcRestrictionSchema },
  { name: GC_MODELS.audit, schema: GcAuditSchema },
  { name: GC_MODELS.risk, schema: GcRiskEventSchema },
  { name: GC_MODELS.webhook, schema: GcWebhookEventSchema },
];

/** Starting categories, matching the categories already used by the existing catalog. */
export const DEFAULT_CATEGORIES = [
  { key: "popular", name: "Popular", description: "Most-sent gifts.", icon: "star", order: 0 },
  { key: "love", name: "Appreciation", description: "Say thank you.", icon: "heart", order: 1 },
  { key: "fun", name: "Celebration", description: "Celebrate a moment.", icon: "party", order: 2 },
  { key: "special", name: "Special Gifts", description: "For big moments.", icon: "crown", order: 3 },
];
