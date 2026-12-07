/**
 * ws.access.service.ts — Personal Workspace entitlements and usage.
 *
 * One place decides whether a user may view or change something in the
 * workspace. Every API endpoint, the meeting save workflow, the scheduler
 * (at execution time) and the online-meeting integration call it.
 *
 * Precedence (first matching rule wins):
 *   1. Workspace disabled (global or mode "disabled")          → no access
 *   2. Scheduled restriction / maintenance                      → read only
 *   3. Not yet activated (activation date)                      → no access (staff excepted)
 *   4. User suspended                                           → no access
 *      User revoked                                             → read only (records kept)
 *   5. Availability "admins" / "selected" without grant         → no access
 *   6. Feature disabled, or a feature it depends on disabled    → unavailable
 *   7. Feature explicitly restricted for this user              → unavailable
 *   8. Active individual grant (not expired) / subscription exception → allowed
 *   9. Access mode: free | read_only | subscription_entry | subscription_save |
 *      limited_free | trial | admins | selected
 *   10. Usage limits (atomic, per user)                          → checked on create
 *
 * Subscriptions are read through the existing SubscriptionsService (the
 * same backend verification as the rest of Fockis); plans and prices come
 * from the existing subscription_plan_configs collection.
 */

import { HttpException, HttpStatus, Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { registerPlanCapacityResolver } from "../meetings/meeting-capacity";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { SubscriptionsService } from "../subscriptions/services/subscription.service";
import { SubscriptionPlanConfig } from "../subscriptions/schemas/subscription-plan.schema";
import { isSuperAdmin, normalizeRole, type Actor } from "../reports/utils/actor";
import { WS_FEATURES, WS_FEATURE_KEYS, WS_LIMITS, type WsFeature, type WsLimitKey, type WsVisibility } from "./ws.constants";
import { WS_MODELS, type Lean } from "./ws.schemas";

export type Intent = "view" | "write";

export interface Decision {
  allowed: boolean;
  code: string;
  message: string;
  visibility: WsVisibility | "visible";
  /** True when an eligible subscription would allow it. */
  subscriptionWouldAllow: boolean;
}

const OK: Decision = { allowed: true, code: "OK", message: "", visibility: "visible", subscriptionWouldAllow: false };
const ACTIVE_STATUSES = new Set(["ACTIVE", "TRIALING"]);

const MESSAGES: Record<string, string> = {
  WORKSPACE_DISABLED: "Personal Workspace is currently unavailable.",
  MAINTENANCE: "Personal Workspace is in maintenance. Your records are safe and can be viewed.",
  NOT_YET_AVAILABLE: "Personal Workspace is not available yet.",
  ACCESS_SUSPENDED: "Your Personal Workspace access is suspended. Contact Fockis support.",
  ACCESS_REVOKED: "Your Personal Workspace access was removed. Your records remain available to view.",
  ADMINS_ONLY: "Personal Workspace is being tested by Fockis administrators.",
  SELECTED_ONLY: "Personal Workspace is available to selected users only.",
  FEATURE_DISABLED: "This feature is currently unavailable.",
  DEPENDENCY_DISABLED: "This feature is unavailable because a feature it needs is turned off.",
  FEATURE_RESTRICTED: "This feature is not available on your account.",
  READ_ONLY: "Personal Workspace is read-only at the moment.",
  SUBSCRIPTION_REQUIRED: "An eligible Fockis subscription is required.",
  FREE_LIMIT_REACHED: "You have used all free activities. An eligible subscription is required to continue.",
  TRIAL_ENDED: "Your free trial has ended. An eligible subscription is required to continue.",
  LIMIT_REACHED: "You have reached the limit of your plan.",
};

export function isStaff(actor: Actor | null | undefined): boolean {
  return Boolean(actor && (isSuperAdmin(actor) || ["admin", "super_admin"].includes(normalizeRole(actor.role))));
}

export const monthPeriod = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

@Injectable()
export class WsAccessService implements OnModuleInit, OnModuleDestroy {
  /** Plan entitlement "Fockis Meeting participants per meeting" is the plan limit for every Fockis Meeting. */
  onModuleInit(): void {
    registerPlanCapacityResolver((userId) => this.limitFor(userId, "meeting_participants"));
  }

  onModuleDestroy(): void {
    registerPlanCapacityResolver(null);
  }

  private cache: { at: number; cfg: Lean } | null = null;

  constructor(
    @InjectModel(WS_MODELS.config) private readonly configModel: Model<Lean>,
    @InjectModel(WS_MODELS.access) private readonly accessModel: Model<Lean>,
    @InjectModel(WS_MODELS.usage) private readonly usageModel: Model<Lean>,
    @InjectModel(SubscriptionPlanConfig.name) private readonly planModel: Model<Lean>,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  /* ================================================================= config */

  /** Global configuration (cached 10 s; changes apply without redeploying). */
  async config(fresh = false): Promise<Lean> {
    if (!fresh && this.cache && Date.now() - this.cache.at < 10_000) return this.cache.cfg;
    let cfg = (await this.configModel.findOne({ key: "global" }).lean().exec()) as Lean | null;
    if (!cfg) {
      // First run: the workspace starts free and public with every feature on.
      await this.configModel.updateOne({ key: "global" }, { $setOnInsert: { key: "global" } }, { upsert: true }).exec();
      cfg = (await this.configModel.findOne({ key: "global" }).lean().exec()) as Lean;
    }
    this.cache = { at: Date.now(), cfg };
    return cfg;
  }

  invalidate() {
    this.cache = null;
  }

  featureConfig(cfg: Lean, f: WsFeature): { enabled: boolean; visibility: WsVisibility } {
    const c = (cfg.features ?? {})[f] ?? {};
    return { enabled: c.enabled !== false, visibility: (c.visibility as WsVisibility) || "locked" };
  }

  /* ================================================================ subject */

  async userAccess(userId: string): Promise<Lean | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    return (await this.accessModel.findOne({ userId: new Types.ObjectId(userId) }).lean().exec()) as Lean | null;
  }

  /** Current plan and whether it is active — the existing subscription record. */
  async subscription(userId: string): Promise<{ plan: string; status: string; active: boolean; periodEnd: Date | null; cancelAtPeriodEnd: boolean }> {
    try {
      const s = (await this.subscriptions.getSubscription(userId)) as Lean;
      const status = String(s?.status ?? "EXPIRED");
      const ended = s?.currentPeriodEnd && new Date(s.currentPeriodEnd).getTime() < Date.now() && status !== "ACTIVE" && status !== "TRIALING";
      return { plan: String(s?.plan ?? "BASIC"), status, active: ACTIVE_STATUSES.has(status) && !ended, periodEnd: s?.currentPeriodEnd ?? null, cancelAtPeriodEnd: Boolean(s?.cancelAtPeriodEnd) };
    } catch {
      return { plan: "BASIC", status: "UNKNOWN", active: false, periodEnd: null, cancelAtPeriodEnd: false };
    }
  }

  entitledByPlan(cfg: Lean, plan: string, active: boolean, f: WsFeature): boolean {
    if (!active) return false;
    const p = (cfg.plans ?? {})[plan];
    return Array.isArray(p?.features) && p.features.includes(f);
  }

  /** Plans (from the existing plan configuration) whose workspace entitlements include every feature. */
  async eligiblePlans(features: WsFeature[]): Promise<Lean[]> {
    const cfg = await this.config();
    const plans = (await this.planModel.find({ active: true }).sort({ displayOrder: 1 }).lean().exec()) as Lean[];
    return plans
      .filter((p) => features.every((f) => ((cfg.plans ?? {})[p.plan]?.features ?? []).includes(f)))
      .map((p) => ({
        plan: p.plan,
        name: p.name,
        description: p.description,
        monthlyPrice: p.monthlyPrice,
        yearlyPrice: p.yearlyPrice,
        currency: p.currency,
        popular: Boolean(p.popular),
        limits: (cfg.plans ?? {})[p.plan]?.limits ?? {},
      }));
  }

  /* =============================================================== decision */

  async decide(actor: Actor, userId: string, feature: WsFeature | null, intent: Intent, ctx?: { cfg?: Lean; acc?: Lean | null; sub?: Awaited<ReturnType<WsAccessService["subscription"]>> }): Promise<Decision> {
    const cfg = ctx?.cfg ?? (await this.config());
    const acc = ctx && "acc" in ctx ? ctx.acc : await this.userAccess(userId);
    const now = Date.now();
    const staff = isStaff(actor);
    const deny = (code: string, visibility: Decision["visibility"] = "locked", subscriptionWouldAllow = false): Decision => ({ allowed: false, code, message: MESSAGES[code] ?? code, visibility, subscriptionWouldAllow });

    if (cfg.availability === "disabled" || cfg.mode === "disabled") return deny("WORKSPACE_DISABLED", "unavailable");
    const restricted = cfg.restrictFrom && new Date(cfg.restrictFrom).getTime() <= now && (!cfg.restrictUntil || new Date(cfg.restrictUntil).getTime() > now);
    if (cfg.availability === "maintenance" || restricted) return intent === "view" ? OK : deny("MAINTENANCE", "read_only");
    if (cfg.activateAt && new Date(cfg.activateAt).getTime() > now && !staff) return deny("NOT_YET_AVAILABLE", "unavailable");
    if (acc?.status === "suspended") return deny("ACCESS_SUSPENDED", "unavailable");
    if (acc?.status === "revoked") return intent === "view" ? OK : deny("ACCESS_REVOKED", "read_only");
    const grant = acc?.status === "granted" && (!acc.expiresAt || new Date(acc.expiresAt).getTime() > now);
    if (cfg.availability === "admins" && !staff && !grant) return deny("ADMINS_ONLY", "unavailable");
    if (cfg.availability === "selected" && !staff && !grant) return deny("SELECTED_ONLY", "unavailable");

    if (feature) {
      const fc = this.featureConfig(cfg, feature);
      if (!fc.enabled) return deny("FEATURE_DISABLED", fc.visibility === "hidden" ? "hidden" : "unavailable");
      const def = WS_FEATURES.find((x) => x.key === feature);
      if (def?.depends.some((d) => !this.featureConfig(cfg, d as WsFeature).enabled)) return deny("DEPENDENCY_DISABLED", "unavailable");
      if ((acc?.denyFeatures ?? []).includes(feature)) return deny("FEATURE_RESTRICTED", "unavailable");
      if (grant && (!(acc?.allowFeatures ?? []).length || acc!.allowFeatures.includes(feature))) return OK;
    } else if (grant) return OK;
    if (acc?.subscriptionException) return OK;

    const mode = String(cfg.mode ?? "free");
    if (mode === "free") return OK;
    if (mode === "admins") return staff ? OK : deny("ADMINS_ONLY", "unavailable");
    if (mode === "selected") return deny("SELECTED_ONLY", "unavailable");
    if (mode === "read_only") return intent === "view" ? OK : deny("READ_ONLY", "read_only");

    // Subscription-based modes. The entry check (feature null) only concerns
    // "subscription required on entry"; every other mode lets people in.
    const sub = ctx?.sub ?? (await this.subscription(userId));
    const vis = feature ? this.featureConfig(cfg, feature).visibility : "locked";
    const entitled = feature ? this.entitledByPlan(cfg, sub.plan, sub.active, feature) : WS_FEATURE_KEYS.some((f) => this.entitledByPlan(cfg, sub.plan, sub.active, f));
    if (entitled) return OK;

    if (mode === "subscription_entry") return deny("SUBSCRIPTION_REQUIRED", vis, true);
    if (mode === "subscription_save") return intent === "view" ? { ...OK, visibility: vis, code: "SUBSCRIPTION_ON_SAVE" } : deny("SUBSCRIPTION_REQUIRED", vis, true);
    if (mode === "limited_free") {
      if (intent === "view") return OK;
      const used = await this.used(userId, "free_activities");
      return used < Number(cfg.freeActivities ?? 0) ? OK : deny("FREE_LIMIT_REACHED", vis, true);
    }
    if (mode === "trial") {
      const started = acc?.trialStartedAt ? new Date(acc.trialStartedAt).getTime() : now;
      const active = now < started + Number(cfg.trialDays ?? 0) * 86_400_000;
      if (active) return OK;
      return intent === "view" ? OK : deny("TRIAL_ENDED", vis, true);
    }
    return deny("WORKSPACE_DISABLED", "unavailable");
  }

  /** Throws a structured 402 / 403 the frontend turns into the right dialog. */
  async require(actor: Actor, userId: string, features: WsFeature[], intent: Intent = "write"): Promise<void> {
    const cfg = await this.config();
    const acc = await this.userAccess(userId);
    const sub = await this.subscription(userId);
    const entry = await this.decide(actor, userId, null, intent === "write" ? "view" : intent, { cfg, acc, sub });
    if (!entry.allowed) throw this.error(entry, []);
    const denied: { feature: WsFeature; d: Decision }[] = [];
    for (const f of features) {
      const d = await this.decide(actor, userId, f, intent, { cfg, acc, sub });
      if (!d.allowed) denied.push({ feature: f, d });
    }
    if (!denied.length) {
      if (intent === "write") await this.markFirstUse(userId, cfg);
      return;
    }
    throw this.error(denied[0].d, denied.map((x) => x.feature));
  }

  error(d: Decision, features: WsFeature[]): HttpException {
    const status = d.subscriptionWouldAllow ? HttpStatus.PAYMENT_REQUIRED : HttpStatus.FORBIDDEN;
    return new HttpException({ statusCode: status, code: d.code, message: d.message, features, subscriptionRequired: d.subscriptionWouldAllow }, status);
  }

  private async markFirstUse(userId: string, cfg: Lean) {
    if (!Types.ObjectId.isValid(userId)) return;
    const set: Lean = { firstUsedAt: new Date() };
    if (cfg.mode === "trial") set.trialStartedAt = new Date();
    await this.accessModel.updateOne({ userId: new Types.ObjectId(userId), firstUsedAt: null }, { $set: set }, { upsert: false }).exec();
    await this.accessModel.updateOne({ userId: new Types.ObjectId(userId) }, { $setOnInsert: { userId: new Types.ObjectId(userId), status: "none", ...set } }, { upsert: true }).exec();
  }

  /* ================================================================== usage */

  periodOf(key: WsLimitKey): string {
    return WS_LIMITS.find((l) => l.key === key)?.period === "month" ? monthPeriod() : "total";
  }

  async limitFor(userId: string, key: WsLimitKey, ctx?: { cfg?: Lean; acc?: Lean | null; plan?: string; active?: boolean }): Promise<number | null> {
    const cfg = ctx?.cfg ?? (await this.config());
    const acc = ctx && "acc" in ctx ? ctx.acc : await this.userAccess(userId);
    const norm = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : Number(v) < 0 ? null : Number(v));
    if (key === "free_activities") return Math.max(0, Number(cfg.freeActivities ?? 0));
    const u = norm(acc?.limits?.[key]);
    if (u !== undefined) return u;
    let plan = ctx?.plan;
    let active = ctx?.active;
    if (plan === undefined) {
      const s = await this.subscription(userId);
      plan = s.plan;
      active = s.active;
    }
    if (cfg.mode === "trial" && !this.entitledByPlan(cfg, plan, Boolean(active), "meetings")) {
      const t = norm(cfg.trialLimits?.[key]);
      if (t !== undefined) return t;
    }
    const p = active ? norm(cfg.plans?.[plan]?.limits?.[key]) : undefined;
    if (p !== undefined) return p;
    const d = norm(cfg.defaultLimits?.[key]);
    return d === undefined ? null : d;
  }

  async used(userId: string, key: WsLimitKey): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    const row = (await this.usageModel.findOne({ userId: new Types.ObjectId(userId), key, period: this.periodOf(key) }).lean().exec()) as Lean | null;
    return Number(row?.count ?? 0);
  }

  /**
   * Atomically takes `n` from a quota. Concurrent requests cannot exceed the
   * limit: the increment only matches while count + n <= limit, and a
   * missing counter is created by exactly one request (unique index).
   */
  async consume(userId: string, key: WsLimitKey, n = 1): Promise<void> {
    const limit = await this.limitFor(userId, key);
    const uid = new Types.ObjectId(userId);
    const period = this.periodOf(key);
    if (limit === null) {
      await this.usageModel.updateOne({ userId: uid, key, period }, { $inc: { count: n } }, { upsert: true }).exec();
      return;
    }
    if (n > limit) throw this.limitError(key, limit);
    const res = await this.usageModel.updateOne({ userId: uid, key, period, count: { $lte: limit - n } }, { $inc: { count: n } }).exec();
    if (res.modifiedCount === 1) return;
    try {
      await this.usageModel.create({ userId: uid, key, period, count: n });
    } catch {
      // Counter exists and is at the limit (or another request created it): retry once.
      const again = await this.usageModel.updateOne({ userId: uid, key, period, count: { $lte: limit - n } }, { $inc: { count: n } }).exec();
      if (again.modifiedCount === 1) return;
      throw this.limitError(key, limit);
    }
  }

  /**
   * "Limited free usage": a saved activity by someone without an eligible
   * plan uses one free activity (atomic, so parallel saves cannot exceed it).
   */
  async chargeFreeActivity(_actor: Actor, userId: string, feature: WsFeature): Promise<boolean> {
    const cfg = await this.config();
    if (cfg.mode !== "limited_free") return false;
    const acc = await this.userAccess(userId);
    if (acc?.subscriptionException || (acc?.status === "granted" && (!acc.expiresAt || new Date(acc.expiresAt).getTime() > Date.now()))) return false;
    const sub = await this.subscription(userId);
    if (this.entitledByPlan(cfg, sub.plan, sub.active, feature)) return false;
    try {
      await this.consume(userId, "free_activities");
      return true;
    } catch {
      throw this.error({ allowed: false, code: "FREE_LIMIT_REACHED", message: MESSAGES.FREE_LIMIT_REACHED, visibility: "locked", subscriptionWouldAllow: true }, [feature]);
    }
  }

  async release(userId: string, key: WsLimitKey, n = 1): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) return;
    await this.usageModel.updateOne({ userId: new Types.ObjectId(userId), key, period: this.periodOf(key), count: { $gte: n } }, { $inc: { count: -n } }).exec();
  }

  limitError(key: WsLimitKey, limit: number): HttpException {
    const label = WS_LIMITS.find((l) => l.key === key)?.label ?? key;
    return new HttpException({ statusCode: 402, code: "LIMIT_REACHED", limit: key, max: limit, message: `You have reached your limit for ${label.toLowerCase()} (${limit}).`, subscriptionRequired: true }, 402);
  }

  /* ================================================================ summary */

  /** What the workspace UI needs: per-feature state, plan, usage, notices. */
  async summary(actor: Actor, userId: string) {
    const cfg = await this.config();
    const acc = await this.userAccess(userId);
    const sub = await this.subscription(userId);
    const ctx = { cfg, acc, sub };
    const entry = await this.decide(actor, userId, null, "view", ctx);
    const features: Record<string, Lean> = {};
    for (const f of WS_FEATURES) {
      const view = await this.decide(actor, userId, f.key, "view", ctx);
      const write = await this.decide(actor, userId, f.key, "write", ctx);
      const fc = this.featureConfig(cfg, f.key);
      features[f.key] = {
        label: f.label,
        canView: view.allowed,
        canWrite: write.allowed,
        code: write.allowed ? "OK" : write.code,
        message: write.allowed ? "" : write.message,
        visibility: write.allowed ? "visible" : view.allowed && fc.visibility === "hidden" ? "visible" : fc.enabled ? fc.visibility : view.visibility,
        subscriptionRequired: write.subscriptionWouldAllow,
      };
    }
    const usage: Lean[] = [];
    for (const l of WS_LIMITS) {
      const limit = await this.limitFor(userId, l.key, { cfg, acc, plan: sub.plan, active: sub.active });
      if (l.period === "cap") continue;
      const used = await this.used(userId, l.key);
      if (limit !== null || used > 0) usage.push({ key: l.key, label: l.label, period: l.period, used, limit });
    }
    const mode = String(cfg.mode);
    const subRequired = ["subscription_entry", "subscription_save", "limited_free", "trial"].includes(mode);
    return {
      entry: { allowed: entry.allowed, code: entry.code, message: entry.message },
      availability: cfg.availability,
      mode,
      notice:
        mode === "subscription_save" && Object.values(features).some((f) => f.subscriptionRequired)
          ? "You can explore and fill in every form. An eligible Fockis subscription is required when you save."
          : mode === "limited_free"
            ? `You can complete ${cfg.freeActivities} activities for free.`
            : mode === "trial"
              ? `Free trial: ${cfg.trialDays} days from your first use.`
              : "",
      trial: mode === "trial" ? { days: cfg.trialDays, startedAt: acc?.trialStartedAt ?? null } : null,
      freeActivities: mode === "limited_free" ? { allowed: cfg.freeActivities, used: await this.used(userId, "free_activities") } : null,
      subscription: { plan: sub.plan, status: sub.status, active: sub.active, periodEnd: sub.periodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, requiredByPolicy: subRequired },
      access: acc ? { status: acc.status, expiresAt: acc.expiresAt ?? null } : { status: "none", expiresAt: null },
      features,
      usage,
    };
  }
}
