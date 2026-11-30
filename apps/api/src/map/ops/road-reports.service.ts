import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { NotificationsService } from "../../notifications/notifications.service";
import { actorId, hasPermission, isSuperAdmin, type Actor } from "../../reports/utils/actor";
import { GeoService } from "../geo/geo.service";
import { haversineMeters } from "../geo/geo-utils";
import { MapAvailabilityService } from "./availability.service";
import {
  ACTIVE_REPORT,
  DEFAULT_LIFETIME_HOURS,
  GONE_VOTES_TO_CLOSE,
  MAX_LIFETIME_HOURS,
  MERGE_M,
  OWN_DUPLICATE_HOURS,
  OWN_DUPLICATE_M,
  REPORT_CATEGORIES,
  REPORT_LABEL,
  REPORT_STATUS_LABEL,
  REPORT_STATUSES,
  REPORTS_PER_DAY,
  isCondition,
  type ReportCategory,
  type ReportStatus,
} from "./map-ops.constants";
import { MAP_OPS_MODELS, oid, type Lean } from "./map-ops.schemas";

export const REPORTS_VIEW = "map.reports.view";
export const REPORTS_MODERATE = "map.reports.moderate";

const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max);
const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Degrees that cover at least `m` metres in every direction (Haiti's latitude and beyond). */
const degFor = (m: number) => (m / 111_000) * 1.6;

/**
 * Road and map problem reports. Unverified reports are shown as "Community
 * reported", never as confirmed road conditions. Reporters are never named
 * publicly; only Maps moderators see who sent a report.
 */
@Injectable()
export class RoadReportsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RoadReportsService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private reviewerCache: { at: number; ids: string[] } | null = null;

  constructor(
    @InjectModel(MAP_OPS_MODELS.report) readonly reports: Model<any>,
    private readonly availability: MapAvailabilityService,
    @Optional() private readonly geo?: GeoService,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.expire().catch(() => undefined), 10 * 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---------------------------------------------------------------- views */

  publicView(r: Lean, userId = "") {
    const uid = userId && Types.ObjectId.isValid(userId) ? userId : "";
    return {
      id: String(r._id),
      category: r.category,
      label: REPORT_LABEL[r.category as ReportCategory] ?? r.category,
      description: r.description ?? "",
      roadName: r.roadName ?? "",
      lat: r.lat,
      lon: r.lon,
      status: r.status,
      statusLabel: REPORT_STATUS_LABEL[r.status as ReportStatus] ?? r.status,
      verified: r.status === "verified",
      condition: isCondition(r.category),
      reportedAt: iso(r.occurredAt ?? r.createdAt),
      expiresAt: iso(r.expiresAt),
      confirmations: (r.confirmedBy ?? []).length,
      mine: Boolean(uid) && String(r.reporterId) === uid,
      // Reviewer's note only for the reporter.
      reviewNote: uid && String(r.reporterId) === uid ? r.reviewNote ?? "" : "",
      confirmedByMe: Boolean(uid) && (r.confirmedBy ?? []).some((x: unknown) => String(x) === uid),
    };
  }

  /* ---------------------------------------------------------------- public */

  /** Active, unexpired reports in the visible area. */
  async inBounds(b: { south: number; west: number; north: number; east: number }, userId = "", now = new Date()) {
    const v = [b.south, b.west, b.north, b.east];
    if (v.some((x) => !Number.isFinite(x)) || b.south > b.north || b.west > b.east || Math.abs(b.south) > 90 || Math.abs(b.north) > 90) throw new BadRequestException("Invalid map area.");
    const rows = (await this.reports
      .find({
        status: { $in: ACTIVE_REPORT },
        lat: { $gte: b.south, $lte: b.north },
        lon: { $gte: b.west, $lte: b.east },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      })
      .sort({ createdAt: -1 })
      .limit(300)
      .lean()
      .exec()) as Lean[];
    return { items: rows.map((r) => this.publicView(r, userId)), categories: REPORT_CATEGORIES.map((c) => ({ value: c, label: REPORT_LABEL[c], condition: isCondition(c) })) };
  }

  async mine(userId: string) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in to see your reports.");
    const rows = (await this.reports.find({ reporterId: uid }).sort({ createdAt: -1 }).limit(100).lean().exec()) as Lean[];
    return { items: rows.map((r) => this.publicView(r, userId)) };
  }

  async create(userId: string, viewer: Actor | null, body: Lean, now = new Date()) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in to report a problem.");
    const category = String(body?.category ?? "") as ReportCategory;
    if (!(REPORT_CATEGORIES as readonly string[]).includes(category)) throw new BadRequestException("Choose what kind of problem it is.");
    const lat = Number(body?.lat);
    const lon = Number(body?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) throw new BadRequestException("Put the pin where the problem is.");
    const description = clean(body?.description, 600);
    if (category === "other" && description.length < 10) throw new BadRequestException("Describe the problem in a sentence.");
    const accuracy = Number(body?.accuracyM);
    const occurred = body?.occurredAt ? new Date(body.occurredAt) : now;
    if (Number.isNaN(occurred.getTime()) || occurred.getTime() > now.getTime() + 5 * 60_000 || occurred.getTime() < now.getTime() - 30 * 86_400_000) throw new BadRequestException("The date of the problem isn't valid.");

    // Where is it? (country, department, commune — optional, used for availability and review)
    const area = { countryCode: clean(body?.countryCode, 2).toUpperCase(), department: clean(body?.department, 80), commune: clean(body?.commune, 80) };
    if (this.geo && (!area.countryCode || !area.commune)) {
      try {
        const r = await this.geo.reverse(lat, lon);
        area.countryCode ||= String(r.countryCode ?? "").toUpperCase();
        area.department ||= r.department ?? "";
        area.commune ||= r.commune ?? "";
      } catch {
        /* the lookup is optional */
      }
    }
    await this.availability.assertAvailable("road_reports", area.countryCode, area, viewer);

    // Abuse limits.
    const today = await this.reports.countDocuments({ reporterId: uid, createdAt: { $gte: new Date(now.getTime() - 86_400_000) } });
    if (Number(today) >= REPORTS_PER_DAY) throw new BadRequestException(`You can send ${REPORTS_PER_DAY} reports a day. Thank you for helping — try again tomorrow.`);
    const near = await this.nearby(lat, lon, category, Math.max(OWN_DUPLICATE_M, MERGE_M), now);
    const ownDup = near.find((r) => String(r.reporterId) === userId && new Date(r.createdAt).getTime() > now.getTime() - OWN_DUPLICATE_HOURS * 3_600_000 && haversineMeters({ lat, lon }, r as { lat: number; lon: number }) <= OWN_DUPLICATE_M);
    if (ownDup) throw new ConflictException("You already reported this problem here.");
    const other = near.find((r) => String(r.reporterId) !== userId && haversineMeters({ lat, lon }, r as { lat: number; lon: number }) <= MERGE_M);
    if (other) {
      // Someone already reported it: count this as a confirmation instead of a second report.
      await this.reports.updateOne({ _id: other._id }, { $addToSet: { confirmedBy: uid }, $pull: { goneBy: uid }, ...(isCondition(category) ? { $set: { expiresAt: this.expiry(category, null, now, other.expiresAt) } } : {}) }).exec();
      return { merged: true, report: this.publicView((await this.reports.findOne({ _id: other._id }).lean().exec()) as Lean, userId) };
    }

    const hoursRaw = body?.expectedHours === undefined || body?.expectedHours === null || body?.expectedHours === "" ? null : Number(body.expectedHours);
    if (hoursRaw !== null && (!Number.isFinite(hoursRaw) || hoursRaw < 1 || hoursRaw > MAX_LIFETIME_HOURS)) throw new BadRequestException("The expected duration must be between 1 hour and 90 days.");
    const doc = await this.reports.create({
      category,
      description,
      location: { type: "Point", coordinates: [lon, lat] },
      lat,
      lon,
      accuracyM: Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : null,
      ...area,
      roadName: clean(body?.roadName, 120),
      occurredAt: occurred,
      expectedHours: hoursRaw,
      expiresAt: isCondition(category) || hoursRaw ? this.expiry(category, hoursRaw, occurred) : null,
      status: "reported",
      reporterId: uid,
      confirmedBy: [],
      goneBy: [],
      history: [{ action: "reported", by: uid, note: "", at: now }],
    });
    const saved = (await this.reports.findOne({ _id: doc._id }).lean().exec()) as Lean;
    void this.notifyReviewers(saved);
    return { merged: false, report: this.publicView(saved, userId) };
  }

  private expiry(category: ReportCategory, hours: number | null, from: Date, current?: Date | null) {
    const h = hours ?? DEFAULT_LIFETIME_HOURS[category] ?? null;
    if (!h) return current ?? null;
    const next = new Date(from.getTime() + Math.min(h, MAX_LIFETIME_HOURS) * 3_600_000);
    return current && new Date(current).getTime() > next.getTime() ? current : next;
  }

  private async nearby(lat: number, lon: number, category: string, meters: number, now: Date) {
    const d = degFor(meters);
    const rows = (await this.reports
      .find({ category, status: { $in: ACTIVE_REPORT }, lat: { $gte: lat - d, $lte: lat + d }, lon: { $gte: lon - d, $lte: lon + d }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] })
      .limit(20)
      .lean()
      .exec()) as Lean[];
    return rows.filter((r) => haversineMeters({ lat, lon }, r as { lat: number; lon: number }) <= meters);
  }

  /** "Still there" (confirm) or "no longer there" (gone). */
  async vote(userId: string, id: string, vote: "confirm" | "gone", now = new Date()) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    const _id = oid(id);
    const r = _id ? ((await this.reports.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!r || !ACTIVE_REPORT.includes(r.status) || (r.expiresAt && new Date(r.expiresAt).getTime() <= now.getTime())) throw new NotFoundException("This report is no longer active.");
    if (String(r.reporterId) === userId) throw new BadRequestException("You sent this report. Others can confirm it.");
    if (vote === "confirm") {
      await this.reports.updateOne({ _id }, { $addToSet: { confirmedBy: uid }, $pull: { goneBy: uid }, ...(isCondition(r.category) ? { $set: { expiresAt: this.expiry(r.category, null, now, r.expiresAt) } } : {}) }).exec();
    } else {
      await this.reports.updateOne({ _id }, { $addToSet: { goneBy: uid }, $pull: { confirmedBy: uid } }).exec();
      const fresh = (await this.reports.findOne({ _id }).lean().exec()) as Lean;
      // Unverified reports close themselves when enough people say the problem is gone.
      if (fresh.status !== "verified" && fresh.goneBy.length >= GONE_VOTES_TO_CLOSE && fresh.goneBy.length > fresh.confirmedBy.length) {
        await this.reports.updateOne({ _id, status: fresh.status }, { $set: { status: "resolved" }, $push: { history: { action: "resolved", by: null, note: "Several people said the problem is gone.", at: now } } }).exec();
      }
    }
    return this.publicView((await this.reports.findOne({ _id }).lean().exec()) as Lean, userId);
  }

  async expire(now = new Date()) {
    const r = await this.reports.updateMany({ status: { $in: ACTIVE_REPORT }, expiresAt: { $ne: null, $lte: now } }, { $set: { status: "expired" }, $push: { history: { action: "expired", by: null, note: "", at: now } } }).exec();
    return Number(r.modifiedCount ?? 0);
  }

  /* ---------------------------------------------------------------- admin */

  private canView(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, REPORTS_VIEW) || hasPermission(a, REPORTS_MODERATE))) throw new ForbiddenException("You don't have access to road reports.");
  }

  async adminList(a: Actor | null, q: Lean, now = new Date()) {
    this.canView(a);
    await this.expire(now);
    const filter: Lean = {};
    if ((REPORT_STATUSES as readonly string[]).includes(q?.status)) filter.status = q.status;
    else if (q?.status === "open") filter.status = { $in: ["reported", "under_review"] };
    if ((REPORT_CATEGORIES as readonly string[]).includes(q?.category)) filter.category = q.category;
    if (/^[A-Za-z]{2}$/.test(String(q?.country ?? ""))) filter.countryCode = String(q.country).toUpperCase();
    const term = clean(q?.q, 60);
    if (term) filter.$or = [{ description: new RegExp(rx(term), "i") }, { commune: new RegExp(rx(term), "i") }, { department: new RegExp(rx(term), "i") }, { roadName: new RegExp(rx(term), "i") }];
    const page = Math.max(1, Math.floor(Number(q?.page) || 1));
    const size = 20;
    const [total, rows] = await Promise.all([this.reports.countDocuments(filter), this.reports.find(filter).sort({ createdAt: -1 }).skip((page - 1) * size).limit(size).lean().exec()]);
    const names = await this.names((rows as Lean[]).map((r) => r.reporterId));
    return { page, pageSize: size, total: Number(total), items: (rows as Lean[]).map((r) => this.adminView(r, names)), counts: await this.counts(), canModerate: Boolean(a && (isSuperAdmin(a) || hasPermission(a, REPORTS_MODERATE))) };
  }

  async counts() {
    const c = async (f: Lean) => Number(await this.reports.countDocuments(f));
    const [open, reported, underReview, verified, resolved, expired, rejected] = await Promise.all([
      c({ status: { $in: ["reported", "under_review"] } }),
      c({ status: "reported" }),
      c({ status: "under_review" }),
      c({ status: "verified" }),
      c({ status: "resolved" }),
      c({ status: "expired" }),
      c({ status: "rejected" }),
    ]);
    return { open, reported, under_review: underReview, verified, resolved, expired, rejected };
  }

  private adminView(r: Lean, names: Map<string, string>) {
    return {
      ...this.publicView(r),
      countryCode: r.countryCode,
      department: r.department,
      commune: r.commune,
      accuracyM: r.accuracyM,
      expectedHours: r.expectedHours,
      // Moderators see who reported (for abuse handling); the public never does.
      reporter: names.get(String(r.reporterId)) ?? "Fockis user",
      reporterId: String(r.reporterId),
      gone: (r.goneBy ?? []).length,
      reviewNote: r.reviewNote ?? "",
      reviewedAt: iso(r.reviewedAt),
      history: (r.history ?? []).map((h: Lean) => ({ action: h.action, note: h.note, at: iso(h.at), by: h.by ? names.get(String(h.by)) ?? "Staff" : "" })),
    };
  }

  async adminDetail(a: Actor | null, id: string) {
    this.canView(a);
    const _id = oid(id);
    const r = _id ? ((await this.reports.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!r) throw new NotFoundException("Report not found.");
    const names = await this.names([r.reporterId, ...(r.history ?? []).map((h: Lean) => h.by)]);
    const nearby = (await this.reports
      .find({ _id: { $ne: r._id }, lat: { $gte: r.lat - degFor(300), $lte: r.lat + degFor(300) }, lon: { $gte: r.lon - degFor(300), $lte: r.lon + degFor(300) } })
      .limit(10)
      .lean()
      .exec()) as Lean[];
    return { ...this.adminView(r, names), nearby: nearby.filter((x) => haversineMeters(r as any, x as any) <= 300).map((x) => this.publicView(x)) };
  }

  /** start_review | verify | reject | resolve | extend (hours) */
  async review(a: Actor | null, id: string, body: Lean, now = new Date()) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, REPORTS_MODERATE))) throw new ForbiddenException("You can't moderate road reports.");
    const me = actorId(a);
    const _id = oid(id);
    const r = _id ? ((await this.reports.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!r) throw new NotFoundException("Report not found.");
    const action = String(body?.action ?? "");
    const note = clean(body?.note, 500);
    const set: Lean = { reviewedBy: oid(me), reviewedAt: now };
    let to: ReportStatus = r.status;
    if (action === "start_review") {
      if (r.status !== "reported") throw new BadRequestException("Only a new community report can be put under review.");
      to = "under_review";
    } else if (action === "verify") {
      if (!["reported", "under_review"].includes(r.status)) throw new BadRequestException("This report can't be verified now.");
      to = "verified";
    } else if (action === "reject") {
      if (!ACTIVE_REPORT.includes(r.status)) throw new BadRequestException("This report is already closed.");
      if (note.length < 3) throw new BadRequestException("Tell the reporter why it wasn't confirmed.");
      to = "rejected";
    } else if (action === "resolve") {
      if (!ACTIVE_REPORT.includes(r.status)) throw new BadRequestException("This report is already closed.");
      to = "resolved";
    } else if (action === "extend") {
      const h = Number(body?.hours);
      if (!Number.isFinite(h) || h < 1 || h > MAX_LIFETIME_HOURS) throw new BadRequestException("Extend by 1 hour to 90 days.");
      if (!ACTIVE_REPORT.includes(r.status)) throw new BadRequestException("Reopen isn't possible; ask for a new report.");
      set.expiresAt = new Date(Math.max(now.getTime(), r.expiresAt ? new Date(r.expiresAt).getTime() : now.getTime()) + h * 3_600_000);
    } else throw new BadRequestException("Unknown action.");
    set.status = to;
    if (note) set.reviewNote = note;
    const done = await this.reports.updateOne({ _id, status: r.status }, { $set: set, $push: { history: { action, by: oid(me), note, at: now } } }).exec();
    if (!done.modifiedCount) throw new ConflictException("Someone else just changed this report. Refresh and try again.");
    if (["verify", "reject", "resolve"].includes(action)) {
      const msg = action === "verify" ? "Your report was verified and is shown on the map as verified." : action === "resolve" ? "The problem you reported was marked as resolved." : `Your report wasn't confirmed.${note ? ` ${note}` : ""}`;
      await this.notify(String(r.reporterId), `${REPORT_LABEL[r.category as ReportCategory]} report: ${REPORT_STATUS_LABEL[to]}`, msg, String(r._id));
    }
    return this.adminDetail(a, id);
  }

  /* -------------------------------------------------------- notifications */

  private async names(ids: unknown[]) {
    const out = new Map<string, string>();
    const User = this.connection?.models["User"];
    const list = [...new Set(ids.filter(Boolean).map(String))].filter((x) => Types.ObjectId.isValid(x));
    if (!User || !list.length) return out;
    const rows = (await User.find({ _id: { $in: list.map((x) => new Types.ObjectId(x)) } }).select("firstName lastName username").lean().exec().catch(() => [])) as Lean[];
    for (const u of rows) out.set(String(u._id), [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || "Fockis user");
    return out;
  }

  private async notify(recipientId: string, title: string, message: string, entityId: string) {
    if (!this.notifications || !Types.ObjectId.isValid(recipientId)) return;
    try {
      await this.notifications.create({ recipientId, type: "SYSTEM", title, message, link: `/map?report=${entityId}`, entityId, entityType: "map_road_report" } as any);
    } catch (e) {
      this.logger.warn(`Could not notify ${recipientId}: ${String(e)}`);
    }
  }

  private async reviewerIds(): Promise<string[]> {
    if (this.reviewerCache && Date.now() - this.reviewerCache.at < 5 * 60_000) return this.reviewerCache.ids;
    const User = this.connection?.models["User"];
    if (!User) return [];
    const Role = this.connection?.models["AdminRole"];
    const roleIds = Role ? ((await Role.find({ isActive: true, permissions: { $in: [REPORTS_VIEW, REPORTS_MODERATE] } }).select("_id").lean().exec().catch(() => [])) as Lean[]).map((r) => r._id) : [];
    const rows = (await User.find({ isActive: { $ne: false }, $or: [{ role: "super_admin" }, { isSuperAdmin: true }, ...(roleIds.length ? [{ adminRoleId: { $in: roleIds } }] : [])] })
      .select("_id")
      .limit(50)
      .lean()
      .exec()
      .catch(() => [])) as Lean[];
    this.reviewerCache = { at: Date.now(), ids: rows.map((r) => String(r._id)) };
    return this.reviewerCache.ids;
  }

  private async notifyReviewers(r: Lean) {
    try {
      const ids = (await this.reviewerIds()).filter((x) => x !== String(r.reporterId));
      const where = [r.commune, r.department, r.countryCode].filter(Boolean).join(", ");
      for (const id of ids) {
        await this.notifications?.create({ recipientId: id, type: "SYSTEM", title: `New road report: ${REPORT_LABEL[r.category as ReportCategory]}`, message: where || "A new report is waiting for review.", link: `/admin/map/reports/${String(r._id)}`, entityId: String(r._id), entityType: "map_road_report" } as any);
      }
    } catch (e) {
      this.logger.warn(`Reviewer notification failed: ${String(e)}`);
    }
  }
}
