/**
 * ws.admin.service.ts — App Admin Center → Personal Workspace Management.
 *
 * Operational configuration and metadata only. Administrators never receive
 * note contents, meeting discussions, private contact details, email bodies
 * or documents from these endpoints (recipient addresses are reduced to their
 * domain). Every change is recorded in the append-only ws_admin_audit.
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { SubscriptionPlanConfig } from "../subscriptions/schemas/subscription-plan.schema";
import { WsAccessService } from "./ws.access.service";
import { WS_AVAILABILITY, WS_EMAIL_CATEGORY_KEYS, WS_FEATURES, WS_FEATURE_KEYS, WS_LIMITS, WS_LIMIT_KEYS, WS_LISTS, WS_MODES, WS_VISIBILITY, type WsList } from "./ws.constants";
import { WsJobsService } from "./ws.jobs.service";
import { WsMailService } from "./ws.mail.service";
import { WsRecordsService } from "./ws.records.service";
import { WS_MODELS, type Lean } from "./ws.schemas";
import { bool, date, esc, iso, oid, str, WsStore } from "./ws.store";
import { renderTemplate, sanitizeHtml } from "./ws.template";

const MAJOR = new Set(["availability", "mode", "activateAt", "restrictFrom", "restrictUntil"]);

function cleanLimits(raw: unknown): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of WS_LIMIT_KEYS) {
    if (!(k in (raw as Lean))) continue;
    const v = (raw as Lean)[k];
    if (v === null || v === "" || v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new BadRequestException(`Invalid limit for ${k}.`);
    out[k] = n < 0 ? -1 : Math.min(1_000_000, Math.floor(n));
  }
  return out;
}

const domainOf = (email: string) => (String(email).includes("@") ? `…@${String(email).split("@")[1]}` : "");

@Injectable()
export class WsAdminService {
  constructor(
    private readonly s: WsStore,
    private readonly access: WsAccessService,
    private readonly mail: WsMailService,
    private readonly records: WsRecordsService,
    private readonly jobs: WsJobsService,
    @InjectModel(WS_MODELS.config) private readonly configModel: Model<Lean>,
    @InjectModel(WS_MODELS.access) private readonly accessModel: Model<Lean>,
    @InjectModel(WS_MODELS.usage) private readonly usageModel: Model<Lean>,
    @InjectModel(SubscriptionPlanConfig.name) private readonly planModel: Model<Lean>,
  ) {}

  private async audit(adminId: string, action: string, data: { feature?: string; userId?: string | null; before?: unknown; after?: unknown; reason?: string; result?: string }) {
    await this.s.audit.create({ adminId: oid(adminId), action, feature: data.feature ?? "", userId: data.userId && Types.ObjectId.isValid(data.userId) ? oid(data.userId) : null, before: data.before ?? null, after: data.after ?? null, reason: str(data.reason, 500), result: data.result ?? "success" });
  }

  /* =============================================================== overview */

  async overview() {
    const now = new Date();
    const month = new Date(now.getTime() - 30 * 86_400_000);
    const cfg = await this.access.config(true);
    const [users, active, restricted, granted, meetings, contacts, notes, tasks, emailStatus, reminders, pendingEmails, pendingReminders, usage] = await Promise.all([
      this.s.activity.distinct("owner").exec(),
      this.s.activity.distinct("owner", { createdAt: { $gte: month } }).exec(),
      this.accessModel.countDocuments({ status: { $in: ["suspended", "revoked"] } }).exec(),
      this.accessModel.countDocuments({ status: "granted", $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }).exec(),
      this.s.meetings.countDocuments({}).exec(),
      this.s.contacts.countDocuments({ deletedAt: null }).exec(),
      this.s.notes.countDocuments({}).exec(),
      this.s.tasks.countDocuments({}).exec(),
      this.s.emails.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).exec(),
      this.s.reminders.countDocuments({ status: "active" }).exec(),
      this.s.emails.countDocuments({ status: { $in: ["scheduled", "processing"] } }).exec(),
      this.s.reminders.countDocuments({ status: "active", fireAt: { $lte: new Date(now.getTime() + 3_600_000) } }).exec(),
      this.usageModel.aggregate([{ $group: { _id: "$key", n: { $sum: "$count" } } }]).exec(),
    ]);
    const Sub = this.s.model("Subscription");
    const planKeys = Object.entries(cfg.plans ?? {})
      .filter(([, p]) => Array.isArray((p as Lean)?.features) && (p as Lean).features.length)
      .map(([k]) => k);
    const eligible = Sub && planKeys.length ? await Sub.countDocuments({ userId: { $in: users }, plan: { $in: planKeys }, status: { $in: ["ACTIVE", "TRIALING"] } }).exec() : 0;
    const byStatus = Object.fromEntries((emailStatus as Lean[]).map((x) => [x._id, x.n]));
    return {
      status: { availability: cfg.availability, mode: cfg.mode, emailPaused: cfg.emailPaused, remindersPaused: cfg.remindersPaused, activateAt: iso(cfg.activateAt), restrictFrom: iso(cfg.restrictFrom), restrictUntil: iso(cfg.restrictUntil) },
      users: { total: users.length, active30d: active.length, eligibleSubscriptions: eligible, freeAccess: cfg.mode === "free" ? users.length : Math.max(0, users.length - eligible), restricted, individuallyGranted: granted },
      records: { meetings, contacts, notes, tasks },
      emails: { scheduled: byStatus.scheduled ?? 0, sent: (byStatus.sent ?? 0) + (byStatus.delivered ?? 0), failed: (byStatus.failed ?? 0) + (byStatus.bounced ?? 0), cancelled: byStatus.cancelled ?? 0, skipped: byStatus.skipped ?? 0, paused: byStatus.paused ?? 0 },
      reminders: { active: reminders },
      jobs: { pendingEmails, remindersNextHour: pendingReminders, worker: this.jobs.health() },
      storage: { available: false, note: "Workspace document storage is not enabled yet." },
      featureUsage: Object.fromEntries((usage as Lean[]).map((u) => [u._id, u.n])),
    };
  }

  /* ================================================================= config */

  async getConfig() {
    const cfg = await this.access.config(true);
    return {
      availability: cfg.availability,
      mode: cfg.mode,
      activateAt: iso(cfg.activateAt),
      restrictFrom: iso(cfg.restrictFrom),
      restrictUntil: iso(cfg.restrictUntil),
      maintenanceMessage: cfg.maintenanceMessage ?? "",
      trialDays: cfg.trialDays,
      freeActivities: cfg.freeActivities,
      features: Object.fromEntries(WS_FEATURES.map((f) => [f.key, { label: f.label, depends: f.depends, ...this.access.featureConfig(cfg, f.key) }])),
      defaultLimits: cfg.defaultLimits ?? {},
      trialLimits: cfg.trialLimits ?? {},
      emailPaused: Boolean(cfg.emailPaused),
      emailPausedCategories: cfg.emailPausedCategories ?? [],
      remindersPaused: Boolean(cfg.remindersPaused),
      expiredPolicy: cfg.expiredPolicy ?? "pause",
      dailyEmailLimitPerUser: cfg.dailyEmailLimitPerUser ?? 100,
      version: cfg.version ?? 1,
      updatedAt: iso(cfg.updatedAt),
      catalog: { availability: WS_AVAILABILITY, modes: WS_MODES, visibility: WS_VISIBILITY, limits: WS_LIMITS, emailCategories: WS_EMAIL_CATEGORY_KEYS },
    };
  }

  /** How many workspace users a change would affect (shown before applying). */
  async impact(patch: Lean) {
    const users = (await this.s.activity.distinct("owner").exec()).length;
    const pendingEmails = await this.s.emails.countDocuments({ status: "scheduled" }).exec();
    const activeReminders = await this.s.reminders.countDocuments({ status: "active" }).exec();
    const notes: string[] = [];
    if (patch.availability === "disabled" || patch.mode === "disabled") notes.push(`All ${users} workspace users lose access. Records are kept.`);
    if (patch.availability === "maintenance") notes.push(`All ${users} workspace users become read-only. Records are kept.`);
    if (patch.availability === "admins" || patch.availability === "selected") notes.push(`Users without an individual grant lose access (${users} workspace users today).`);
    if (["subscription_entry", "subscription_save", "limited_free", "trial"].includes(patch.mode)) notes.push(`Users without an eligible plan will need a subscription (policy "${patch.mode}"). Pending emails (${pendingEmails}) and reminders (${activeReminders}) follow the expired-subscription policy.`);
    if (patch.emailPaused === true) notes.push(`${pendingEmails} scheduled emails stop until delivery resumes; emails that become outdated are skipped, never sent late.`);
    if (patch.remindersPaused === true) notes.push(`${activeReminders} active reminders stop until processing resumes.`);
    for (const [k, v] of Object.entries((patch.features ?? {}) as Lean)) if ((v as Lean)?.enabled === false) notes.push(`"${WS_FEATURES.find((f) => f.key === k)?.label ?? k}" becomes unavailable for everyone; existing records are kept.`);
    return { users, pendingEmails, activeReminders, notes, requiresConfirmation: notes.length > 0 };
  }

  async updateConfig(adminId: string, b: Lean) {
    const before = await this.getConfig();
    const set: Lean = {};
    if ("availability" in b) {
      if (!(WS_AVAILABILITY as readonly string[]).includes(b.availability)) throw new BadRequestException("Unknown availability.");
      set.availability = b.availability;
    }
    if ("mode" in b) {
      if (!(WS_MODES as readonly string[]).includes(b.mode)) throw new BadRequestException("Unknown access policy.");
      set.mode = b.mode;
    }
    for (const k of ["activateAt", "restrictFrom", "restrictUntil"]) if (k in b) set[k] = date(b[k]);
    if (set.restrictFrom && set.restrictUntil && set.restrictUntil <= set.restrictFrom) throw new BadRequestException("The restriction must end after it starts.");
    if ("maintenanceMessage" in b) set.maintenanceMessage = str(b.maintenanceMessage, 300);
    if ("trialDays" in b) set.trialDays = Math.min(365, Math.max(1, Number(b.trialDays) || 14));
    if ("freeActivities" in b) set.freeActivities = Math.min(100000, Math.max(0, Number(b.freeActivities) || 0));
    if ("expiredPolicy" in b) {
      if (!["continue", "pause", "cancel"].includes(b.expiredPolicy)) throw new BadRequestException("Unknown policy.");
      set.expiredPolicy = b.expiredPolicy;
    }
    if ("dailyEmailLimitPerUser" in b) set.dailyEmailLimitPerUser = Math.min(1000, Math.max(1, Number(b.dailyEmailLimitPerUser) || 100));
    if ("emailPaused" in b) set.emailPaused = bool(b.emailPaused);
    if ("remindersPaused" in b) set.remindersPaused = bool(b.remindersPaused);
    if ("emailPausedCategories" in b) set.emailPausedCategories = (Array.isArray(b.emailPausedCategories) ? b.emailPausedCategories : []).filter((c: string) => WS_EMAIL_CATEGORY_KEYS.includes(c as never));
    if ("defaultLimits" in b) set.defaultLimits = cleanLimits(b.defaultLimits);
    if ("trialLimits" in b) set.trialLimits = cleanLimits(b.trialLimits);
    if (b.features && typeof b.features === "object") {
      const cur = (await this.access.config(true)).features ?? {};
      const next: Lean = { ...cur };
      for (const [k, v] of Object.entries(b.features as Lean)) {
        if (!WS_FEATURE_KEYS.includes(k as never)) throw new BadRequestException(`Unknown feature ${k}.`);
        const vis = (v as Lean)?.visibility;
        if (vis && !(WS_VISIBILITY as readonly string[]).includes(vis)) throw new BadRequestException("Unknown visibility.");
        next[k] = { enabled: (v as Lean)?.enabled !== false, visibility: vis || cur[k]?.visibility || "locked" };
      }
      // Dependency validation: a feature cannot be on while one it needs is off.
      for (const f of WS_FEATURES) {
        if (next[f.key]?.enabled === false) continue;
        const off = f.depends.filter((d) => next[d]?.enabled === false);
        if (off.length && (b.features as Lean)[f.key]?.enabled === true) throw new BadRequestException(`"${f.label}" needs ${off.map((d) => WS_FEATURES.find((x) => x.key === d)?.label).join(", ")} turned on.`);
      }
      set.features = next;
    }
    if (!Object.keys(set).length) throw new BadRequestException("Nothing to change.");
    const major = Object.keys(set).some((k) => MAJOR.has(k)) || set.emailPaused === true || set.remindersPaused === true || Object.values((b.features ?? {}) as Lean).some((v) => (v as Lean)?.enabled === false);
    if (major && !bool(b.confirm)) return { needsConfirmation: true, impact: await this.impact(b) };
    if (major && !str(b.reason)) throw new BadRequestException("Give a reason for this change.");
    await this.configModel.updateOne({ key: "global" }, { $set: { ...set, updatedBy: oid(adminId) }, $inc: { version: 1 } }, { upsert: true }).exec();
    this.access.invalidate();
    const after = await this.getConfig();
    const pick = (o: Lean) => Object.fromEntries(Object.keys(set).map((k) => [k, o[k]]));
    await this.audit(adminId, "config.update", { feature: Object.keys(set).join(","), before: pick(before), after: pick(after), reason: b.reason });
    return { needsConfirmation: false, config: after };
  }

  /* ======================================================= plan entitlements */

  /** Existing Fockis plans (names and prices from the plan configuration) + workspace entitlements. */
  async plans() {
    const cfg = await this.access.config(true);
    const plans = (await this.planModel.find({}).sort({ displayOrder: 1 }).lean().exec()) as Lean[];
    return plans.map((p) => ({ plan: p.plan, name: p.name, monthlyPrice: p.monthlyPrice, yearlyPrice: p.yearlyPrice, currency: p.currency, active: p.active !== false, workspace: { features: (cfg.plans ?? {})[p.plan]?.features ?? [], limits: (cfg.plans ?? {})[p.plan]?.limits ?? {} } }));
  }

  async updatePlan(adminId: string, plan: string, b: Lean) {
    const exists = await this.planModel.findOne({ plan }).select("_id").lean().exec();
    if (!exists) throw new NotFoundException("This plan does not exist in the subscription plan configuration.");
    const features = (Array.isArray(b.features) ? b.features : []).filter((f: string) => WS_FEATURE_KEYS.includes(f as never));
    const limits = cleanLimits(b.limits);
    const cfg = await this.access.config(true);
    const before = (cfg.plans ?? {})[plan] ?? null;
    await this.configModel.updateOne({ key: "global" }, { $set: { [`plans.${plan}`]: { features, limits }, updatedBy: oid(adminId) }, $inc: { version: 1 } }).exec();
    this.access.invalidate();
    await this.audit(adminId, "plan.entitlements.update", { feature: plan, before, after: { features, limits }, reason: b.reason });
    return (await this.plans()).find((p) => p.plan === plan);
  }

  /* ============================================================ user access */

  async searchUsers(q: Lean) {
    const User = this.s.model("User");
    if (!User) return { items: [] };
    const term = str(q.q, 80);
    const filter: Lean = {};
    if (term) {
      const rx = new RegExp(esc(term), "i");
      filter.$or = [{ username: rx }, { email: rx }, { firstName: rx }, { lastName: rx }, { fockisId: term.toUpperCase() }];
      if (Types.ObjectId.isValid(term)) filter.$or.push({ _id: new Types.ObjectId(term) });
    }
    let users = (await User.find(filter).select("username email firstName lastName fockisId").sort({ createdAt: -1 }).limit(30).lean().exec()) as Lean[];
    const ids = users.map((u) => u._id);
    const Sub = this.s.model("Subscription");
    const subs = Sub ? ((await Sub.find({ userId: { $in: ids } }).select("userId plan status").lean().exec()) as Lean[]) : [];
    if (q.subscription) users = users.filter((u) => (subs.find((x) => String(x.userId) === String(u._id))?.status ?? "NONE") === String(q.subscription).toUpperCase());
    const acc = (await this.accessModel.find({ userId: { $in: ids } }).lean().exec()) as Lean[];
    return {
      items: users.map((u) => {
        const s = subs.find((x) => String(x.userId) === String(u._id));
        const a = acc.find((x) => String(x.userId) === String(u._id));
        return { id: String(u._id), name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username, username: u.username, email: u.email, fockisId: u.fockisId ?? null, subscription: s ? { plan: s.plan, status: s.status } : null, access: a ? { status: a.status, expiresAt: iso(a.expiresAt), allowFeatures: a.allowFeatures, denyFeatures: a.denyFeatures, limits: a.limits, subscriptionException: Boolean(a.subscriptionException), reason: a.reason } : { status: "none" } };
      }),
    };
  }

  async userAccess(userId: string) {
    const a = (await this.accessModel.findOne({ userId: oid(userId) }).lean().exec()) as Lean | null;
    const usage = (await this.usageModel.find({ userId: oid(userId) }).lean().exec()) as Lean[];
    return { access: a ? { status: a.status, expiresAt: iso(a.expiresAt), allowFeatures: a.allowFeatures, denyFeatures: a.denyFeatures, limits: a.limits, subscriptionException: Boolean(a.subscriptionException), trialStartedAt: iso(a.trialStartedAt), reason: a.reason } : { status: "none" }, usage: usage.map((u) => ({ key: u.key, period: u.period, count: u.count })) };
  }

  /**
   * Grant / revoke / suspend / restore / temporary access, feature allow &
   * deny lists, individual limits, subscription exception. Never touches the
   * user's billing agreement or their records.
   */
  async setUserAccess(adminId: string, userId: string, b: Lean) {
    const User = this.s.model("User");
    if (User && !(await User.exists({ _id: oid(userId) }))) throw new NotFoundException("User not found.");
    const reason = str(b.reason, 500);
    if (!reason) throw new BadRequestException("Record the reason for this change.");
    const before = (await this.accessModel.findOne({ userId: oid(userId) }).lean().exec()) as Lean | null;
    const set: Lean = { reason, updatedBy: oid(adminId) };
    if ("status" in b) {
      if (!["none", "granted", "revoked", "suspended"].includes(b.status)) throw new BadRequestException("Unknown access status.");
      set.status = b.status;
    }
    if ("expiresAt" in b) {
      const d = date(b.expiresAt);
      if (d && d.getTime() <= Date.now()) throw new BadRequestException("The expiration must be in the future.");
      set.expiresAt = d;
    }
    if ("allowFeatures" in b) set.allowFeatures = (Array.isArray(b.allowFeatures) ? b.allowFeatures : []).filter((f: string) => WS_FEATURE_KEYS.includes(f as never));
    if ("denyFeatures" in b) set.denyFeatures = (Array.isArray(b.denyFeatures) ? b.denyFeatures : []).filter((f: string) => WS_FEATURE_KEYS.includes(f as never));
    if ("limits" in b) set.limits = cleanLimits(b.limits);
    if ("subscriptionException" in b) set.subscriptionException = bool(b.subscriptionException);
    await this.accessModel.updateOne({ userId: oid(userId) }, { $set: set, $setOnInsert: { userId: oid(userId) } }, { upsert: true }).exec();
    await this.audit(adminId, "user.access.update", { userId, before: before ? { status: before.status, expiresAt: before.expiresAt, allowFeatures: before.allowFeatures, denyFeatures: before.denyFeatures, limits: before.limits, subscriptionException: before.subscriptionException } : null, after: set, reason });
    if (set.status === "suspended") await this.s.notify(userId, "Personal Workspace access suspended", "Your workspace records are kept. Contact Fockis support for details.", "/workspace");
    return this.userAccess(userId);
  }

  /* ================================================================== jobs */

  async emailOps(q: Lean) {
    const now = new Date();
    const week = new Date(now.getTime() - 7 * 86_400_000);
    const [byStatus, byCategory, volume, retries] = await Promise.all([
      this.s.emails.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).exec(),
      this.s.emails.aggregate([{ $match: { createdAt: { $gte: week } } }, { $group: { _id: { c: "$category", s: "$status" }, n: { $sum: 1 } } }]).exec(),
      this.s.emails.aggregate([{ $match: { sentAt: { $gte: week } } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$sentAt" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]).exec(),
      this.s.emails.countDocuments({ attempts: { $gt: 1 } }).exec(),
    ]);
    // Potential abuse: accounts with many emails or failures in 24 h (ids and counts only).
    const heavy = (await this.s.emails.aggregate([{ $match: { createdAt: { $gte: new Date(now.getTime() - 86_400_000) } } }, { $group: { _id: "$owner", n: { $sum: 1 }, failed: { $sum: { $cond: [{ $in: ["$status", ["failed", "bounced"]] }, 1, 0] } } } }, { $match: { $or: [{ n: { $gte: 50 } }, { failed: { $gte: 10 } }] } }, { $sort: { n: -1 } }, { $limit: 20 }]).exec()) as Lean[];
    const filter: Lean = {};
    if (q.status) filter.status = str(q.status, 20);
    if (q.category) filter.category = str(q.category, 30);
    const jobs = (await this.s.emails.find(filter).sort({ updatedAt: -1 }).limit(50).select("owner category status to sendAt sentAt attempts lastError statusReason").lean().exec()) as Lean[];
    return {
      byStatus: Object.fromEntries((byStatus as Lean[]).map((x) => [x._id, x.n])),
      byCategory: (byCategory as Lean[]).map((x) => ({ category: x._id.c, status: x._id.s, n: x.n })),
      volume: (volume as Lean[]).map((x) => ({ day: x._id, sent: x.n })),
      retries,
      provider: { configured: this.jobs.health().mailConfigured, worker: this.jobs.health() },
      potentialAbuse: heavy.map((h) => ({ userId: String(h._id), last24h: h.n, failed: h.failed })),
      jobs: jobs.map((j) => ({ id: String(j._id), userId: String(j.owner), category: j.category, status: j.status, recipientDomain: domainOf(j.to), sendAt: iso(j.sendAt), sentAt: iso(j.sentAt), attempts: j.attempts, error: j.lastError || j.statusReason || "" })),
    };
  }

  async emailJobAction(adminId: string, id: string, action: string, reason: string) {
    const e = (await this.s.emails.findById(oid(id)).lean().exec()) as Lean | null;
    if (!e) throw new NotFoundException("Job not found.");
    if (!str(reason)) throw new BadRequestException("Give a reason.");
    let res;
    if (action === "cancel") res = await this.s.emails.updateOne({ _id: e._id, status: { $in: ["scheduled", "paused", "draft", "failed"] } }, { $set: { status: "cancelled", statusReason: "Cancelled by Fockis administration" } }).exec();
    else if (action === "retry") {
      if (e.lastError?.startsWith("Delivery uncertain")) throw new BadRequestException("Delivery was uncertain: only the sender can retry it.");
      res = await this.s.emails.updateOne({ _id: e._id, status: "failed" }, { $set: { status: "scheduled", sendAt: new Date(), lockedUntil: null } }).exec();
    } else throw new BadRequestException("Unknown action.");
    if (!res.matchedCount) throw new BadRequestException(`This job is ${e.status}.`);
    await this.audit(adminId, `email.job.${action}`, { userId: String(e.owner), feature: e.category, before: { status: e.status }, after: { status: action === "cancel" ? "cancelled" : "scheduled" }, reason });
    return { ok: true };
  }

  async reminderOps() {
    const now = new Date();
    const [byStatus, recurring, due] = await Promise.all([this.s.reminders.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).exec(), this.s.reminders.countDocuments({ status: "active", "recurrence.freq": { $nin: ["none", null] } }).exec(), this.s.reminders.countDocuments({ status: "active", fireAt: { $lte: now } }).exec()]);
    const jobs = (await this.s.reminders.find({ status: { $in: ["failed", "active", "paused"] } }).sort({ fireAt: 1 }).limit(50).select("owner status fireAt recipients recurrence.freq lastError statusReason attempts").lean().exec()) as Lean[];
    return { byStatus: Object.fromEntries((byStatus as Lean[]).map((x) => [x._id, x.n])), recurring, overdue: due, worker: this.jobs.health(), jobs: jobs.map((j) => ({ id: String(j._id), userId: String(j.owner), status: j.status, fireAt: iso(j.fireAt), recipients: j.recipients, recurring: j.recurrence?.freq && j.recurrence.freq !== "none", attempts: j.attempts, error: j.lastError || j.statusReason || "" })) };
  }

  async reminderJobAction(adminId: string, id: string, action: string, reason: string) {
    const r = (await this.s.reminders.findById(oid(id)).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("Job not found.");
    if (!str(reason)) throw new BadRequestException("Give a reason.");
    if (action !== "cancel") throw new BadRequestException("Unknown action.");
    await this.s.reminders.updateOne({ _id: r._id }, { $set: { status: "cancelled", statusReason: "Cancelled by Fockis administration" } }).exec();
    await this.audit(adminId, "reminder.job.cancel", { userId: String(r.owner), before: { status: r.status }, after: { status: "cancelled" }, reason });
    return { ok: true };
  }

  /* ======================================================= system templates */

  async systemTemplates() {
    return (await this.mail.systemTemplates()).map((t) => ({ key: t.key, category: t.category, name: t.name, subject: t.subject, body: t.body, language: t.language, active: t.active !== false, version: t.version ?? 1, updatedAt: iso(t.updatedAt) }));
  }

  /** Saves an administrator version of a system template. Users' own templates are never touched. */
  async saveSystemTemplate(adminId: string, key: string, b: Lean) {
    const k = str(key, 60) || `admin_${Date.now().toString(36)}`;
    if (!WS_EMAIL_CATEGORY_KEYS.includes(b.category)) throw new BadRequestException("Unknown category.");
    const body = sanitizeHtml(String(b.body ?? ""));
    const probe = renderTemplate({ subject: String(b.subject ?? ""), body }, {});
    if (probe.unknown.length) throw new BadRequestException(`Unknown fields: ${probe.unknown.join(", ")}`);
    if (!str(b.name) || !body.replace(/<[^>]+>/g, "").trim()) throw new BadRequestException("Name and message are required.");
    const cur = (await this.s.templates.findOne({ owner: null, systemKey: k }).lean().exec()) as Lean | null;
    const doc = { category: b.category, name: str(b.name, 120), subject: str(b.subject, 200), body, language: ["en", "fr", "ht", "es"].includes(b.language) ? b.language : "en", active: b.active !== false, version: (cur?.version ?? 1) + 1 };
    await this.s.templates.updateOne({ owner: null, systemKey: k }, { $set: doc, $setOnInsert: { owner: null, systemKey: k } }, { upsert: true }).exec();
    await this.audit(adminId, "system_template.update", { feature: k, before: cur ? { name: cur.name, subject: cur.subject, version: cur.version, active: cur.active } : null, after: { name: doc.name, subject: doc.subject, version: doc.version, active: doc.active }, reason: b.reason });
    return { key: k, version: doc.version };
  }

  previewSystemTemplate(b: Lean) {
    const sample = { "contact.firstName": "Jean", "contact.lastName": "Pierre", "contact.fullName": "Jean Pierre", "contact.organization": "Sample Organization", "meeting.reason": "Project presentation", "meeting.date": "Thursday, December 17, 2026", "meeting.time": "2:00 PM", "nextMeeting.date": "Thursday, December 24, 2026", "nextMeeting.time": "10:00 AM", "nextMeeting.timezone": "America/New_York", "nextMeeting.duration": "1 h", "nextMeeting.method": "Online — Fockis Meeting", "nextMeeting.link": "(sample — real links are created when a meeting is saved)", "sender.fullName": "Sample Sender", "sender.firstName": "Sample", "sender.signature": "<b>Sample Sender</b>" } as never;
    return { ...renderTemplate({ subject: String(b.subject ?? ""), body: String(b.body ?? "") }, sample), sample: true };
  }

  /* ========================================================= selection lists */

  defaultLists() {
    return this.records.lists(null, { includeInactive: true });
  }

  async saveDefaultListItem(adminId: string, list: string, b: Lean) {
    const res = await this.records.saveListItem(null, list, b);
    await this.audit(adminId, "selection.update", { feature: `${list}:${res.key}`, after: { label: b.label, active: b.active !== false, archived: bool(b.archived) }, reason: b.reason });
    return res;
  }

  async reorderDefaultList(adminId: string, list: string, keys: string[]) {
    if (!(WS_LISTS as readonly string[]).includes(list)) throw new BadRequestException("Unknown list.");
    await this.records.reorderList(null, list as WsList, keys);
    await this.audit(adminId, "selection.reorder", { feature: list, after: { keys } });
    return { ok: true };
  }

  /* ================================================================== audit */

  async auditLog(q: Lean) {
    const filter: Lean = {};
    if (q.action) filter.action = new RegExp(`^${esc(str(q.action, 60))}`);
    if (q.userId && Types.ObjectId.isValid(q.userId)) filter.userId = oid(q.userId);
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total] = await Promise.all([this.s.audit.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50).lean().exec(), this.s.audit.countDocuments(filter).exec()]);
    const User = this.s.model("User");
    const adminIds = [...new Set((items as Lean[]).map((a) => String(a.adminId)))];
    const admins = User ? ((await User.find({ _id: { $in: adminIds.map((x) => oid(x)) } }).select("username firstName lastName").lean().exec()) as Lean[]) : [];
    return {
      items: (items as Lean[]).map((a) => {
        const ad = admins.find((x) => String(x._id) === String(a.adminId));
        return { id: String(a._id), admin: ad ? [ad.firstName, ad.lastName].filter(Boolean).join(" ") || ad.username : String(a.adminId), adminId: String(a.adminId), action: a.action, feature: a.feature, userId: a.userId ? String(a.userId) : null, before: a.before, after: a.after, reason: a.reason, result: a.result, at: iso(a.createdAt) };
      }),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / 50)),
    };
  }
}
