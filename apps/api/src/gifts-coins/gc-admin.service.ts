import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { Model, Types } from "mongoose";

import { CloudStorageService } from "../uploads/cloud-storage.service";
import { hasPermission, type Actor, actorId } from "../reports/utils/actor";
import { Permission } from "../admin/rbac/permissions.enum";
import {
  FEATURE_INFO,
  FEATURES,
  GLOBAL_DEFAULTS,
  GcInputError,
  LEGACY_POLICY,
  WIRED_FEATURES,
  cleanGift,
  cleanPackage,
  cleanPolicy,
  csvCell,
  periodStart,
  splitCoins,
  type FeatureKey,
  type Lean,
} from "./gc.rules";
import { GcService } from "./gc.service";

const wrap = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof GcInputError) throw new BadRequestException(e.message);
    throw e;
  }
};

const P = Permission;

/** Switches that restrict money movement need an explicit confirmation to turn off. */
const RESTRICTIVE_KEYS = ["enabled", "purchasesEnabled", "sendingEnabled", "receivingEnabled", "monetizationEnabled", "payoutRequestsEnabled"] as const;

function sanitizeImage(buf: Buffer): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const sharp = require("sharp");
  return sharp(buf, { limitInputPixels: 16_000_000 }).rotate().resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
}

@Injectable()
export class GcAdminService {
  constructor(
    private readonly gc: GcService,
    private readonly storage: CloudStorageService,
  ) {}

  private col(name: string) {
    return this.gc.connection.collection(name);
  }

  private gifts(): Model<any> {
    const m = this.gc.connection.models.Gift as Model<any> | undefined;
    if (!m) throw new Error("Gift model is not registered.");
    return m;
  }

  me(actor: Actor) {
    const keys = {
      view: P.GIFTS_VIEW,
      settings: P.GIFTS_SETTINGS_MANAGE,
      features: P.GIFTS_FEATURES_MANAGE,
      catalog: P.GIFTS_CATALOG_MANAGE,
      packages: P.GIFTS_PACKAGES_MANAGE,
      wallets: P.GIFTS_WALLETS_REVIEW,
      restrict: P.GIFTS_USERS_RESTRICT,
      transactions: P.GIFTS_TRANSACTIONS_VIEW,
      commissions: P.GIFTS_COMMISSIONS_MANAGE,
      risk: P.GIFTS_RISK_REVIEW,
      reconciliation: P.GIFTS_RECONCILIATION_VIEW,
      export: P.GIFTS_REPORTS_EXPORT,
      audit: P.GIFTS_AUDIT_VIEW,
    };
    return Object.fromEntries(Object.entries(keys).map(([k, p]) => [k, hasPermission(actor, p)]));
  }

  /* ================================================================ overview */

  async overview(days = 30) {
    const since = periodStart(days);
    const gtx = this.col("gifttransactions");
    const ctx = this.col("cointransactions");
    const done = { status: { $nin: ["failed", "pending", "reversed"] } };
    const dateKey = { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } };
    const [purchases, gifts, outstanding, creators, pendingPayouts, flagged, purchaseSeries, giftSeries, byFeature, recentGifts, recentPurchases, payouts, risks, features, earnings] = await Promise.all([
      ctx.aggregate([{ $match: { type: "PURCHASE", createdAt: { $gte: since } } }, { $group: { _id: null, coins: { $sum: "$amount" }, n: { $sum: 1 }, cents: { $sum: { $ifNull: ["$meta.priceCents", 0] } }, unpriced: { $sum: { $cond: [{ $ifNull: ["$meta.priceCents", false] }, 0, 1] } } } }]).toArray(),
      gtx.aggregate([{ $match: { createdAt: { $gte: since }, ...done } }, { $group: { _id: null, coins: { $sum: "$coinsSpent" }, n: { $sum: { $ifNull: ["$quantity", 1] } }, platform: { $sum: { $ifNull: ["$platformCents", 0] } }, creator: { $sum: { $ifNull: ["$creatorCents", 0] } } } }]).toArray(),
      this.col("wallets").aggregate([{ $group: { _id: null, coins: { $sum: "$coins" } } }]).toArray(),
      gtx.distinct("receiverId", { createdAt: { $gte: since }, ...done }),
      this.col("withdrawals").aggregate([{ $match: { status: { $in: ["pending", "processing"] } } }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: "$amount" } } }]).toArray(),
      this.gc.risk.countDocuments({ status: { $in: ["open", "reviewing"] } }),
      ctx.aggregate([{ $match: { type: "PURCHASE", createdAt: { $gte: since } } }, { $group: { _id: dateKey, coins: { $sum: "$amount" } } }, { $sort: { _id: 1 } }]).toArray(),
      gtx.aggregate([{ $match: { createdAt: { $gte: since }, ...done } }, { $group: { _id: dateKey, coins: { $sum: "$coinsSpent" }, n: { $sum: { $ifNull: ["$quantity", 1] } } } }, { $sort: { _id: 1 } }]).toArray(),
      gtx.aggregate([{ $match: { createdAt: { $gte: since }, ...done } }, { $group: { _id: { $ifNull: ["$feature", { $cond: [{ $ifNull: ["$liveId", false] }, "live", { $cond: [{ $ifNull: ["$postId", false] }, "home", "other"] }] }] }, coins: { $sum: "$coinsSpent" }, platform: { $sum: { $ifNull: ["$platformCents", 0] } }, n: { $sum: 1 } } }, { $sort: { coins: -1 } }]).toArray(),
      gtx.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
      ctx.find({ type: "PURCHASE" }).sort({ createdAt: -1 }).limit(8).toArray(),
      this.col("withdrawals").find({ status: { $in: ["pending", "processing"] } }).sort({ createdAt: -1 }).limit(8).toArray(),
      this.gc.risk.find({ status: { $in: ["open", "reviewing"] } }).sort({ createdAt: -1 }).limit(8).lean(),
      this.featureList(),
      this.col("earningstransactions").aggregate([{ $match: { type: "gift_received", createdAt: { $gte: since } } }, { $group: { _id: null, cents: { $sum: { $ifNull: ["$amountCents", { $round: [{ $multiply: ["$amount", 100] }, 0] }] } } } }]).toArray(),
    ]);
    const cfg = await this.gc.config(true);
    const names = await this.names([...(recentGifts as Lean[]).flatMap((g) => [g.senderId, g.receiverId]), ...(recentPurchases as Lean[]).map((p) => p.userId), ...(payouts as Lean[]).map((p) => p.userId)]);
    return {
      periodDays: Math.min(Math.max(days, 1), 366),
      availability: { enabled: cfg.enabled, purchases: cfg.purchasesEnabled, sending: cfg.sendingEnabled, receiving: cfg.receivingEnabled, monetization: cfg.monetizationEnabled, payouts: cfg.payoutRequestsEnabled },
      totals: {
        coinsPurchased: Number(purchases[0]?.coins ?? 0),
        purchases: Number(purchases[0]?.n ?? 0),
        // Gross card sales recorded with a price (older purchases didn't store one).
        grossSalesCents: Number(purchases[0]?.cents ?? 0),
        purchasesWithoutPrice: Number(purchases[0]?.unpriced ?? 0),
        coinsSpent: Number(gifts[0]?.coins ?? 0),
        giftsSent: Number(gifts[0]?.n ?? 0),
        // Liability: coins people hold that haven't been spent yet.
        outstandingCoins: Number(outstanding[0]?.coins ?? 0),
        activeCreators: (creators as unknown[]).length,
        creatorEarningsCents: Number(earnings[0]?.cents ?? 0),
        // Recognized platform share of gifts sent under a commission policy.
        platformRevenueCents: Number(gifts[0]?.platform ?? 0),
        pendingPayouts: Number(pendingPayouts[0]?.n ?? 0),
        pendingPayoutAmount: Math.round(Number(pendingPayouts[0]?.amount ?? 0) * 100),
        flagged,
      },
      series: { purchases: purchaseSeries.map((r: Lean) => ({ day: r._id, coins: r.coins })), gifts: giftSeries.map((r: Lean) => ({ day: r._id, coins: r.coins, count: r.n })) },
      byFeature: byFeature.map((r: Lean) => ({ feature: r._id, name: FEATURE_INFO[r._id as FeatureKey]?.name ?? "Other", coins: r.coins, platformCents: r.platform, count: r.n })),
      recentGifts: (recentGifts as Lean[]).map((g) => this.giftRow(g, names)),
      recentPurchases: (recentPurchases as Lean[]).map((p) => ({ id: String(p._id), user: names.get(String(p.userId)) ?? null, coins: p.amount, priceCents: p.meta?.priceCents ?? null, reference: `PAY-${String(p.referenceId ?? "").slice(-8).toUpperCase()}`, createdAt: p.createdAt })),
      pendingPayoutRows: (payouts as Lean[]).map((w) => ({ id: String(w._id), user: names.get(String(w.userId)) ?? null, amountCents: Math.round(Number(w.amount ?? 0) * 100), currency: String(w.currency ?? "usd").toUpperCase(), status: w.status, createdAt: w.createdAt })),
      flaggedRows: (risks as Lean[]).map((r) => ({ reference: r.reference, category: r.category, userId: r.userId, transactionRef: r.transactionRef, status: r.status, createdAt: r.createdAt })),
      features,
    };
  }

  private async names(ids: unknown[]) {
    const valid = [...new Set(ids.map(String))].filter((x) => Types.ObjectId.isValid(x)).map((x) => new Types.ObjectId(x));
    const rows = (await this.col("users").find({ _id: { $in: valid } }, { projection: { username: 1, firstName: 1, lastName: 1 } }).toArray()) as Lean[];
    return new Map(rows.map((u) => [String(u._id), { id: String(u._id), name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username, username: u.username ?? "" }]));
  }

  private giftRow(g: Lean, names: Map<string, Lean>) {
    return {
      id: String(g._id),
      reference: g.reference ?? `GFT-${String(g._id).slice(-8).toUpperCase()}`,
      sender: names.get(String(g.senderId)) ?? { id: String(g.senderId), name: "Unknown", username: "" },
      recipient: names.get(String(g.receiverId)) ?? { id: String(g.receiverId), name: "Unknown", username: "" },
      giftName: g.giftName ?? "Gift",
      emoji: g.emoji ?? "",
      quantity: g.quantity ?? 1,
      coins: g.coinsSpent,
      feature: g.feature ?? (g.liveId ? "live" : g.postId ? "home" : null),
      content: g.contentType ? `${g.contentType}:${g.contentId}` : g.postId ? `post:${g.postId}` : g.liveId ? `live:${g.liveId}` : "",
      creatorCents: g.creatorCents ?? null,
      platformCents: g.platformCents ?? null,
      policyVersion: g.policyVersion ?? null,
      status: g.status ?? "completed",
      createdAt: g.createdAt,
    };
  }

  /* ================================================================ global controls */

  async getConfig() {
    const c = await this.gc.config(true);
    const { seeded: _s, ...rest } = c as Lean;
    return { ...rest, policy: await this.gc.policy() };
  }

  async setConfig(actor: Actor, body: Lean) {
    const before = await this.gc.config(true);
    const set: Lean = {};
    for (const k of ["enabled", "purchasesEnabled", "sendingEnabled", "receivingEnabled", "monetizationEnabled", "payoutRequestsEnabled", "animationsEnabled"] as const) if (typeof body?.[k] === "boolean") set[k] = body[k];
    const int = (k: string, min: number, max: number, nullable = false) => {
      if (!(k in (body ?? {}))) return;
      if (nullable && (body[k] === null || body[k] === "")) return void (set[k] = null);
      const n = Number(body[k]);
      if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`${k} must be a whole number from ${min} to ${max}.`);
      set[k] = n;
    };
    int("holdDays", 0, 180);
    int("highValueCoins", 1, 10_000_000);
    int("maxQuantity", 1, 999);
    for (const k of ["dailyCoinsMax", "weeklyCoinsMax", "monthlyCoinsMax", "maxGiftCoins"]) int(k, 1, 100_000_000, true);
    if (body?.unknownAge !== undefined) {
      if (!["allow", "block"].includes(body.unknownAge)) throw new BadRequestException("Choose allow or block.");
      set.unknownAge = body.unknownAge;
    }
    if (body?.blockedCountries !== undefined) set.blockedCountries = (Array.isArray(body.blockedCountries) ? body.blockedCountries : []).map((c: string) => String(c).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c));
    const restricting = RESTRICTIVE_KEYS.some((k) => set[k] === false && (before as Lean)[k] !== false);
    if (restricting && body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: "Confirm this platform-wide financial restriction." });
    if (restricting && String(body?.reason ?? "").trim().length < 3) throw new BadRequestException("Give a reason for this restriction (it goes in the audit log).");
    if (!Object.keys(set).length) return this.getConfig();
    await this.gc.configs.updateOne({ _id: "global" }, { $set: { ...set, updatedBy: actorId(actor) } });
    this.gc.invalidate();
    if (set.holdDays !== undefined) this.gc.earnings.setHoldDays(set.holdDays);
    const changedBefore = Object.fromEntries(Object.keys(set).map((k) => [k, (before as Lean)[k] ?? (GLOBAL_DEFAULTS as Lean)[k] ?? null]));
    await this.gc.audit(actorId(actor), "settings.update", "global", changedBefore, set, body?.reason ?? "");
    return this.getConfig();
  }

  /* ================================================================ features */

  async featureList() {
    const rows = (await this.gc.features.find().lean()) as Lean[];
    const by = new Map(rows.map((r) => [r.key, r]));
    const ids = rows.map((r) => r.updatedBy).filter(Boolean);
    const names = await this.names(ids);
    return FEATURES.map((k) => {
      const r = by.get(k) ?? {};
      return {
        key: k,
        ...FEATURE_INFO[k],
        sendEnabled: r.sendEnabled === true,
        receiveEnabled: r.receiveEnabled === true,
        blockedCountries: r.blockedCountries ?? [],
        wired: WIRED_FEATURES.includes(k),
        updatedAt: r.updatedAt ?? null,
        updatedBy: r.updatedBy ? (names.get(String(r.updatedBy))?.name ?? r.updatedBy) : null,
      };
    });
  }

  async setFeature(actor: Actor, key: string, body: Lean) {
    if (!(FEATURES as readonly string[]).includes(key)) throw new NotFoundException("Unknown feature.");
    const before = (await this.gc.features.findOne({ key }).lean()) as Lean | null;
    const set: Lean = {};
    for (const k of ["sendEnabled", "receiveEnabled"]) if (typeof body?.[k] === "boolean") set[k] = body[k];
    if (body?.blockedCountries !== undefined) set.blockedCountries = (Array.isArray(body.blockedCountries) ? body.blockedCountries : []).map((c: string) => String(c).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c));
    if ((set.sendEnabled === false && before?.sendEnabled) || (set.receiveEnabled === false && before?.receiveEnabled)) {
      if (body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: `Confirm turning off gifts in ${FEATURE_INFO[key as FeatureKey].name}.` });
    }
    await this.gc.features.updateOne({ key }, { $set: { ...set, updatedBy: actorId(actor) } }, { upsert: true });
    this.gc.invalidate();
    await this.gc.audit(actorId(actor), "feature.update", key, { sendEnabled: before?.sendEnabled, receiveEnabled: before?.receiveEnabled, blockedCountries: before?.blockedCountries }, set, body?.reason ?? "");
    return this.featureList();
  }

  /* ================================================================ categories */

  async categoryList() {
    return ((await this.gc.categories.find().sort({ order: 1 }).lean()) as Lean[]).map((c) => ({ key: c.key, name: c.name, description: c.description, icon: c.icon, order: c.order, active: c.active !== false }));
  }

  async saveCategory(actor: Actor, key: string | null, body: Lean) {
    const name = String(body?.name ?? "").trim().slice(0, 40);
    const k = key ?? String(body?.key ?? "").trim().toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(k)) throw new BadRequestException("Identifier: lowercase letters, numbers and hyphens.");
    if (name.length < 2 && !key) throw new BadRequestException("Enter the category name.");
    const before = (await this.gc.categories.findOne({ key: k }).lean()) as Lean | null;
    if (!key && before) throw new BadRequestException("A category with this identifier already exists.");
    if (key && !before) throw new NotFoundException("Category not found.");
    const set: Lean = {};
    if (name) set.name = name;
    if (body?.description !== undefined) set.description = String(body.description).slice(0, 200);
    if (body?.icon !== undefined) set.icon = String(body.icon).slice(0, 30);
    if (body?.order !== undefined && Number.isInteger(Number(body.order))) set.order = Number(body.order);
    if (typeof body?.active === "boolean") set.active = body.active;
    await this.gc.categories.updateOne({ key: k }, { $set: set, $setOnInsert: { key: k } }, { upsert: true });
    await this.gc.audit(actorId(actor), key ? "category.update" : "category.create", k, before, set);
    return this.categoryList();
  }

  /* ================================================================ catalog */

  async giftList(q: Lean) {
    const filter: Lean = {};
    if (q.status === "archived") filter.status = "archived";
    else if (q.status === "inactive") filter.$or = [{ status: "inactive" }, { status: { $exists: false }, isActive: false }];
    else if (q.status === "active") filter.$or = [{ status: "active" }, { status: { $exists: false }, isActive: true }];
    else filter.status = { $ne: "archived" };
    if (q.category) filter.categoryKey = String(q.category);
    const rows = (await this.gifts().find(filter).sort({ order: 1, coinPrice: 1 }).lean()) as Lean[];
    const used = await this.col("gifttransactions").aggregate([{ $group: { _id: "$giftId", n: { $sum: 1 } } }]).toArray();
    const usage = new Map(used.map((u: Lean) => [String(u._id), u.n]));
    return rows.map((g) => ({
      id: String(g._id),
      key: g.key ?? null,
      name: g.name,
      description: g.description,
      emoji: g.emoji,
      image: g.image,
      animation: g.animation,
      coinPrice: g.coinPrice,
      categoryKey: g.categoryKey ?? String(g.category ?? "").toLowerCase(),
      features: g.features ?? [],
      countries: g.countries ?? [],
      startsAt: g.startsAt ?? null,
      endsAt: g.endsAt ?? null,
      order: g.order ?? 0,
      status: g.status ?? (g.isActive === false ? "inactive" : "active"),
      timesSent: usage.get(String(g._id)) ?? 0,
    }));
  }

  async createGift(actor: Actor, body: Lean) {
    const data = wrap(() => cleanGift(body));
    if (await this.gifts().exists({ $or: [{ key: data.key }, { name: data.name }] })) throw new BadRequestException("A gift with this name or identifier already exists.");
    const status = data.status ?? "inactive";
    const doc = await this.gifts().create({
      ...data,
      emoji: data.emoji || "🎁",
      description: data.description || "Fockis gift",
      // Legacy required fields.
      category: "POPULAR",
      rarity: "COMMON",
      status,
      isActive: status === "active",
    });
    await this.gc.audit(actorId(actor), "gift.create", data.key, null, { ...data, status });
    return { id: String(doc._id) };
  }

  async updateGift(actor: Actor, id: string, body: Lean) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("Gift not found.");
    const before = (await this.gifts().findById(id).lean()) as Lean | null;
    if (!before) throw new NotFoundException("Gift not found.");
    const data = wrap(() => cleanGift(body, true));
    if (data.key && data.key !== before.key && (await this.gifts().exists({ key: data.key }))) throw new BadRequestException("That identifier is already used.");
    await this.gifts().updateOne({ _id: before._id }, { $set: data });
    const pick = (o: Lean) => Object.fromEntries(Object.keys(data).map((k) => [k, o[k] ?? null]));
    const action = data.status === "archived" ? "gift.archive" : data.status && data.status !== (before.status ?? (before.isActive ? "active" : "inactive")) ? `gift.${data.status === "active" ? "activate" : "deactivate"}` : data.coinPrice !== undefined && data.coinPrice !== before.coinPrice ? "gift.price" : "gift.update";
    await this.gc.audit(actorId(actor), action, before.key ?? String(before._id), pick(before), data, body?.reason ?? "");
    return { ok: true };
  }

  async reorderGifts(actor: Actor, ids: unknown) {
    const list = (Array.isArray(ids) ? ids : []).map(String).filter((x) => Types.ObjectId.isValid(x)).slice(0, 500);
    for (const [i, id] of list.entries()) await this.gifts().updateOne({ _id: new Types.ObjectId(id) }, { $set: { order: i } });
    await this.gc.audit(actorId(actor), "gift.reorder", "catalog", null, { count: list.length });
    return { ok: true };
  }

  /** Illustration upload: images only, re-encoded (metadata removed) and stored privately. */
  async uploadGiftImage(actor: Actor, id: string, file: { buffer?: Buffer; mimetype?: string; size?: number } | undefined, origin: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("Gift not found.");
    const gift = (await this.gifts().findById(id).lean()) as Lean | null;
    if (!gift) throw new NotFoundException("Gift not found.");
    if (!file?.buffer?.length) throw new BadRequestException("Choose an image.");
    if (file.buffer.length > 2 * 1024 * 1024) throw new BadRequestException("Images can be up to 2 MB.");
    const head = file.buffer.subarray(0, 12);
    const isPng = head[0] === 0x89 && head[1] === 0x50;
    const isJpg = head[0] === 0xff && head[1] === 0xd8;
    const isWebp = head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WEBP";
    if (!isPng && !isJpg && !isWebp) throw new BadRequestException("Use a PNG, JPG or WebP image.");
    let out: Buffer;
    try {
      out = await sanitizeImage(file.buffer);
    } catch {
      throw new BadRequestException("This image couldn't be read.");
    }
    const name = `${randomUUID()}.webp`;
    await this.storage.uploadBuffer(out, `gifts/${name}`, "image/webp");
    const url = `${origin.replace(/\/+$/, "")}/gifts-coins/media/${name}`;
    await this.gifts().updateOne({ _id: gift._id }, { $set: { image: url } });
    await this.gc.audit(actorId(actor), "gift.image", gift.key ?? String(gift._id), { image: gift.image ?? "" }, { image: url });
    return { image: url };
  }

  async mediaUrl(name: string) {
    if (!/^[0-9a-f-]{36}\.webp$/.test(name)) throw new NotFoundException();
    return this.storage.getSignedUrl(`gifts/${name}`, { expiresInSeconds: 3600, responseType: "image/webp" });
  }

  /* ================================================================ packages */

  async packageList() {
    return ((await this.gc.packages.find().sort({ order: 1, priceCents: 1 }).lean()) as Lean[]).map((p) => ({ ...p, id: String(p._id), _id: undefined, __v: undefined }));
  }

  async createPackage(actor: Actor, body: Lean) {
    const data = wrap(() => cleanPackage(body));
    if (await this.gc.packages.exists({ key: data.key })) throw new BadRequestException("A package with this identifier already exists.");
    if ((data.platforms ?? []).some((p: string) => p !== "web")) this.storeIdsRequired(data);
    await this.gc.packages.create({ ...data, status: data.status ?? "inactive" });
    await this.gc.audit(actorId(actor), "package.create", data.key, null, data);
    return this.packageList();
  }

  async updatePackage(actor: Actor, id: string, body: Lean) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("Package not found.");
    const before = (await this.gc.packages.findById(id).lean()) as Lean | null;
    if (!before) throw new NotFoundException("Package not found.");
    const data = wrap(() => cleanPackage(body, true));
    delete data.key; // identifiers are referenced by past payments
    const merged = { ...before, ...data };
    if ((merged.platforms ?? []).some((p: string) => p !== "web")) this.storeIdsRequired(merged);
    await this.gc.packages.updateOne({ _id: before._id }, { $set: data });
    const pick = (o: Lean) => Object.fromEntries(Object.keys(data).map((k) => [k, o[k] ?? null]));
    const priceChanged = (data.priceCents !== undefined && data.priceCents !== before.priceCents) || (data.coins !== undefined && data.coins !== before.coins) || (data.bonus !== undefined && data.bonus !== before.bonus);
    await this.gc.audit(actorId(actor), priceChanged ? "package.price" : "package.update", before.key, pick(before), data, body?.reason ?? "");
    return this.packageList();
  }

  /** In-app purchase products must exist in the stores before a package is offered in the apps. */
  private storeIdsRequired(p: Lean) {
    if (p.platforms.includes("ios") && !p.appleProductId) throw new BadRequestException("Add the App Store product ID before offering this package in the iOS app.");
    if (p.platforms.includes("android") && !p.googleProductId) throw new BadRequestException("Add the Google Play product ID before offering this package in the Android app.");
  }

  /* ================================================================ commissions */

  async policies() {
    const rows = (await this.gc.policies.find().sort({ version: -1 }).lean()) as Lean[];
    const current = await this.gc.policy();
    return { current, versions: rows.map((r) => ({ version: r.version, centsPer100Coins: r.centsPer100Coins, creatorShareBps: r.creatorShareBps, effectiveAt: r.effectiveAt, note: r.note, createdBy: r.createdBy })) };
  }

  previewPolicy(body: Lean) {
    const p = wrap(() => cleanPolicy(body, 0));
    const examples = [1, 100, 1000, 10_000].map((coins) => ({ coins, ...splitCoins(coins, p) }));
    return { policy: p, examples };
  }

  async publishPolicy(actor: Actor, body: Lean) {
    if (body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: "Confirm publishing this commission policy." });
    const last = (await this.gc.policies.findOne().sort({ version: -1 }).lean()) as Lean | null;
    const p = wrap(() => cleanPolicy(body, (last?.version ?? LEGACY_POLICY.version) + 1));
    const effectiveAt = body?.effectiveAt ? new Date(body.effectiveAt) : new Date();
    if (Number.isNaN(effectiveAt.getTime()) || effectiveAt.getTime() < Date.now() - 60_000) throw new BadRequestException("A policy can only take effect now or in the future; past gifts never change.");
    await this.gc.policies.create({ ...p, effectiveAt, createdBy: actorId(actor), note: String(body?.note ?? "").slice(0, 300) });
    await this.gc.audit(actorId(actor), "commission.publish", `v${p.version}`, last ? { version: last.version, centsPer100Coins: last.centsPer100Coins, creatorShareBps: last.creatorShareBps } : null, { ...p, effectiveAt }, body?.note ?? "");
    return this.policies();
  }

  /* ================================================================ users & wallets */

  async searchUsers(q: string) {
    const s = String(q ?? "").trim().slice(0, 80);
    if (s.length < 2) return [];
    const or: Lean[] = [{ username: new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i") }, { email: s.toLowerCase() }];
    if (Types.ObjectId.isValid(s)) or.push({ _id: new Types.ObjectId(s) });
    const users = (await this.col("users").find({ $or: or }, { projection: { username: 1, firstName: 1, lastName: 1, isActive: 1 } }).limit(20).toArray()) as Lean[];
    const wallets = (await this.col("wallets").find({ userId: { $in: users.map((u) => u._id) } }).toArray()) as Lean[];
    const w = new Map(wallets.map((x) => [String(x.userId), x]));
    return users.map((u) => ({ id: String(u._id), name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username, username: u.username, active: u.isActive !== false, coins: Number(w.get(String(u._id))?.coins ?? 0) }));
  }

  async userDetail(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("Account not found.");
    const uid = new Types.ObjectId(id);
    const u = await this.gc.userFacts(id);
    if (!u) throw new NotFoundException("Account not found.");
    const [wallet, sent, received, earning, restriction, prefs, risks] = await Promise.all([
      this.col("wallets").findOne({ userId: uid }),
      this.col("gifttransactions").aggregate([{ $match: { senderId: uid, status: { $nin: ["failed", "pending"] } } }, { $group: { _id: null, n: { $sum: { $ifNull: ["$quantity", 1] } }, coins: { $sum: "$coinsSpent" } } }]).toArray(),
      this.col("gifttransactions").aggregate([{ $match: { receiverId: uid, status: { $nin: ["failed", "pending"] } } }, { $group: { _id: null, n: { $sum: { $ifNull: ["$quantity", 1] } }, coins: { $sum: "$coinsSpent" } } }]).toArray(),
      this.col("creatorearnings").findOne({ creatorId: uid }),
      this.gc.restrictionOf(id),
      this.gc.prefsOf(id, u.createdAt),
      this.gc.risk.find({ userId: id }).sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    const W = (wallet ?? {}) as Lean;
    const E = (earning ?? {}) as Lean;
    return {
      user: { id: u.id, name: u.name, username: u.username, active: u.active, ageGroup: u.ageGroup, country: u.country },
      wallet: { coins: Number(W.coins ?? 0), totalPurchased: Number(W.totalPurchased ?? 0), totalSpent: Number(W.totalSpent ?? 0) },
      gifts: { sent: Number(sent[0]?.n ?? 0), sentCoins: Number(sent[0]?.coins ?? 0), received: Number(received[0]?.n ?? 0), receivedCoins: Number(received[0]?.coins ?? 0) },
      earnings: { pendingCents: Math.round(Number(E.pendingBalance ?? 0) * 100), availableCents: Math.round(Number(E.availableBalance ?? 0) * 100), withdrawnCents: Math.round(Number(E.totalWithdrawn ?? 0) * 100), payoutsEnabled: E.payoutsEnabled === true },
      // Shown so staff understand why gifting is unavailable; staff can't change a person's own choices.
      preferences: { sending: prefs.sending, receiving: prefs.receiving, audience: prefs.audience },
      restriction: restriction ? { sendBlocked: restriction.sendBlocked, receiveBlocked: restriction.receiveBlocked, monetizationSuspended: restriction.monetizationSuspended, earningsHold: restriction.earningsHold, reason: restriction.reason, updatedAt: restriction.updatedAt } : null,
      risks: (risks as Lean[]).map((r) => ({ reference: r.reference, category: r.category, status: r.status, createdAt: r.createdAt })),
    };
  }

  /**
   * Administrative restrictions. They never switch a person's own preferences
   * on or off, and they never remove earnings already recorded.
   */
  async restrict(actor: Actor, id: string, body: Lean) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("Account not found.");
    if (String(id) === actorId(actor)) throw new ForbiddenException("You can't change restrictions on your own account.");
    const reason = String(body?.reason ?? "").trim();
    if (reason.length < 3) throw new BadRequestException("Give a reason (it goes in the audit log).");
    const before = await this.gc.restrictionOf(id);
    const set: Lean = { reason: reason.slice(0, 300), updatedBy: actorId(actor) };
    for (const k of ["sendBlocked", "receiveBlocked", "monetizationSuspended", "earningsHold"]) if (typeof body?.[k] === "boolean") set[k] = body[k];
    await this.gc.restrictions.updateOne({ userId: new Types.ObjectId(id) }, { $set: set, $setOnInsert: { userId: new Types.ObjectId(id) } }, { upsert: true });
    await this.gc.audit(actorId(actor), "account.restriction", id, before ? { sendBlocked: before.sendBlocked, receiveBlocked: before.receiveBlocked, monetizationSuspended: before.monetizationSuspended, earningsHold: before.earningsHold } : null, set, reason);
    return this.userDetail(id);
  }

  /* ================================================================ transactions */

  private range(q: Lean) {
    const r: Lean = {};
    if (q.from && !Number.isNaN(Date.parse(q.from))) r.$gte = new Date(q.from);
    if (q.to && !Number.isNaN(Date.parse(q.to))) r.$lte = new Date(new Date(q.to).getTime() + 86_399_999);
    return Object.keys(r).length ? r : null;
  }

  private async userFilter(q: string | undefined) {
    if (!q) return null;
    if (Types.ObjectId.isValid(q)) return [new Types.ObjectId(q)];
    const rows = (await this.col("users").find({ username: String(q).replace(/^@/, "").toLowerCase() }, { projection: { _id: 1 } }).limit(5).toArray()) as Lean[];
    return rows.map((r) => r._id);
  }

  async giftTransactions(q: Lean, limit = 50) {
    const m: Lean = {};
    const r = this.range(q);
    if (r) m.createdAt = r;
    if (q.feature) m.feature = String(q.feature);
    if (q.status) m.status = q.status === "completed" ? { $in: ["completed", null] } : String(q.status);
    if (q.reference) m.reference = String(q.reference).toUpperCase();
    const users = await this.userFilter(q.user);
    if (users) m.$or = [{ senderId: { $in: users } }, { receiverId: { $in: users } }];
    const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
    const [rows, total] = await Promise.all([this.col("gifttransactions").find(m).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(), this.col("gifttransactions").countDocuments(m)]);
    const names = await this.names((rows as Lean[]).flatMap((g) => [g.senderId, g.receiverId]));
    return { total, page, pages: Math.max(1, Math.ceil(total / limit)), items: (rows as Lean[]).map((g) => this.giftRow(g, names)) };
  }

  async coinTransactions(q: Lean, limit = 50) {
    const m: Lean = {};
    const r = this.range(q);
    if (r) m.createdAt = r;
    if (q.type) m.type = String(q.type).toUpperCase();
    const users = await this.userFilter(q.user);
    if (users) m.userId = { $in: users };
    const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
    const [rows, total] = await Promise.all([this.col("cointransactions").find(m).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(), this.col("cointransactions").countDocuments(m)]);
    const names = await this.names((rows as Lean[]).map((c) => c.userId));
    return {
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      items: (rows as Lean[]).map((c) => ({
        id: String(c._id),
        user: names.get(String(c.userId)) ?? { id: String(c.userId), name: "Unknown", username: "" },
        type: c.type,
        amount: c.amount,
        description: c.description ?? "",
        // Payment references are shortened; full Stripe IDs stay in the database for finance staff with database access.
        reference: c.type === "PURCHASE" ? `PAY-${String(c.referenceId ?? "").slice(-8).toUpperCase()}` : String(c.referenceId ?? ""),
        priceCents: c.meta?.priceCents ?? null,
        createdAt: c.createdAt,
      })),
    };
  }

  async exportCsv(kind: "gifts" | "coins", q: Lean, actor: Actor) {
    const all: Lean[] = [];
    for (let page = 1; page <= 50; page++) {
      const r = kind === "gifts" ? await this.giftTransactions({ ...q, page }, 200) : await this.coinTransactions({ ...q, page }, 200);
      all.push(...r.items);
      if (page >= r.pages) break;
    }
    const lines =
      kind === "gifts"
        ? [["Reference", "Date", "Sender", "Recipient", "Gift", "Quantity", "Coins", "Feature", "Content", "Creator cents", "Platform cents", "Policy", "Status"], ...all.map((g) => [g.reference, g.createdAt, g.sender.username, g.recipient.username, g.giftName, g.quantity, g.coins, g.feature, g.content, g.creatorCents, g.platformCents, g.policyVersion, g.status])]
        : [["Reference", "Date", "User", "Type", "Coins", "Price cents", "Description"], ...all.map((c) => [c.reference, c.createdAt, c.user.username, c.type, c.amount, c.priceCents, c.description])];
    await this.gc.audit(actorId(actor), "export", kind, null, { rows: all.length, filters: q });
    return { filename: `fockis-${kind}-transactions-${new Date().toISOString().slice(0, 10)}.csv`, body: lines.map((l) => l.map(csvCell).join(",")).join("\n") };
  }

  /* ================================================================ reconciliation (read-only) */

  async reconciliation(page = 1) {
    const size = 200;
    const skip = (Math.max(1, Math.min(500, page)) - 1) * size;
    // 1. Wallet balance vs. the sum of its ledger entries.
    const walletRows = await this.col("wallets")
      .aggregate([
        { $sort: { _id: 1 } },
        { $skip: skip },
        { $limit: size },
        { $lookup: { from: "cointransactions", localField: "userId", foreignField: "userId", as: "l", pipeline: [{ $group: { _id: null, s: { $sum: "$amount" } } }] } },
        { $project: { userId: 1, coins: 1, ledger: { $ifNull: [{ $arrayElemAt: ["$l.s", 0] }, 0] } } },
        { $match: { $expr: { $ne: ["$coins", "$ledger"] } } },
      ])
      .toArray();
    // 2. Payments credited more than once (before the unique index existed).
    const duplicatePurchases = await this.col("cointransactions")
      .aggregate([{ $match: { type: "PURCHASE", referenceId: { $gt: "" } } }, { $group: { _id: "$referenceId", n: { $sum: 1 }, userId: { $first: "$userId" }, coins: { $sum: "$amount" } } }, { $match: { n: { $gt: 1 } } }, { $limit: 200 }])
      .toArray();
    // 3. Creator earnings: recorded vs. recomputed from gifts and withdrawals.
    const creators = await this.col("creatorearnings").find({}).sort({ _id: 1 }).skip(skip).limit(size).toArray();
    const creatorRows: Lean[] = [];
    for (const c of creators as Lean[]) {
      const uid = c.creatorId;
      const [legacy, recorded, paid] = await Promise.all([
        // Gifts sent before this release never created an earnings record; they were valued at 100 coins = $1.
        this.col("gifttransactions").aggregate([{ $match: { receiverId: uid, creatorCents: null, status: { $nin: ["failed", "pending", "reversed"] } } }, { $group: { _id: null, coins: { $sum: "$coinsSpent" } } }]).toArray(),
        this.col("earningstransactions").aggregate([{ $match: { creatorId: uid, type: "gift_received" } }, { $group: { _id: null, cents: { $sum: { $ifNull: ["$amountCents", { $round: [{ $multiply: ["$amount", 100] }, 0] }] } } } }]).toArray(),
        this.col("withdrawals").aggregate([{ $match: { userId: uid, status: { $in: ["paid", "processing", "pending"] } } }, { $group: { _id: null, cents: { $sum: { $round: [{ $multiply: ["$amount", 100] }, 0] } } } }]).toArray(),
      ]);
      const expected = Math.floor(Number(legacy[0]?.coins ?? 0)) + Number(recorded[0]?.cents ?? 0) - Number(paid[0]?.cents ?? 0);
      const onRecord = Math.round((Number(c.availableBalance ?? 0) + Number(c.pendingBalance ?? 0)) * 100);
      if (Math.abs(onRecord - expected) > 1) {
        creatorRows.push({ userId: String(uid), availableCents: Math.round(Number(c.availableBalance ?? 0) * 100), pendingCents: Math.round(Number(c.pendingBalance ?? 0) * 100), withdrawnCents: Number(paid[0]?.cents ?? 0), expectedCents: expected, differenceCents: onRecord - expected });
      }
    }
    const names = await this.names([...walletRows.map((w: Lean) => w.userId), ...creatorRows.map((c) => c.userId), ...duplicatePurchases.map((d: Lean) => d.userId)]);
    return {
      page,
      note: "Read-only. Nothing is changed by this report. Corrections need approval and are made as new compensating entries.",
      wallets: walletRows.map((w: Lean) => ({ user: names.get(String(w.userId)) ?? { id: String(w.userId) }, coins: w.coins, ledger: w.ledger, difference: w.coins - w.ledger })),
      duplicatePurchases: duplicatePurchases.map((d: Lean) => ({ reference: `PAY-${String(d._id).slice(-8).toUpperCase()}`, user: names.get(String(d.userId)) ?? { id: String(d.userId) }, credits: d.n, coins: d.coins })),
      creators: creatorRows.map((c) => ({ ...c, user: names.get(c.userId) ?? { id: c.userId } })),
      scanned: { wallets: size, creators: (creators as unknown[]).length },
    };
  }

  /* ================================================================ risk & audit */

  async riskList(q: Lean) {
    const m: Lean = {};
    if (q.status) m.status = String(q.status);
    return ((await this.gc.risk.find(m).sort({ createdAt: -1 }).limit(100).lean()) as Lean[]).map((r) => ({ reference: r.reference, category: r.category, userId: r.userId, transactionRef: r.transactionRef, status: r.status, resolution: r.resolution, assignedTo: r.assignedTo, createdAt: r.createdAt }));
  }

  async resolveRisk(actor: Actor, ref: string, body: Lean) {
    const status = ["reviewing", "resolved", "dismissed"].includes(body?.status) ? body.status : null;
    if (!status) throw new BadRequestException("Choose a status.");
    const before = (await this.gc.risk.findOne({ reference: ref }).lean()) as Lean | null;
    if (!before) throw new NotFoundException("Risk event not found.");
    await this.gc.risk.updateOne({ reference: ref }, { $set: { status, resolution: String(body?.resolution ?? "").slice(0, 500), assignedTo: actorId(actor) } });
    await this.gc.audit(actorId(actor), "risk.update", ref, { status: before.status }, { status, resolution: body?.resolution ?? "" }, body?.resolution ?? "");
    return this.riskList({});
  }

  async auditList(q: Lean) {
    const m: Lean = {};
    if (q.action) m.action = new RegExp(`^${String(q.action).replace(/[^a-z._]/g, "")}`);
    const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
    const [rows, total] = await Promise.all([this.gc.auditLog.find(m).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50).lean(), this.gc.auditLog.countDocuments(m)]);
    const names = await this.names((rows as Lean[]).map((r) => r.actorId));
    return { total, page, pages: Math.max(1, Math.ceil(total / 50)), items: (rows as Lean[]).map((r) => ({ id: String(r._id), actor: names.get(String(r.actorId)) ?? { id: r.actorId, name: r.actorId }, action: r.action, target: r.target, before: r.before, after: r.after, reason: r.reason, createdAt: r.createdAt })) };
  }
}
