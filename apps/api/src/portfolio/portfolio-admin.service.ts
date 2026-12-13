import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { DIFFICULTY, discoverable, exploreCard, searchRegex, type Lean } from "./portfolio.rules";
import { PortfolioService } from "./portfolio.service";

const oid = (v: unknown, what = "record") => {
  if (!Types.ObjectId.isValid(String(v ?? ""))) throw new NotFoundException(`That ${what} was not found.`);
  return new Types.ObjectId(String(v));
};
const reasonOf = (b: Lean) => {
  const r = String(b?.reason ?? "").trim().slice(0, 500);
  if (r.length < 3) throw new BadRequestException("Enter a reason (the owner sees it).");
  return r;
};
const ICONS = ["shield", "code", "network", "hardhat", "briefcase", "heart", "graduation", "palette", "chart", "grid", "book", "flask", "globe", "cpu", "wrench", "camera", "music", "scale", "leaf", "building"];

/**
 * Admin Center → Portfolio Management. Uses the same records as the public
 * pages (no copies). Administrators can feature, suspend, restore and review
 * public content and change discovery settings; they can never make a private
 * portfolio or project public. Every action is written to the audit log.
 */
@Injectable()
export class PortfolioAdminService {
  constructor(private readonly svc: PortfolioService) {}

  private async log(adminId: string, action: string, targetId: unknown, details: string) {
    await this.svc.audit(adminId, `admin.${action}`, targetId, details);
  }

  /* ------------------------------------------------------------------ overview & analytics */

  async overview() {
    const P = this.svc.portfolios;
    const I = this.svc.items;
    const pub = { status: "published" };
    const [portfolios, published, publicCount, discoverableCount, suspended, featuredP, projects, publishedProjects, listed, pending, suspendedProjects, featuredProjects, openReports] = await Promise.all([
      P.countDocuments({}).exec(),
      P.countDocuments(pub).exec(),
      P.countDocuments({ ...pub, visibility: "public" }).exec(),
      P.countDocuments({ ...pub, visibility: "public", discoverable: true, suspendedAt: null }).exec(),
      P.countDocuments({ suspendedAt: { $ne: null } }).exec(),
      P.countDocuments({ featuredAt: { $ne: null } }).exec(),
      I.countDocuments({ kind: { $in: ["project", "lab"] } }).exec(),
      I.countDocuments({ kind: { $in: ["project", "lab"] }, published: true }).exec(),
      I.countDocuments({ listed: true }).exec(),
      I.countDocuments({ pendingReview: true }).exec(),
      I.countDocuments({ suspendedAt: { $ne: null } }).exec(),
      I.countDocuments({ listed: true, featuredAt: { $ne: null } }).exec(),
      this.svc.reports.countDocuments({ status: "open" }).exec(),
    ]);
    const facets = await this.svc.facets();
    const cfg = await this.svc.config();
    return {
      portfolios: { total: Number(portfolios), published: Number(published), public: Number(publicCount), discoverable: Number(discoverableCount), suspended: Number(suspended), featured: Number(featuredP) },
      projects: { total: Number(projects), published: Number(publishedProjects), listed: Number(listed), pendingReview: Number(pending), suspended: Number(suspendedProjects), featured: Number(featuredProjects) },
      openReports: Number(openReports),
      difficulty: facets.difficulty,
      fields: facets.fields,
      discoveryEnabled: cfg.discoveryEnabled !== false,
      requireProjectApproval: cfg.moderation?.requireProjectApproval === true,
    };
  }

  async analytics(days = 30) {
    const n = Math.min(Math.max(Number(days) || 30, 1), 365);
    const since = new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const rows = (await this.svc.views.find({ day: { $gte: since } }).select("day portfolioViews projectViews").limit(50_000).lean().exec()) as Lean[];
    const byDay = new Map<string, { portfolioViews: number; projectViews: number }>();
    for (const r of rows) {
      const d = byDay.get(r.day) ?? { portfolioViews: 0, projectViews: 0 };
      d.portfolioViews += Number(r.portfolioViews ?? 0);
      d.projectViews += Number(r.projectViews ?? 0);
      byDay.set(r.day, d);
    }
    const top = (await this.svc.items.find({ listed: true }).select("listing viewCount").sort({ viewCount: -1 }).limit(10).lean().exec()) as Lean[];
    const days2 = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, v]) => ({ day, ...v }));
    return {
      days: days2,
      totals: { portfolioViews: days2.reduce((s, d) => s + d.portfolioViews, 0), projectViews: days2.reduce((s, d) => s + d.projectViews, 0) },
      topProjects: top
        .sort((a, b) => Number(b.viewCount ?? 0) - Number(a.viewCount ?? 0))
        .map((r) => ({ id: String(r._id), title: r.listing?.title ?? "", username: r.listing?.username ?? "", slug: r.listing?.slug ?? "", views: Number(r.viewCount ?? 0) })),
    };
  }

  /* ------------------------------------------------------------------ lists */

  async portfolios(q: Lean) {
    const filter: Lean = {};
    if (q.state === "published") filter.status = "published";
    if (q.state === "discoverable") Object.assign(filter, { status: "published", visibility: "public", discoverable: true, suspendedAt: null });
    if (q.state === "suspended") filter.suspendedAt = { $ne: null };
    if (q.state === "featured") filter.featuredAt = { $ne: null };
    const search = searchRegex(q.search);
    if (search) filter.$or = [{ username: search }, { searchText: new RegExp(search.source, "i") }];
    const page = Math.max(1, Number(q.page) || 1);
    const [rows, total] = await Promise.all([this.svc.portfolios.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * 25).limit(25).lean().exec(), this.svc.portfolios.countDocuments(filter).exec()]);
    return {
      total: Number(total),
      page,
      items: (rows as Lean[]).map((p) => ({
        id: String(p._id),
        username: p.username,
        name: p.published?.profile?.fullName ?? p.profile?.fullName ?? p.username,
        status: p.status,
        visibility: p.visibility,
        discoverable: discoverable(p),
        teen: p.teen === true,
        featured: Boolean(p.featuredAt),
        suspended: p.suspendedAt ? { at: p.suspendedAt, reason: p.suspendedReason ?? "" } : null,
        projects: discoverable(p) ? exploreCard(p).projects : (p.published?.projects ?? []).length + (p.published?.labs ?? []).length,
        publishedAt: p.publishedAt,
      })),
    };
  }

  async projects(q: Lean) {
    const filter: Lean = { kind: { $in: ["project", "lab"] }, published: true };
    if (q.state === "listed") filter.listed = true;
    if (q.state === "pending") filter.pendingReview = true;
    if (q.state === "suspended") filter.suspendedAt = { $ne: null };
    if (q.state === "featured") Object.assign(filter, { listed: true, featuredAt: { $ne: null } });
    if ((DIFFICULTY as readonly string[]).includes(q.difficulty)) filter["data.difficulty"] = q.difficulty;
    if (q.difficulty === "none") filter["data.difficulty"] = { $in: ["", null] };
    const search = searchRegex(q.search);
    if (search) filter["data.title"] = new RegExp(search.source, "i");
    const page = Math.max(1, Number(q.page) || 1);
    const [rows, total] = await Promise.all([this.svc.items.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * 25).limit(25).lean().exec(), this.svc.items.countDocuments(filter).exec()]);
    const owners = new Map<string, Lean>();
    for (const r of rows as Lean[]) if (!owners.has(String(r.portfolioId))) owners.set(String(r.portfolioId), (await this.svc.portfolios.findById(r.portfolioId).select("username profile.fullName").lean().exec()) as Lean);
    return {
      total: Number(total),
      page,
      items: (rows as Lean[]).map((r) => {
        const o = owners.get(String(r.portfolioId));
        return {
          id: String(r._id),
          title: r.data?.title ?? "",
          slug: r.slug,
          username: o?.username ?? "",
          owner: o?.profile?.fullName ?? o?.username ?? "",
          difficulty: r.data?.difficulty ?? "",
          fieldKey: r.listing?.fieldKey ?? r.data?.fieldKey ?? "",
          visibility: r.visibility,
          listed: r.listed === true,
          pendingReview: r.pendingReview === true,
          featured: Boolean(r.featuredAt),
          suspended: r.suspendedAt ? { at: r.suspendedAt, reason: r.suspendedReason ?? "" } : null,
          views: Number(r.viewCount ?? 0),
          publishedAt: r.publishedAt,
        };
      }),
    };
  }

  /* ------------------------------------------------------------------ feature */

  async featurePortfolio(adminId: string, id: string, featured: boolean) {
    const p = (await this.svc.portfolios.findById(oid(id, "portfolio")).lean().exec()) as Lean | null;
    if (!p) throw new NotFoundException("That portfolio was not found.");
    // Only portfolios the owner made public and discoverable; never a private or unlisted one.
    if (featured && !discoverable(p)) throw new BadRequestException("Only public portfolios that appear in discovery can be featured.");
    await this.svc.portfolios.updateOne({ _id: p._id }, { $set: { featuredAt: featured ? new Date() : null } }).exec();
    await this.bump();
    await this.log(adminId, featured ? "portfolio.featured" : "portfolio.unfeatured", p._id, p.username);
    return { featured };
  }

  async featureProject(adminId: string, id: string, featured: boolean) {
    const it = (await this.svc.items.findById(oid(id, "project")).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("That project was not found.");
    if (featured && it.listed !== true) throw new BadRequestException("Only projects that appear in public discovery can be featured.");
    await this.svc.items.updateOne({ _id: it._id }, { $set: { featuredAt: featured ? new Date() : null } }).exec();
    await this.bump();
    await this.log(adminId, featured ? "project.featured" : "project.unfeatured", it._id, it.data?.title ?? "");
    return { featured };
  }

  /* ------------------------------------------------------------------ moderation */

  async suspendPortfolio(adminId: string, id: string, body: Lean) {
    const reason = reasonOf(body);
    const p = (await this.svc.portfolios.findById(oid(id, "portfolio")).lean().exec()) as Lean | null;
    if (!p) throw new NotFoundException("That portfolio was not found.");
    await this.svc.portfolios.updateOne({ _id: p._id }, { $set: { suspendedAt: new Date(), suspendedReason: reason, featuredAt: null } }).exec();
    await this.svc.syncListings(p._id);
    await this.svc.notify(p.ownerId, "Portfolio suspended", `Your portfolio is hidden from visitors: ${reason}`, "/portfolio/studio");
    await this.log(adminId, "portfolio.suspended", p._id, reason);
    return { suspended: true };
  }

  async restorePortfolio(adminId: string, id: string) {
    const p = (await this.svc.portfolios.findById(oid(id, "portfolio")).lean().exec()) as Lean | null;
    if (!p) throw new NotFoundException("That portfolio was not found.");
    // Restores the owner's own settings; visibility is never changed by an administrator.
    await this.svc.portfolios.updateOne({ _id: p._id }, { $set: { suspendedAt: null, suspendedReason: "" } }).exec();
    await this.svc.syncListings(p._id);
    await this.svc.notify(p.ownerId, "Portfolio restored", "Your portfolio is visible again with your own visibility settings.", "/portfolio/studio");
    await this.log(adminId, "portfolio.restored", p._id, p.username);
    return { suspended: false };
  }

  async suspendProject(adminId: string, id: string, body: Lean) {
    const reason = reasonOf(body);
    const it = (await this.svc.items.findById(oid(id, "project")).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("That project was not found.");
    const p = (await this.svc.portfolios.findById(it.portfolioId).lean().exec()) as Lean | null;
    // Keep the published entry so a restore puts back exactly what the owner had published.
    const pub = p?.published ?? {};
    const entry = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].find((x: Lean) => x.id === String(it._id)) ?? null;
    await this.svc.items.updateOne({ _id: it._id }, { $set: { suspendedAt: new Date(), suspendedReason: reason, suspendedEntry: entry, featuredAt: null } }).exec();
    if (p) await this.svc.removeFromPublished(p, String(it._id));
    await this.svc.syncListings(it.portfolioId);
    await this.svc.notify(it.ownerId, "Project suspended", `“${it.data?.title ?? "Project"}” is hidden from visitors: ${reason}`, "/portfolio/studio/projects");
    await this.log(adminId, "project.suspended", it._id, reason);
    return { suspended: true };
  }

  async restoreProject(adminId: string, id: string) {
    const it = (await this.svc.items.findById(oid(id, "project")).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("That project was not found.");
    await this.svc.items.updateOne({ _id: it._id }, { $set: { suspendedAt: null, suspendedReason: "", suspendedEntry: null } }).exec();
    const p = (await this.svc.portfolios.findById(it.portfolioId).lean().exec()) as Lean | null;
    const entry = it.suspendedEntry;
    // Put back the published entry only if the owner still has it published and it isn't private now.
    if (p?.published && entry && it.published && it.visibility !== "private" && it.status !== "archived") {
      const pub: Lean = { ...p.published };
      const key = entry.unlisted ? "unlistedProjects" : entry.kind === "lab" ? "labs" : "projects";
      pub[key] = [...(pub[key] ?? []).filter((x: Lean) => x.id !== entry.id), entry].sort((a: Lean, b: Lean) => (a.order ?? 0) - (b.order ?? 0));
      await this.svc.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
    }
    await this.svc.syncListings(it.portfolioId);
    await this.svc.notify(it.ownerId, "Project restored", `“${it.data?.title ?? "Project"}” is visible again.`, "/portfolio/studio/projects");
    await this.log(adminId, "project.restored", it._id, it.data?.title ?? "");
    return { suspended: false };
  }

  /** Approves a project when Moderation → "Review projects before they're listed" is on. */
  async approveProject(adminId: string, id: string) {
    const it = (await this.svc.items.findById(oid(id, "project")).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("That project was not found.");
    await this.svc.items.updateOne({ _id: it._id }, { $set: { approvedAt: new Date() } }).exec();
    await this.svc.syncListings(it.portfolioId);
    await this.log(adminId, "project.approved", it._id, it.data?.title ?? "");
    return { approved: true };
  }

  /**
   * Corrects a misleading difficulty level. Requires a reason; the owner is told
   * what changed and why, and the change is in the audit log (never silent).
   */
  async correctDifficulty(adminId: string, id: string, body: Lean) {
    const reason = reasonOf(body);
    const level = String(body?.difficulty ?? "");
    if (!(DIFFICULTY as readonly string[]).includes(level)) throw new BadRequestException("Choose Beginner, Intermediate, Advanced or Expert.");
    const it = (await this.svc.items.findById(oid(id, "project")).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("That project was not found.");
    const from = it.data?.difficulty || "none";
    if (from === level) return { difficulty: level };
    await this.svc.items.updateOne({ _id: it._id }, { $set: { "data.difficulty": level } }).exec();
    // Change only the level in the published copy (no unpublished edits go public).
    const p = (await this.svc.portfolios.findById(it.portfolioId).lean().exec()) as Lean | null;
    if (p?.published) {
      const pub: Lean = { ...p.published };
      for (const key of ["projects", "labs", "unlistedProjects", "featured"]) pub[key] = (pub[key] ?? []).map((x: Lean) => (x && x.id === String(it._id) ? { ...x, difficulty: level } : x));
      await this.svc.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
    }
    await this.svc.syncListings(it.portfolioId);
    const label = (s: string) => (s === "none" ? "no level" : s[0].toUpperCase() + s.slice(1));
    await this.svc.notify(it.ownerId, "Project difficulty changed", `Fockis changed “${it.data?.title ?? "Project"}” from ${label(from)} to ${label(level)}: ${reason}`, `/portfolio/studio/item/${String(it._id)}`);
    await this.log(adminId, "project.difficulty", it._id, `${from} → ${level}: ${reason}`);
    return { difficulty: level };
  }

  async reports(q: Lean) {
    const filter: Lean = {};
    if (["open", "reviewed", "dismissed"].includes(q.status)) filter.status = q.status;
    if (q.reason) filter.reason = String(q.reason).slice(0, 40);
    const page = Math.max(1, Number(q.page) || 1);
    const [rows, total] = await Promise.all([this.svc.reports.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 25).limit(25).lean().exec(), this.svc.reports.countDocuments(filter).exec()]);
    const out: Lean[] = [];
    for (const r of rows as Lean[]) {
      const p = (await this.svc.portfolios.findById(r.portfolioId).select("username").lean().exec()) as Lean | null;
      const it = r.itemId ? ((await this.svc.items.findById(r.itemId).select("data.title data.difficulty slug suspendedAt").lean().exec()) as Lean | null) : null;
      out.push({
        id: String(r._id),
        reason: r.reason,
        details: r.details ?? "",
        status: r.status,
        createdAt: r.createdAt,
        resolution: r.resolution ?? "",
        portfolio: p ? { id: String(r.portfolioId), username: p.username } : null,
        project: it ? { id: String(it._id), title: it.data?.title ?? "", slug: it.slug, difficulty: it.data?.difficulty ?? "", suspended: Boolean(it.suspendedAt) } : null,
      });
    }
    return { total: Number(total), page, items: out };
  }

  async resolveReport(adminId: string, id: string, body: Lean) {
    const status = body?.status === "dismissed" ? "dismissed" : body?.status === "reviewed" ? "reviewed" : null;
    if (!status) throw new BadRequestException("Choose Reviewed or Dismissed.");
    const r = (await this.svc.reports.findById(oid(id, "report")).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That report was not found.");
    const resolution = String(body?.resolution ?? "").slice(0, 500);
    await this.svc.reports.updateOne({ _id: r._id }, { $set: { status, resolution, resolvedBy: oid(adminId, "account"), resolvedAt: new Date() } }).exec();
    await this.log(adminId, `report.${status}`, r._id, resolution);
    return { status };
  }

  /* ------------------------------------------------------------------ settings & fields */

  async settings() {
    const cfg = await this.svc.config();
    return { discoveryEnabled: cfg.discoveryEnabled !== false, home: this.svc.homeSettings(cfg), moderation: { requireProjectApproval: cfg.moderation?.requireProjectApproval === true } };
  }

  async updateSettings(adminId: string, body: Lean) {
    const cfg = await this.svc.config();
    const set: Lean = {};
    if (typeof body?.discoveryEnabled === "boolean") set.discoveryEnabled = body.discoveryEnabled;
    if (body?.home) set.home = this.svc.homeSettings({ home: { ...this.svc.homeSettings(cfg), ...body.home } });
    if (typeof body?.moderation?.requireProjectApproval === "boolean") {
      set.moderation = { ...(cfg.moderation ?? {}), requireProjectApproval: body.moderation.requireProjectApproval };
      // Turning review on doesn't hide what is already listed.
      if (body.moderation.requireProjectApproval && cfg.moderation?.requireProjectApproval !== true) await this.svc.items.updateMany({ listed: true, approvedAt: null }, { $set: { approvedAt: new Date() } }).exec();
    }
    if (!Object.keys(set).length) return this.settings();
    await this.svc.configs.updateOne({ _id: "global" }, { $set: set }).exec();
    await this.svc.syncAll();
    await this.log(adminId, "settings", "global", JSON.stringify(set).slice(0, 200));
    return this.settings();
  }

  async fields() {
    const rows = (await this.svc.fields.find({}).sort({ order: 1 }).lean().exec()) as Lean[];
    const facets = await this.svc.facets();
    return { icons: ICONS, items: rows.map((f) => ({ key: f.key, name: f.name, icon: f.icon, order: f.order ?? 0, active: f.active !== false, projects: facets.fields[f.key] ?? 0, portfolios: facets.portfolios[f.key] ?? 0 })) };
  }

  private cleanField(b: Lean, partial = false) {
    const out: Lean = {};
    if (!partial || b?.name !== undefined) {
      out.name = String(b?.name ?? "").trim().slice(0, 40);
      if (out.name.length < 2) throw new BadRequestException("Enter the field name.");
    }
    if (!partial || b?.icon !== undefined) out.icon = ICONS.includes(String(b?.icon)) ? String(b.icon) : "grid";
    if (b?.order !== undefined) out.order = Math.max(0, Math.min(999, Number(b.order) || 0));
    if (typeof b?.active === "boolean") out.active = b.active;
    return out;
  }

  async createField(adminId: string, body: Lean) {
    const key = String(body?.key ?? "").trim().toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(key)) throw new BadRequestException("Use 2–40 lowercase letters, numbers or hyphens for the key.");
    if (await this.svc.fields.exists({ key })) throw new BadRequestException("That field already exists.");
    const f = this.cleanField(body);
    const last = (await this.svc.fields.findOne({}).sort({ order: -1 }).lean().exec()) as Lean | null;
    await this.svc.fields.create({ key, ...f, order: f.order ?? Number(last?.order ?? 0) + 1, active: f.active ?? true });
    await this.log(adminId, "field.created", key, f.name);
    return this.fields();
  }

  /** Keys never change (projects point at them); deactivate instead of deleting. */
  async updateField(adminId: string, key: string, body: Lean) {
    const f = (await this.svc.fields.findOne({ key: String(key) }).lean().exec()) as Lean | null;
    if (!f) throw new NotFoundException("That field was not found.");
    const set = this.cleanField(body, true);
    await this.svc.fields.updateOne({ _id: f._id }, { $set: set }).exec();
    if (set.name && set.name !== f.name) await this.svc.syncAll();
    await this.log(adminId, "field.updated", key, JSON.stringify(set).slice(0, 200));
    return this.fields();
  }

  async auditLog(q: Lean) {
    const Audit = (this.svc as any).connection?.models?.["AuditLog"];
    if (!Audit) return { items: [], page: 1 };
    const page = Math.max(1, Number(q.page) || 1);
    const filter: Lean = { module: "portfolio" };
    if (q.scope === "admin") filter.action = /^portfolio\.admin\./;
    const rows = (await Audit.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 50).limit(50).lean().exec()) as Lean[];
    return { page, items: rows.map((r) => ({ id: String(r._id), at: r.createdAt, userId: String(r.userId ?? ""), action: String(r.action ?? "").replace(/^portfolio\./, ""), targetId: r.targetId ?? "", details: r.metadata?.details ?? "" })) };
  }

  private async bump() {
    await this.svc.configs.updateOne({ _id: "global" }, { $set: { discoveryChangedAt: new Date() } }).exec();
  }
}
