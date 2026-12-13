import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { ageGroupOf } from "../age-assurance/age.rules";
import { EarningsService } from "../earnings/earnings.service";
import { WalletService } from "../wallet/wallet.service";
import { COIN_PACKAGES } from "../wallet/config/coin-packages";
import {
  CONTENT_TYPES,
  FEATURE_DEFAULT_ON,
  FEATURE_INFO,
  FEATURES,
  GLOBAL_DEFAULTS,
  GcInputError,
  LEGACY_POLICY,
  PREF_DEFAULTS,
  REASON_TEXT,
  WIRED_FEATURES,
  cleanPrefs,
  contentMode,
  evaluate,
  featureForPost,
  giftOffered,
  periodStart,
  receivingDefault,
  type CommissionPolicy,
  type ContentType,
  type Facts,
  type FeatureKey,
  type GlobalConfig,
  type Lean,
  type Reason,
  type UserPrefs,
} from "./gc.rules";
import { DEFAULT_CATEGORIES, GC_MODELS } from "./gc.schemas";

const oid = (v: unknown, what = "account") => {
  const s = String(v ?? "");
  if (!Types.ObjectId.isValid(s)) throw new BadRequestException(`Invalid ${what}.`);
  return new Types.ObjectId(s);
};

export interface ContentRef {
  type: ContentType;
  id: string;
}

export interface Target {
  recipientId?: string | null;
  feature?: FeatureKey | null;
  content?: ContentRef | null;
}

/** Resolved target: who receives, in which feature, for which content. */
export interface Resolved {
  recipientId: string;
  feature: FeatureKey;
  content: null | { type: ContentType; id: string; exists: boolean; ownerId: string; visibleTo: "everyone" | "friends" | "owner"; liveRoom?: string | null; postId?: string | null };
}

@Injectable()
export class GcService implements OnModuleInit {
  private readonly logger = new Logger("GiftsCoins");
  private cache: { at: number; config: GlobalConfig; features: Map<FeatureKey, Lean> } | null = null;

  constructor(
    @InjectConnection() readonly connection: Connection,
    @InjectModel(GC_MODELS.config) readonly configs: Model<any>,
    @InjectModel(GC_MODELS.feature) readonly features: Model<any>,
    @InjectModel(GC_MODELS.category) readonly categories: Model<any>,
    @InjectModel(GC_MODELS.pkg) readonly packages: Model<any>,
    @InjectModel(GC_MODELS.policy) readonly policies: Model<any>,
    @InjectModel(GC_MODELS.prefs) readonly prefs: Model<any>,
    @InjectModel(GC_MODELS.content) readonly contentPrefs: Model<any>,
    @InjectModel(GC_MODELS.restriction) readonly restrictions: Model<any>,
    @InjectModel(GC_MODELS.audit) readonly auditLog: Model<any>,
    @InjectModel(GC_MODELS.risk) readonly risk: Model<any>,
    readonly wallet: WalletService,
    readonly earnings: EarningsService,
  ) {}

  /* ================================================================ start-up */

  async onModuleInit() {
    try {
      await this.seed();
      const cfg = await this.config(true);
      this.earnings.setHoldDays(cfg.holdDays);
      this.earnings.setPayoutGate((userId) => this.payoutBlock(userId));
      this.wallet.setPurchaseGate((userId) => this.purchaseBlock(userId));
    } catch (e) {
      this.logger.error(`Gifts & Coins start-up failed: ${String(e)}`);
    }
  }

  /** Inserts starting data once; never overwrites what administrators changed. */
  async seed() {
    await this.configs.updateOne({ _id: "global" }, { $setOnInsert: { ...GLOBAL_DEFAULTS, optInSince: new Date(), seeded: [] } }, { upsert: true });
    for (const f of FEATURES) {
      await this.features.updateOne({ key: f }, { $setOnInsert: { key: f, sendEnabled: FEATURE_DEFAULT_ON[f], receiveEnabled: FEATURE_DEFAULT_ON[f], blockedCountries: [] } }, { upsert: true });
    }
    for (const c of DEFAULT_CATEGORIES) await this.categories.updateOne({ key: c.key }, { $setOnInsert: { ...c, active: true } }, { upsert: true });
    await this.policies.updateOne({ version: LEGACY_POLICY.version }, { $setOnInsert: { ...LEGACY_POLICY, effectiveAt: new Date(0), note: "Rate used before Gifts & Coins Management (100 coins = $1, 100% to creators)." } }, { upsert: true });
    // Copy the coin packages from the old configuration file into the database once.
    const cfg = (await this.configs.findById("global").lean()) as Lean;
    if (!cfg?.seeded?.includes("packages-v1")) {
      for (const [i, p] of COIN_PACKAGES.entries()) {
        await this.packages.updateOne(
          { key: p.id },
          { $setOnInsert: { key: p.id, name: p.name, coins: p.coins, bonus: p.bonus ?? 0, priceCents: Math.round(p.price * 100), currency: (p.currency ?? "usd").toLowerCase(), platforms: ["web"], order: i, popular: p.popular === true, status: "active" } },
          { upsert: true },
        );
      }
      await this.configs.updateOne({ _id: "global" }, { $addToSet: { seeded: "packages-v1" } });
    }
  }

  /* ================================================================ settings */

  async config(fresh = false): Promise<GlobalConfig> {
    return (await this.load(fresh)).config;
  }

  private async load(fresh = false) {
    if (!fresh && this.cache && Date.now() - this.cache.at < 10_000) return this.cache;
    const [c, fs] = await Promise.all([this.configs.findById("global").lean(), this.features.find().lean()]);
    const config = { ...GLOBAL_DEFAULTS, ...((c as Lean) ?? {}) } as GlobalConfig;
    const features = new Map<FeatureKey, Lean>();
    for (const f of fs as Lean[]) features.set(f.key, f);
    this.cache = { at: Date.now(), config, features };
    return this.cache;
  }

  invalidate() {
    this.cache = null;
  }

  async featureState(key: FeatureKey) {
    const f = (await this.load()).features.get(key);
    return { key, sendEnabled: f?.sendEnabled ?? FEATURE_DEFAULT_ON[key], receiveEnabled: f?.receiveEnabled ?? FEATURE_DEFAULT_ON[key], blockedCountries: (f?.blockedCountries ?? []) as string[] };
  }

  async policy(at = new Date()): Promise<CommissionPolicy> {
    const p = (await this.policies.findOne({ effectiveAt: { $lte: at } }).sort({ effectiveAt: -1, version: -1 }).lean()) as Lean | null;
    return p ? { version: p.version, centsPer100Coins: p.centsPer100Coins, creatorShareBps: p.creatorShareBps, currency: p.currency ?? "usd" } : LEGACY_POLICY;
  }

  /* ================================================================ accounts */

  users() {
    return this.connection.collection("users");
  }

  async userFacts(id: string) {
    const u = (await this.users().findOne({ _id: oid(id) }, { projection: { isActive: 1, birthDate: 1, countryCode: 1, createdAt: 1, username: 1, firstName: 1, lastName: 1, profilePicture: 1, following: 1, friends: 1 } })) as Lean | null;
    if (!u) return null;
    return {
      id: String(u._id),
      active: u.isActive !== false,
      ageGroup: ageGroupOf(u),
      country: String(u.countryCode ?? "").toUpperCase(),
      createdAt: u.createdAt,
      name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || "Fockis member",
      username: u.username ?? "",
      photo: u.profilePicture ?? "",
      following: ((u.following ?? []) as unknown[]).map(String),
      friends: ((u.friends ?? []) as unknown[]).map(String),
    };
  }

  /** Saved preferences, or the defaults for this account (receiving is opt-in for new accounts). */
  async prefsOf(userId: string, createdAt?: unknown): Promise<UserPrefs & { saved: boolean }> {
    const doc = (await this.prefs.findOne({ userId: oid(userId) }).lean()) as Lean | null;
    if (doc) {
      const { _id, userId: _u, createdAt: _c, updatedAt: _up, __v, ...rest } = doc;
      return { ...PREF_DEFAULTS, ...rest, features: { ...(rest.features ?? {}) }, saved: true };
    }
    const cfg = await this.config();
    let created = createdAt;
    if (created === undefined) created = ((await this.users().findOne({ _id: oid(userId) }, { projection: { createdAt: 1 } })) as Lean | null)?.createdAt;
    return { ...PREF_DEFAULTS, receiving: receivingDefault(created, cfg.optInSince), features: {}, saved: false };
  }

  async restrictionOf(userId: string) {
    return (await this.restrictions.findOne({ userId: oid(userId) }).lean()) as Lean | null;
  }

  async savePrefs(userId: string, body: Lean) {
    const current = await this.prefsOf(userId);
    let next: UserPrefs;
    try {
      next = cleanPrefs(body, current);
    } catch (e) {
      if (e instanceof GcInputError) throw new BadRequestException(e.message);
      throw e;
    }
    // A person can't turn on a feature an administrator switched off; their saved choice is kept for later.
    const { saved: _s, ...doc } = next as Lean;
    await this.prefs.updateOne({ userId: oid(userId) }, { $set: { ...doc, userId: oid(userId) } }, { upsert: true });
    return this.summary(userId, 30);
  }

  async blockSender(userId: string, senderId: string, block: boolean) {
    oid(senderId);
    const current = await this.prefsOf(userId);
    const list = new Set(current.blockedSenders);
    if (block) list.add(String(senderId));
    else list.delete(String(senderId));
    if (list.size > 1000) throw new BadRequestException("You've blocked the maximum number of accounts.");
    const { saved: _s, ...doc } = current as Lean;
    await this.prefs.updateOne({ userId: oid(userId) }, { $set: { ...doc, blockedSenders: [...list], userId: oid(userId) } }, { upsert: true });
    return { blockedSenders: [...list] };
  }

  /* ================================================================ content */

  /**
   * Finds who owns a piece of content and which feature it belongs to.
   * The client never decides the recipient of a post, wave or live gift.
   */
  async resolve(t: Target): Promise<Resolved> {
    const c = t.content;
    if (!c) {
      if (!t.recipientId) throw new BadRequestException("Choose who receives the gift.");
      return { recipientId: String(oid(t.recipientId)), feature: t.feature ?? "profile", content: null };
    }
    if (!(CONTENT_TYPES as readonly string[]).includes(c.type)) throw new BadRequestException("Unsupported content.");
    const id = String(c.id ?? "").slice(0, 80);
    if (c.type === "post" || c.type === "wave") {
      const post = Types.ObjectId.isValid(id) ? ((await this.connection.collection("posts").findOne({ _id: new Types.ObjectId(id) }, { projection: { user: 1, type: 1, groupId: 1, audience: 1, moderationStatus: 1, moderationRemovedAt: 1 } })) as Lean | null) : null;
      if (post) {
        const removed = Boolean(post.moderationRemovedAt) || ["removed", "hidden"].includes(String(post.moderationStatus ?? ""));
        return {
          recipientId: String(post.user),
          feature: featureForPost(post.type, post.groupId),
          content: { type: c.type, id, exists: !removed, ownerId: String(post.user), visibleTo: post.audience === "private" ? "owner" : post.audience === "friends" ? "friends" : "everyone", postId: id },
        };
      }
      if (c.type === "wave" && Types.ObjectId.isValid(id)) {
        const w = (await this.connection.collection("waves").findOne({ _id: new Types.ObjectId(id) }, { projection: { userId: 1 } })) as Lean | null;
        if (w) return { recipientId: String(w.userId), feature: "waves", content: { type: "wave", id, exists: true, ownerId: String(w.userId), visibleTo: "everyone" } };
      }
      return { recipientId: String(t.recipientId ?? ""), feature: c.type === "wave" ? "waves" : "home", content: { type: c.type, id, exists: false, ownerId: "", visibleTo: "everyone" } };
    }
    if (c.type === "live") {
      const q: Lean[] = [{ roomName: id }];
      if (Types.ObjectId.isValid(id)) q.push({ _id: new Types.ObjectId(id) });
      const live = (await this.connection.collection("live_streams").findOne({ $or: q }, { projection: { hostId: 1, status: 1, roomName: 1 } })) as Lean | null;
      if (!live) return { recipientId: String(t.recipientId ?? ""), feature: "live", content: { type: "live", id, exists: false, ownerId: "", visibleTo: "everyone" } };
      const host = String(live.hostId);
      let owner = host;
      // A consenting guest who is on stage can receive gifts too.
      if (t.recipientId && String(t.recipientId) !== host) {
        const guest = await this.connection.collection("live_guests").findOne({ streamId: { $in: [String(live._id), String(live.roomName ?? "")] }, guestUserId: String(t.recipientId), status: { $in: ["accepted", "connected"] } });
        if (guest) owner = String(t.recipientId);
      }
      return { recipientId: owner, feature: "live", content: { type: "live", id: String(live._id), exists: live.status === "live", ownerId: owner, visibleTo: "everyone", liveRoom: String(live._id) } };
    }
    if (c.type === "profile") {
      const rid = String(oid(t.recipientId ?? id));
      return { recipientId: rid, feature: "profile", content: null };
    }
    // Other content types belong to features that aren't wired yet; they stay unavailable.
    return { recipientId: String(t.recipientId ?? ""), feature: t.feature ?? "home", content: { type: c.type, id, exists: false, ownerId: "", visibleTo: "everyone" } };
  }

  async contentPref(type: string, id: string) {
    return contentMode(((await this.contentPrefs.findOne({ contentType: type, contentId: String(id) }).lean()) as Lean | null)?.mode);
  }

  async setContentPref(ownerId: string, type: string, id: string, mode: string) {
    if (!["post", "wave", "live"].includes(type)) throw new BadRequestException("Gift settings for this content aren't available yet.");
    const r = await this.resolve({ content: { type: type as ContentType, id } });
    if (!r.content?.exists && type !== "live") throw new NotFoundException("That content wasn't found.");
    if (r.content?.ownerId !== String(ownerId)) throw new ForbiddenException("Only the owner can change gift settings for this content.");
    const m = contentMode(mode);
    await this.contentPrefs.updateOne({ contentType: type, contentId: String(r.content!.id) }, { $set: { ownerId: oid(ownerId), contentType: type, contentId: String(r.content!.id), mode: m } }, { upsert: true });
    return { contentType: type, contentId: r.content!.id, mode: m };
  }

  /* ================================================================ eligibility */

  /**
   * Loads every fact the permission hierarchy needs and evaluates it.
   * Used to decide whether a gift button is shown, and again — fresh, without
   * cache — immediately before coins are taken.
   */
  async check(senderId: string | null, t: Target, spend?: Facts["spend"], fresh = false): Promise<{ reason: Reason; resolved: Resolved; facts: Facts | null }> {
    const resolved = await this.resolve(t);
    const { config } = await this.load(fresh);
    const feature = await this.featureState(resolved.feature);
    if (!resolved.recipientId || !Types.ObjectId.isValid(resolved.recipientId)) return { reason: "content_unavailable", resolved, facts: null };
    const [recipient, sender] = await Promise.all([this.userFacts(resolved.recipientId), senderId ? this.userFacts(senderId) : Promise.resolve(null)]);
    if (!recipient) return { reason: "recipient_inactive", resolved, facts: null };
    const [rPrefs, rRestr, sPrefs, sRestr] = await Promise.all([
      this.prefsOf(recipient.id, recipient.createdAt),
      this.restrictionOf(recipient.id),
      sender ? this.prefsOf(sender.id, sender.createdAt) : Promise.resolve(PREF_DEFAULTS),
      sender ? this.restrictionOf(sender.id) : Promise.resolve(null),
    ]);
    const relation = sender ? await this.relation(sender, recipient) : { blocked: false, follows: false, friends: false };
    let content: Facts["content"] = null;
    if (resolved.content) {
      let mode = resolved.content.exists ? await this.contentPref(resolved.content.type, resolved.content.id) : "default";
      // Waves stored as posts can be configured under either name.
      if (mode === "default" && resolved.content.type === "wave") mode = await this.contentPref("post", resolved.content.id);
      const visible = resolved.content.visibleTo === "everyone" || (resolved.content.visibleTo === "friends" && relation.friends) || (sender && sender.id === resolved.content.ownerId);
      content = { exists: resolved.content.exists && Boolean(visible), ownerId: resolved.content.ownerId, mode };
    }
    const facts: Facts = {
      global: config,
      feature,
      sender: sender ? { id: sender.id, active: sender.active, ageGroup: sender.ageGroup, country: sender.country, prefs: sPrefs, restriction: sRestr } : null,
      recipient: { id: recipient.id, active: recipient.active, ageGroup: recipient.ageGroup, country: recipient.country, prefs: rPrefs, restriction: rRestr },
      content,
      relation,
      spend,
    };
    return { reason: evaluate(facts), resolved, facts };
  }

  private async relation(sender: { id: string; following: string[]; friends: string[] }, recipient: { id: string; friends: string[] }) {
    const a = new Types.ObjectId(sender.id);
    const b = new Types.ObjectId(recipient.id);
    const [friendship, follow] = await Promise.all([
      this.connection.collection("friendships").findOne({ $or: [{ requester: a, receiver: b }, { requester: b, receiver: a }] }, { projection: { status: 1 } }),
      sender.following.includes(recipient.id) ? Promise.resolve(true) : this.connection.collection("follows").findOne({ followerId: a, followingId: b }, { projection: { _id: 1 } }),
    ]);
    const blocked = (friendship as Lean | null)?.status === "blocked";
    const friends = (friendship as Lean | null)?.status === "accepted" || sender.friends.includes(recipient.id) || recipient.friends.includes(sender.id);
    return { blocked, follows: Boolean(follow), friends };
  }

  /** Public answer for the gift button: allowed, or a plain-language reason. */
  async eligibility(senderId: string | null, t: Target) {
    try {
      const r = await this.check(senderId, t);
      const cfg = await this.config();
      return {
        allowed: r.reason === "ok",
        reason: r.reason === "ok" ? null : r.reason,
        message: r.reason === "ok" ? null : REASON_TEXT[r.reason],
        feature: r.resolved.feature,
        recipientId: r.reason === "ok" || r.reason === "balance" ? r.resolved.recipientId : null,
        animations: cfg.animationsEnabled,
      };
    } catch (e) {
      if (e instanceof BadRequestException || e instanceof NotFoundException) return { allowed: false, reason: "content_unavailable", message: REASON_TEXT.content_unavailable, feature: null, recipientId: null, animations: false };
      throw e;
    }
  }

  /* ================================================================ guards used by wallet & earnings */

  async purchaseBlock(userId: string): Promise<string | null> {
    const cfg = await this.config(true);
    if (!cfg.enabled || !cfg.purchasesEnabled) return "Coin purchases are paused on Fockis right now.";
    const u = await this.userFacts(userId);
    if (!u || !u.active) return "Your account can't buy coins.";
    if (u.ageGroup === "teen" || u.ageGroup === "under_minimum") return "Coins are available to members 18 and older.";
    if (cfg.unknownAge === "block" && u.ageGroup === "unknown") return "Add your date of birth in Settings to buy coins.";
    if (u.country && cfg.blockedCountries.includes(u.country)) return "Coins aren't available in your country yet.";
    return null;
  }

  async payoutBlock(userId: string): Promise<string | null> {
    const cfg = await this.config(true);
    if (!cfg.payoutRequestsEnabled) return "New payout requests are paused on Fockis right now. Your earnings are safe.";
    const r = await this.restrictionOf(userId);
    if (r?.earningsHold) return "Payouts are on hold for your account. Contact Fockis Support.";
    if (r?.monetizationSuspended) return "Monetization is suspended on your account. Contact Fockis Support.";
    return null;
  }

  /* ================================================================ user summary */

  async summary(userId: string, days = 30) {
    const u = await this.userFacts(userId);
    if (!u) throw new NotFoundException("Account not found.");
    const [cfg, prefs, restriction] = await Promise.all([this.load(), this.prefsOf(userId, u.createdAt), this.restrictionOf(userId)]);
    const since = periodStart(days);
    const uid = new Types.ObjectId(userId);
    const gtx = this.connection.collection("gifttransactions");
    const [w, sent, received, earning, catalog] = await Promise.all([
      this.connection.collection("wallets").findOne({ userId: uid }),
      gtx.aggregate([{ $match: { senderId: uid, createdAt: { $gte: since }, status: { $nin: ["failed", "pending", "reversed"] } } }, { $group: { _id: null, n: { $sum: { $ifNull: ["$quantity", 1] } }, coins: { $sum: "$coinsSpent" } } }]).toArray(),
      gtx.aggregate([{ $match: { receiverId: uid, createdAt: { $gte: since }, status: { $nin: ["failed", "pending", "reversed"] } } }, { $group: { _id: null, n: { $sum: { $ifNull: ["$quantity", 1] } }, coins: { $sum: "$coinsSpent" } } }]).toArray(),
      this.connection.collection("creatorearnings").findOne({ creatorId: uid }),
      this.catalog(null, u.country),
    ]);
    const minor = u.ageGroup === "teen" || u.ageGroup === "under_minimum";
    const { saved, ...p } = prefs as Lean;
    return {
      prefs: { ...p, saved },
      features: FEATURES.map((k) => {
        const f = cfg.features.get(k);
        const on = Boolean(f?.receiveEnabled ?? FEATURE_DEFAULT_ON[k]) && Boolean(f?.sendEnabled ?? FEATURE_DEFAULT_ON[k]);
        return { key: k, ...FEATURE_INFO[k], available: on && cfg.config.enabled && cfg.config.receivingEnabled, wired: WIRED_FEATURES.includes(k) };
      }),
      platform: {
        enabled: cfg.config.enabled,
        sending: cfg.config.enabled && cfg.config.sendingEnabled,
        receiving: cfg.config.enabled && cfg.config.receivingEnabled,
        purchases: cfg.config.enabled && cfg.config.purchasesEnabled,
        animations: cfg.config.animationsEnabled,
        highValueCoins: cfg.config.highValueCoins,
        maxQuantity: cfg.config.maxQuantity,
      },
      eligibility: {
        minor,
        restricted: Boolean(restriction?.sendBlocked || restriction?.receiveBlocked || restriction?.monetizationSuspended),
        sendBlocked: Boolean(restriction?.sendBlocked),
        receiveBlocked: Boolean(restriction?.receiveBlocked || restriction?.monetizationSuspended),
        message: minor ? "Gifts and coins are available to members 18 and older." : restriction?.sendBlocked || restriction?.receiveBlocked ? "Some gifting features are restricted on your account. Contact Fockis Support." : null,
      },
      wallet: {
        coins: Number((w as Lean | null)?.coins ?? 0),
        periodDays: Math.min(Math.max(days, 1), 366),
        giftsSent: Number(sent[0]?.n ?? 0),
        coinsSent: Number(sent[0]?.coins ?? 0),
        giftsReceived: Number(received[0]?.n ?? 0),
        coinsReceived: Number(received[0]?.coins ?? 0),
        // Creator earnings are money owed to the creator, separate from purchased coins.
        earnings: {
          pending: Math.round(Number((earning as Lean | null)?.pendingBalance ?? 0) * 100),
          available: Math.round(Number((earning as Lean | null)?.availableBalance ?? 0) * 100),
          currency: String((earning as Lean | null)?.currency ?? "usd").toUpperCase(),
        },
      },
      catalog: catalog.slice(0, 8),
    };
  }

  /* ================================================================ catalog */

  async catalog(feature: FeatureKey | null, country = "") {
    const gifts = this.connection.models.Gift as Model<any> | undefined;
    if (!gifts) return [];
    const [rows, cats] = await Promise.all([gifts.find({ isActive: true, status: { $ne: "archived" } }).sort({ order: 1, coinPrice: 1 }).lean(), this.categories.find({ active: true }).sort({ order: 1 }).lean()]);
    const catKeys = new Map((cats as Lean[]).map((c) => [c.key, c]));
    return (rows as Lean[])
      .filter((g) => giftOffered(g, feature, country))
      .map((g) => {
        const key = g.categoryKey ?? String(g.category ?? "").toLowerCase();
        return { id: String(g._id), key: g.key ?? null, name: g.name, emoji: g.emoji ?? "", image: g.image ?? "", animation: g.animation ?? "", coinPrice: g.coinPrice, category: catKeys.has(key) ? key : null, categoryName: catKeys.get(key)?.name ?? null };
      });
  }

  async categoryList() {
    return ((await this.categories.find({ active: true }).sort({ order: 1 }).lean()) as Lean[]).map((c) => ({ key: c.key, name: c.name, icon: c.icon }));
  }

  /* ================================================================ history */

  async history(userId: string, q: Lean) {
    const uid = oid(userId);
    const tab = ["sent", "received"].includes(q.tab) ? q.tab : "all";
    const match: Lean = tab === "sent" ? { senderId: uid } : tab === "received" ? { receiverId: uid } : { $or: [{ senderId: uid }, { receiverId: uid }] };
    if (q.feature && (FEATURES as readonly string[]).includes(q.feature)) match.feature = q.feature;
    if (q.status && ["completed", "failed", "reversed", "pending"].includes(q.status)) match.status = q.status === "completed" ? { $in: ["completed", null] } : q.status;
    if (q.gift && Types.ObjectId.isValid(String(q.gift))) match.giftId = new Types.ObjectId(String(q.gift));
    const range: Lean = {};
    if (q.from && !Number.isNaN(Date.parse(q.from))) range.$gte = new Date(q.from);
    if (q.to && !Number.isNaN(Date.parse(q.to))) range.$lte = new Date(new Date(q.to).getTime() + 86_399_999);
    if (Object.keys(range).length) match.createdAt = range;
    // Received gifts only appear once they completed (a failed send is the sender's business).
    if (tab === "received") match.status = match.status ?? { $nin: ["failed", "pending"] };
    const page = Math.max(1, Math.min(500, Number(q.page) || 1));
    const size = 25;
    const col = this.connection.collection("gifttransactions");
    const [rows, total] = await Promise.all([col.find(match).sort({ createdAt: -1 }).skip((page - 1) * size).limit(size).toArray(), col.countDocuments(match)]);
    const ids = new Set<string>();
    for (const r of rows as Lean[]) {
      ids.add(String(r.senderId));
      ids.add(String(r.receiverId));
    }
    const people = await this.users()
      .find({ _id: { $in: [...ids].filter((x) => Types.ObjectId.isValid(x)).map((x) => new Types.ObjectId(x)) } }, { projection: { username: 1, firstName: 1, lastName: 1, profilePicture: 1 } })
      .toArray();
    const byId = new Map((people as Lean[]).map((p) => [String(p._id), p]));
    const person = (id: string) => {
      const p = byId.get(id);
      return { id, name: p ? [p.firstName, p.lastName].filter(Boolean).join(" ") || p.username : "Fockis member", username: p?.username ?? "", photo: p?.profilePicture ?? "" };
    };
    return {
      total,
      page,
      pages: Math.max(1, Math.ceil(total / size)),
      items: (rows as Lean[]).map((r) => {
        const outgoing = String(r.senderId) === String(uid);
        const failed = r.status === "failed";
        return {
          id: String(r._id),
          reference: r.reference ?? `GFT-${String(r._id).slice(-8).toUpperCase()}`,
          direction: outgoing ? "sent" : "received",
          giftName: r.giftName ?? "Gift",
          emoji: r.emoji ?? "",
          quantity: r.quantity ?? 1,
          coins: r.coinsSpent,
          feature: r.feature ?? (r.liveId ? "live" : r.postId ? "home" : null),
          content: r.contentType ? { type: r.contentType, id: r.contentId } : r.postId ? { type: "post", id: String(r.postId) } : r.liveId ? { type: "live", id: r.liveId } : null,
          person: person(String(outgoing ? r.receiverId : r.senderId)),
          status: r.status ?? "completed",
          failureReason: outgoing && failed ? (r.failureReason ?? null) : null,
          createdAt: r.createdAt,
        };
      }),
    };
  }

  /** Wallet ledger for the signed-in person (purchases, gifts, refunds). */
  async walletHistory(userId: string, q: Lean) {
    const uid = oid(userId);
    const match: Lean = { userId: uid };
    if (q.type && ["PURCHASE", "GIFT_SENT", "REFUND", "BONUS", "CONTENT_PURCHASE"].includes(q.type)) match.type = q.type;
    const page = Math.max(1, Math.min(500, Number(q.page) || 1));
    const col = this.connection.collection("cointransactions");
    const [rows, total] = await Promise.all([col.find(match).sort({ createdAt: -1 }).skip((page - 1) * 25).limit(25).toArray(), col.countDocuments(match)]);
    return {
      total,
      page,
      pages: Math.max(1, Math.ceil(total / 25)),
      items: (rows as Lean[]).map((r) => ({
        id: String(r._id),
        type: r.type,
        amount: r.amount,
        description: r.description ?? "",
        // Stripe identifiers are shortened; nothing sensitive is returned.
        reference: r.type === "PURCHASE" ? `PAY-${String(r.referenceId ?? "").slice(-8).toUpperCase()}` : String(r.referenceId ?? "").startsWith("GFT-") ? r.referenceId : "",
        createdAt: r.createdAt,
      })),
    };
  }

  /* ================================================================ audit & risk */

  async audit(actorId: string, action: string, target: string, before: unknown, after: unknown, reason = "", requestRef = "") {
    await this.auditLog.create({ actorId, action, target, before: before ?? null, after: after ?? null, reason: String(reason ?? "").slice(0, 500), requestRef });
  }

  async flag(category: string, userId: string | null, transactionRef: string, details: Lean) {
    const ref = `RSK-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    try {
      await this.risk.create({ reference: ref, category, userId, transactionRef, details });
    } catch (e) {
      this.logger.warn(`Couldn't record risk event: ${String(e)}`);
    }
    return ref;
  }

  /** Open risk events on an account stop new gifts until reviewed. */
  async riskHold(userId: string) {
    return Boolean(await this.risk.exists({ userId, status: { $in: ["open", "reviewing"] }, category: { $in: ["chargeback", "unauthorized"] } }));
  }
}
