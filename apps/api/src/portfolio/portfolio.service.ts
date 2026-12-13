import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { ageGroupOf } from "../age-assurance/age.rules";
import { NotificationsService } from "../notifications/notifications.service";
import {
  DIFFICULTY,
  ITEM_KINDS,
  LIFECYCLE,
  PUBLISHABLE,
  PortfolioInputError,
  buildView,
  canViewPublished,
  cardSearchText,
  cleanContact,
  cleanCustomize,
  cleanItem,
  cleanProfile,
  discoverable,
  exploreCard,
  fileIsPublic,
  isOwner,
  normalizeUsername,
  projectCard,
  projectExposure,
  projectItem,
  searchRegex,
  slugify,
  usernameProblem,
  type ItemKind,
  type Lean,
} from "./portfolio.rules";
import { DEFAULT_FIELDS, DEFAULT_TEMPLATES, PORTFOLIO_MODELS } from "./portfolio.schemas";

const oid = (v: unknown, what = "item") => {
  if (!Types.ObjectId.isValid(String(v ?? ""))) throw new NotFoundException(`That ${what} was not found.`);
  return new Types.ObjectId(String(v));
};

function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PortfolioInputError) throw new BadRequestException(e.message);
    throw e;
  }
}

/**
 * Fockis Portfolio. The owner is always the signed-in account (never an ID
 * from the request). Visitors only ever receive `published` — the copy made
 * when the owner last published — and only files that passed the safety check.
 */
@Injectable()
export class PortfolioService implements OnModuleInit {
  private readonly logger = new Logger(PortfolioService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(PORTFOLIO_MODELS.portfolio) readonly portfolios: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.item) readonly items: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.file) readonly files: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.field) readonly fields: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.template) readonly templates: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.view) readonly views: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.config) readonly configs: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.report) readonly reports: Model<any>,
    private readonly notifications: NotificationsService,
  ) {}

  /** Adds the default fields and templates once; never overwrites what an administrator changed. */
  async onModuleInit() {
    try {
      for (const [i, f] of DEFAULT_FIELDS.entries()) if (!(await this.fields.exists({ key: f.key }))) await this.fields.create({ ...f, order: i });
      for (const [i, t] of DEFAULT_TEMPLATES.entries()) if (!(await this.templates.exists({ key: t.key }))) await this.templates.create({ ...t, order: i });
      if (!(await this.configs.exists({ _id: "global" }))) await this.configs.create({ _id: "global" });
    } catch (e) {
      this.logger.warn(`Portfolio seeding skipped: ${String(e)}`);
    }
    // Builds discovery cards for portfolios published before discovery existed (idempotent; only writes changes).
    setTimeout(() => {
      this.syncPublished().catch((e) => this.logger.warn(`Portfolio discovery sync skipped: ${String(e)}`));
    }, 5_000).unref?.();
  }

  private get users() {
    return this.connection.models["User"];
  }

  async config(): Promise<Lean> {
    return ((await this.configs.findById("global").lean().exec()) as Lean) ?? { enabled: true, creationEnabled: true, discoveryEnabled: true, maxProjects: 100, maxItems: 500, storageBytes: 500 * 1024 * 1024, maxFileBytes: 50 * 1024 * 1024 };
  }

  private async user(id: unknown) {
    if (!this.users) return null;
    return (await this.users.findById(String(id)).select("firstName lastName username email profilePicture birthDate countryCode country city").lean().exec()) as Lean | null;
  }

  async notify(userId: unknown, title: string, message: string, link: string) {
    await this.notifications.create({ recipientId: String(userId), type: "PORTFOLIO", title, message, entityType: "portfolio", entityId: "", link } as any).catch(() => undefined);
  }

  async audit(userId: string, action: string, targetId: unknown, details = "") {
    const Audit = this.connection.models["AuditLog"];
    if (!Audit) return;
    await Audit.create({ userId, action: `portfolio.${action}`, module: "portfolio", targetId: String(targetId ?? ""), metadata: { details: details.slice(0, 200) } }).catch(() => undefined);
  }

  /** The caller's portfolio or 404. */
  async mine(userId: string) {
    const p = (await this.portfolios.findOne({ ownerId: oid(userId, "account") }).lean().exec()) as Lean | null;
    if (!p) throw new NotFoundException({ code: "NO_PORTFOLIO", message: "Create your portfolio first." });
    return p;
  }

  private async touch(p: Lean) {
    await this.portfolios.updateOne({ _id: p._id }, { $set: { lastSavedAt: new Date(), ...(p.status === "published" ? { hasUnpublishedChanges: true } : {}) } }).exec();
  }

  /* ================================================================ owner: portfolio */

  /** Studio status + wizard prefill from the Fockis account. */
  async me(userId: string) {
    const [p, u, cfg] = await Promise.all([this.portfolios.findOne({ ownerId: oid(userId, "account") }).lean().exec(), this.user(userId), this.config()]);
    const prefill = {
      fullName: [u?.firstName, u?.lastName].filter(Boolean).join(" "),
      country: u?.country || u?.countryCode || "",
      city: u?.city || "",
      photo: u?.profilePicture || "",
      suggestedUsername: slugify([u?.firstName, u?.lastName].filter(Boolean).join("") || u?.username || "", 30).replace(/-/g, ""),
      teen: ageGroupOf(u ?? {}) === "teen",
    };
    if (!p) return { portfolio: null, prefill, enabled: cfg.enabled !== false, creationEnabled: cfg.creationEnabled !== false };
    return { portfolio: await this.ownerView(p as Lean), prefill, enabled: cfg.enabled !== false, creationEnabled: cfg.creationEnabled !== false };
  }

  private async ownerView(p: Lean) {
    const counts = await this.items.aggregate([{ $match: { portfolioId: p._id } }, { $group: { _id: { kind: "$kind", published: "$published", status: "$status" }, n: { $sum: 1 } } }]).exec();
    const c = (pred: (k: Lean) => boolean) => counts.filter((x: Lean) => pred(x._id)).reduce((s: number, x: Lean) => s + x.n, 0);
    const views = await this.views.aggregate([{ $match: { portfolioId: p._id } }, { $group: { _id: null, v: { $sum: "$portfolioViews" } } }]).exec();
    const used = await this.files.aggregate([{ $match: { ownerId: p.ownerId, deletedAt: null } }, { $group: { _id: null, s: { $sum: "$size" } } }]).exec();
    const cfg = await this.config();
    return {
      id: String(p._id),
      username: p.username,
      profile: p.profile ?? {},
      photoFileId: p.photoFileId ? String(p.photoFileId) : null,
      templateKey: p.templateKey,
      customize: cleanCustomize(p.customize ?? {}),
      contact: cleanContact(p.contact ?? {}),
      resume: p.resume ?? { mode: "none", visibility: "private" },
      visibility: p.visibility,
      status: p.status,
      discoverable: p.discoverable === true,
      searchIndexing: p.searchIndexing === true,
      showOnProfile: p.showOnProfile !== false,
      teen: p.teen === true,
      hasUnpublishedChanges: p.hasUnpublishedChanges === true,
      lastSavedAt: p.lastSavedAt,
      publishedAt: p.publishedAt,
      suspended: p.suspendedAt ? { at: p.suspendedAt, reason: p.suspendedReason } : null,
      stats: {
        projects: c((k) => k.kind === "project"),
        labs: c((k) => k.kind === "lab"),
        certificates: c((k) => k.kind === "certificate"),
        published: c((k) => PUBLISHABLE.includes(k.kind) && k.published === true),
        drafts: c((k) => PUBLISHABLE.includes(k.kind) && k.published !== true && k.status !== "archived"),
        views: Number(views[0]?.v ?? 0),
        skills: c((k) => k.kind === "skill"),
      },
      storage: { used: Number(used[0]?.s ?? 0), limit: Number(cfg.storageBytes) },
    };
  }

  async usernameAvailable(userId: string, raw: string) {
    const u = normalizeUsername(raw);
    const problem = usernameProblem(u);
    if (problem) return { available: false, reason: problem };
    const taken = await this.portfolios.findOne({ username: u }).select("ownerId").lean().exec();
    return { available: !taken || String((taken as Lean).ownerId) === userId, reason: taken && String((taken as Lean).ownerId) !== userId ? "taken" : null };
  }

  async create(userId: string, body: Lean) {
    const cfg = await this.config();
    if (cfg.enabled === false || cfg.creationEnabled === false) throw new ForbiddenException("New portfolios aren't available right now.");
    if (await this.portfolios.exists({ ownerId: oid(userId) })) throw new ConflictException("You already have a portfolio. Open Portfolio Studio.");
    const username = normalizeUsername(body?.username);
    const problem = usernameProblem(username);
    if (problem) throw new BadRequestException(problem === "reserved" ? "That address is reserved. Choose another." : "Use 3–30 letters, numbers or hyphens.");
    if (await this.portfolios.exists({ username })) throw new ConflictException("That address is taken. Choose another.");
    const profile = cleanProfile(body?.profile ?? {});
    if (profile.fullName.length < 2) throw new BadRequestException("Enter your full name.");
    const u = await this.user(userId);
    const templateKey = (await this.templates.exists({ key: String(body?.templateKey ?? ""), active: true })) ? String(body.templateKey) : "fockis-professional";
    const tpl = (await this.templates.findOne({ key: templateKey }).lean().exec()) as Lean | null;
    let p: Lean;
    try {
      p = (
        await this.portfolios.create({
          ownerId: oid(userId),
          username,
          profile,
          templateKey,
          customize: cleanCustomize({ accent: tpl?.accent, sectionOrder: tpl?.sectionOrder }),
          contact: cleanContact(body?.contact ?? {}),
          // Always private and unpublished to start.
          visibility: "private",
          status: "draft",
          teen: ageGroupOf(u ?? {}) === "teen",
        })
      ).toObject();
    } catch (e: any) {
      if (e?.code === 11000) throw new ConflictException("That address is taken. Choose another.");
      throw e;
    }
    // Optional first entries from the wizard (each one is checked like any other).
    const initial = body?.initial ?? {};
    for (const kind of ["education", "skill", "certificate", "experience", "project"] as ItemKind[]) {
      const rows = Array.isArray(initial[kind]) ? initial[kind] : initial[kind] ? [initial[kind]] : [];
      for (const row of rows.slice(0, 20)) {
        try {
          await this.createItem(userId, kind, { data: row }, p);
        } catch (e) {
          if (!(e instanceof BadRequestException)) throw e;
        }
      }
    }
    await this.notify(userId, "Portfolio created", "Your private portfolio is ready. Add projects in Portfolio Studio — nothing is public until you publish.", "/portfolio/studio");
    await this.audit(userId, "created", p._id);
    return this.me(userId);
  }

  async updateProfile(userId: string, body: Lean) {
    const p = await this.mine(userId);
    const set: Lean = {};
    if (body?.profile) set.profile = wrap(() => cleanProfile({ ...(p.profile ?? {}), ...body.profile }));
    if (body?.customize) set.customize = cleanCustomize(body.customize, p.customize ?? {});
    if (body?.contact) set.contact = cleanContact(body.contact, p.contact ?? {});
    if (body?.templateKey !== undefined) {
      // Changing the template only changes the layout; content is never removed.
      if (!(await this.templates.exists({ key: String(body.templateKey), active: true }))) throw new BadRequestException("That template isn't available.");
      set.templateKey = String(body.templateKey);
    }
    if (body?.photoFileId !== undefined) {
      if (body.photoFileId === null) set.photoFileId = null;
      else {
        const f = (await this.files.findOne({ _id: oid(body.photoFileId, "file"), ownerId: p.ownerId, deletedAt: null }).lean().exec()) as Lean | null;
        if (!f || !["png", "jpg", "jpeg", "webp"].includes(String(f.ext))) throw new BadRequestException("Choose an image you uploaded.");
        set.photoFileId = f._id;
      }
    }
    if (typeof body?.showOnProfile === "boolean") set.showOnProfile = body.showOnProfile;
    if (body?.resume) {
      const mode = ["none", "file", "generated"].includes(body.resume.mode) ? body.resume.mode : "none";
      let fileId = null;
      if (mode === "file") {
        const f = (await this.files.findOne({ _id: oid(body.resume.fileId, "file"), ownerId: p.ownerId, deletedAt: null }).lean().exec()) as Lean | null;
        if (!f) throw new BadRequestException("Upload your résumé first.");
        fileId = f._id;
      }
      set.resume = { mode, fileId, visibility: body.resume.visibility === "public" ? "public" : "private" };
    }
    if (body?.username !== undefined && normalizeUsername(body.username) !== p.username) {
      const check = await this.usernameAvailable(userId, body.username);
      if (!check.available) throw new BadRequestException(check.reason === "taken" ? "That address is taken." : check.reason === "reserved" ? "That address is reserved." : "Use 3–30 letters, numbers or hyphens.");
      set.username = normalizeUsername(body.username);
    }
    if (!Object.keys(set).length) return this.me(userId);
    try {
      await this.portfolios.updateOne({ _id: p._id }, { $set: set }).exec();
    } catch (e: any) {
      if (e?.code === 11000) throw new ConflictException("That address is taken.");
      throw e;
    }
    await this.touch(p);
    return this.me(userId);
  }

  /** Publish (or publish new changes). Needs explicit confirmation; private stays private. */
  async publish(userId: string, body: Lean) {
    if (body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: "Confirm that you want to make your portfolio visible." });
    const p = await this.mine(userId);
    if (p.suspendedAt) throw new ForbiddenException("This portfolio is suspended. Contact Fockis Support.");
    const visibility = body.visibility === "unlisted" ? "unlisted" : body.visibility === "public" ? "public" : p.visibility === "private" ? null : p.visibility;
    if (!visibility) throw new BadRequestException("Choose Public or Unlisted to publish.");
    const cfg = await this.config();
    const teen = p.teen === true;
    const view = await this.liveView(p, false);
    const now = new Date();
    const set: Lean = {
      visibility,
      status: "published",
      published: view,
      publishedAt: now,
      hasUnpublishedChanges: false,
      // Teens: never listed in Explore or search engines.
      discoverable: !teen && cfg.discoveryEnabled !== false && visibility === "public" && body.discoverable === true,
      searchIndexing: !teen && visibility === "public" && body.searchIndexing === true,
      searchText: [view.profile.fullName, view.profile.title, view.profile.field, view.profile.country, ...(view.skills ?? []).map((s: Lean) => s.name)].filter(Boolean).join(" "),
    };
    if (!p.firstPublishedAt) set.firstPublishedAt = now;
    await this.portfolios.updateOne({ _id: p._id }, { $set: set }).exec();
    await this.syncListings(p._id);
    if (p.status !== "published") await this.notify(userId, "Portfolio published", `Your portfolio is now ${visibility === "public" ? "public" : "unlisted"} at fockis.com/portfolio/${p.username}.`, `/portfolio/${p.username}`);
    await this.audit(userId, "published", p._id, visibility);
    return this.me(userId);
  }

  async unpublish(userId: string) {
    const p = await this.mine(userId);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { status: "draft", published: null, discoverable: false, hasUnpublishedChanges: false } }).exec();
    await this.syncListings(p._id);
    await this.notify(userId, "Portfolio unpublished", "Your portfolio is no longer visible to visitors. Your content is kept.", "/portfolio/studio");
    await this.audit(userId, "unpublished", p._id);
    return this.me(userId);
  }

  /** Private hides the published copy at once (content and the copy are kept). */
  async setVisibility(userId: string, body: Lean) {
    const p = await this.mine(userId);
    const v = ["private", "unlisted", "public"].includes(body?.visibility) ? body.visibility : null;
    if (!v) throw new BadRequestException("Choose a visibility.");
    if (v !== "private" && p.status !== "published") return this.publish(userId, { ...body, visibility: v });
    if (v !== "private" && body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: "Confirm the change." });
    const teen = p.teen === true;
    await this.portfolios
      .updateOne(
        { _id: p._id },
        { $set: { visibility: v, discoverable: v === "public" && !teen && body?.discoverable === true, searchIndexing: v === "public" && !teen && body?.searchIndexing === true } },
      )
      .exec();
    await this.syncListings(p._id);
    await this.audit(userId, "visibility", p._id, v);
    return this.me(userId);
  }

  /** Current content as visitors would see it after publishing (or the owner preview with drafts). */
  private async liveView(p: Lean, preview: boolean) {
    const [items, files, owner] = await Promise.all([
      this.items.find({ portfolioId: p._id }).lean().exec(),
      this.files.find({ portfolioId: p._id, deletedAt: null }).lean().exec(),
      this.user(p.ownerId),
    ]);
    return buildView(p, items as Lean[], files as Lean[], owner, { preview });
  }

  async preview(userId: string) {
    const p = await this.mine(userId);
    return { username: p.username, status: p.status, visibility: p.visibility, view: await this.liveView(p, true) };
  }

  async deletePortfolio(userId: string, body: Lean, storage: { deleteObject(key: string): Promise<void> }) {
    const p = await this.mine(userId);
    if (normalizeUsername(body?.confirmUsername) !== p.username) throw new BadRequestException("Type your portfolio address to confirm.");
    const files = (await this.files.find({ portfolioId: p._id }).lean().exec()) as Lean[];
    for (const f of files) await storage.deleteObject(f.objectKey).catch(() => undefined);
    await this.files.deleteMany({ portfolioId: p._id }).exec();
    await this.items.deleteMany({ portfolioId: p._id }).exec();
    await this.views.deleteMany({ portfolioId: p._id }).exec();
    await this.portfolios.deleteOne({ _id: p._id }).exec();
    await this.configs.updateOne({ _id: "global" }, { $set: { discoveryChangedAt: new Date() } }).exec();
    await this.audit(userId, "deleted", p._id);
    return { deleted: true };
  }

  async exportData(userId: string) {
    const p = await this.mine(userId);
    const [items, files] = await Promise.all([this.items.find({ portfolioId: p._id }).lean().exec(), this.files.find({ portfolioId: p._id, deletedAt: null }).select("-objectKey").lean().exec()]);
    const { published: _pub, searchText: _s, ...rest } = p;
    return { exportedAt: new Date().toISOString(), portfolio: rest, items, files };
  }

  /* ================================================================ owner: items */

  private kind(k: string): ItemKind {
    if (!(ITEM_KINDS as readonly string[]).includes(k)) throw new NotFoundException("Unknown section.");
    return k as ItemKind;
  }

  async listItems(userId: string, kind: string, q: Lean = {}) {
    const p = await this.mine(userId);
    const k = this.kind(kind);
    const filter: Lean = { portfolioId: p._id, kind: k };
    if (q.status && (LIFECYCLE as readonly string[]).includes(q.status)) filter.status = q.status;
    if (q.published === "true") filter.published = true;
    if (q.published === "false") filter.published = false;
    const rows = (await this.items.find(filter).sort(q.sort === "recent" ? { updatedAt: -1 } : { order: 1, createdAt: 1 }).limit(500).lean().exec()) as Lean[];
    const search = String(q.search ?? "").trim().toLowerCase();
    const out = rows.filter((r) => !search || JSON.stringify(r.data ?? {}).toLowerCase().includes(search));
    return out.map((r) => this.itemView(r));
  }

  private itemView(r: Lean) {
    return {
      id: String(r._id),
      kind: r.kind,
      slug: r.slug,
      data: r.data ?? {},
      status: r.status,
      published: r.published === true,
      publishedAt: r.publishedAt,
      visibility: r.visibility,
      discoverable: r.discoverable !== false,
      listed: r.listed === true,
      pendingReview: r.pendingReview === true,
      views: Number(r.viewCount ?? 0),
      suspended: r.suspendedAt ? { at: r.suspendedAt, reason: r.suspendedReason ?? "" } : null,
      fileIds: (r.fileIds ?? []).map(String),
      order: r.order,
      updatedAt: r.updatedAt,
      createdAt: r.createdAt,
    };
  }

  /** Field keys must be one of the active professional fields. */
  private async checkField(data: Lean) {
    if (data.fieldKey && !(await this.fields.exists({ key: data.fieldKey, active: true }))) throw new BadRequestException("Choose one of the professional fields.");
  }

  async getItem(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That item was not found.");
    return this.itemView(r);
  }

  private async uniqueSlug(portfolioId: unknown, title: string, except?: unknown) {
    const base = slugify(title) || "project";
    for (let i = 0; i < 50; i++) {
      const s = i ? `${base}-${i + 1}` : base;
      const hit = await this.items.findOne({ portfolioId, slug: s }).select("_id").lean().exec();
      if (!hit || (except && String((hit as Lean)._id) === String(except))) return s;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  async createItem(userId: string, kindRaw: string, body: Lean, known?: Lean) {
    const p = known ?? (await this.mine(userId));
    const k = this.kind(kindRaw);
    const data = wrap(() => cleanItem(k, body?.data ?? {}));
    const cfg = await this.config();
    const total = Number(await this.items.countDocuments({ portfolioId: p._id }).exec());
    if (total >= Number(cfg.maxItems)) throw new ForbiddenException({ code: "LIMIT", message: "You've reached the number of entries your plan allows." });
    if (PUBLISHABLE.includes(k)) {
      const projects = Number(await this.items.countDocuments({ portfolioId: p._id, kind: { $in: PUBLISHABLE } }).exec());
      if (projects >= Number(cfg.maxProjects)) throw new ForbiddenException({ code: "LIMIT", message: "You've reached the number of projects your plan allows. Your drafts are kept." });
    }
    await this.checkRefs(p, data);
    await this.checkField(data);
    const last = (await this.items.findOne({ portfolioId: p._id, kind: k }).sort({ order: -1 }).select("order").lean().exec()) as Lean | null;
    const doc = await this.items.create({
      portfolioId: p._id,
      ownerId: p.ownerId,
      kind: k,
      slug: PUBLISHABLE.includes(k) ? await this.uniqueSlug(p._id, data.title) : "",
      data,
      status: PUBLISHABLE.includes(k) ? ((LIFECYCLE as readonly string[]).includes(body?.status) ? body.status : "draft") : "completed",
      visibility: body?.visibility === "private" ? "private" : body?.visibility === "unlisted" && PUBLISHABLE.includes(k) ? "unlisted" : "public",
      discoverable: body?.discoverable !== false,
      published: false,
      order: Number(last?.order ?? -1) + 1,
    });
    await this.touch(p);
    return this.itemView(doc.toObject());
  }

  /** Files and education referenced by an item must belong to this portfolio. */
  private async checkRefs(p: Lean, data: Lean) {
    const fileIds = [data.coverFileId, data.fileId].filter(Boolean);
    if (fileIds.length && Number(await this.files.countDocuments({ _id: { $in: fileIds.map((x: string) => new Types.ObjectId(x)) }, portfolioId: p._id, deletedAt: null }).exec()) !== fileIds.length) throw new BadRequestException("Choose a file you uploaded to this portfolio.");
    if (data.educationId && !(await this.items.exists({ _id: new Types.ObjectId(data.educationId), portfolioId: p._id, kind: "education" }))) throw new BadRequestException("Choose one of your education entries.");
  }

  async updateItem(userId: string, id: string, body: Lean) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That item was not found.");
    const set: Lean = {};
    if (body?.data) {
      set.data = wrap(() => cleanItem(r.kind, { ...(r.data ?? {}), ...body.data }));
      await this.checkRefs(p, set.data);
      if (set.data.fieldKey !== r.data?.fieldKey) await this.checkField(set.data);
      if (PUBLISHABLE.includes(r.kind) && body?.regenerateSlug === true) set.slug = await this.uniqueSlug(p._id, set.data.title, r._id);
    }
    if (body?.status && (LIFECYCLE as readonly string[]).includes(body.status)) set.status = body.status;
    if (body?.visibility === "public" || body?.visibility === "private" || (body?.visibility === "unlisted" && PUBLISHABLE.includes(r.kind))) set.visibility = body.visibility;
    if (typeof body?.discoverable === "boolean" && PUBLISHABLE.includes(r.kind)) set.discoverable = body.discoverable;
    if (Array.isArray(body?.fileIds)) {
      const ids = [...new Set(body.fileIds.map(String))].filter((x) => Types.ObjectId.isValid(x)).slice(0, 60) as string[];
      const n = Number(await this.files.countDocuments({ _id: { $in: ids.map((x) => new Types.ObjectId(x)) }, portfolioId: p._id, deletedAt: null }).exec());
      if (n !== ids.length) throw new BadRequestException("Choose files you uploaded to this portfolio.");
      set.fileIds = ids.map((x) => new Types.ObjectId(x));
    }
    if (!Object.keys(set).length) return this.itemView(r);
    await this.items.updateOne({ _id: r._id }, { $set: set }).exec();
    // Making something private, or archiving it, takes it off the public copy straight away.
    if ((set.visibility === "private" || set.status === "archived") && p.status === "published") await this.removeFromPublished(p, String(r._id));
    // Public ↔ unlisted moves the already-published entry without publishing any draft edits.
    else if ((set.visibility === "public" || set.visibility === "unlisted") && set.visibility !== r.visibility && p.status === "published") await this.moveInPublished(p, String(r._id), set.visibility === "unlisted");
    await this.touch(p);
    if (PUBLISHABLE.includes(r.kind) && (set.visibility || set.status || set.discoverable !== undefined)) await this.syncListings(p._id);
    return this.getItem(userId, id);
  }

  async deleteItem(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOneAndDelete({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That item was not found.");
    if (p.status === "published") await this.removeFromPublished(p, String(r._id));
    await this.touch(p);
    if (PUBLISHABLE.includes(r.kind)) await this.syncListings(p._id);
    return { deleted: true };
  }

  async duplicateItem(userId: string, id: string) {
    const r = await this.getItem(userId, id);
    return this.createItem(userId, r.kind, { data: { ...r.data, title: r.data.title ? `${r.data.title} (copy)` : undefined }, visibility: r.visibility });
  }

  async reorder(userId: string, kind: string, ids: unknown) {
    const p = await this.mine(userId);
    const k = this.kind(kind);
    const list = (Array.isArray(ids) ? ids : []).map(String).filter((x) => Types.ObjectId.isValid(x)).slice(0, 500);
    for (const [i, id] of list.entries()) await this.items.updateOne({ _id: new Types.ObjectId(id), portfolioId: p._id, kind: k }, { $set: { order: i } }).exec();
    await this.touch(p);
    return this.listItems(userId, k);
  }

  /** Publish one project or lab. If the portfolio is already published it appears right away (after confirmation). */
  async publishItem(userId: string, id: string, body: Lean) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r || !PUBLISHABLE.includes(r.kind)) throw new NotFoundException("That project was not found.");
    if (p.status === "published" && body?.confirm !== true) throw new BadRequestException({ code: "CONFIRM_REQUIRED", message: "Confirm that this project should be visible on your portfolio." });
    if (r.status === "archived") throw new BadRequestException("Restore the project before publishing it.");
    if (r.suspendedAt) throw new ForbiddenException("This project is suspended. Contact Fockis Support.");
    // The creator picks the level; Fockis never guesses it. Old published projects stay up until they're published again.
    if (!(DIFFICULTY as readonly string[]).includes(r.data?.difficulty)) throw new BadRequestException({ code: "DIFFICULTY_REQUIRED", message: "Choose a difficulty level before publishing." });
    const visibility = body?.visibility === "unlisted" ? "unlisted" : body?.visibility === "public" ? "public" : r.visibility === "unlisted" ? "unlisted" : "public";
    const now = new Date();
    const set: Lean = { published: true, publishedAt: r.publishedAt ?? now, visibility };
    if (typeof body?.discoverable === "boolean") set.discoverable = body.discoverable;
    await this.items.updateOne({ _id: r._id }, { $set: set }).exec();
    const fresh = { ...r, ...set, updatedAt: now };
    if (p.status === "published") await this.replaceInPublished(p, fresh);
    await this.touch(p);
    await this.syncListings(p._id);
    const after = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    const saved = (await this.items.findById(r._id).lean().exec()) as Lean;
    const exposure = projectExposure(after, saved, await this.config());
    await this.notify(userId, "Project published", `“${r.data?.title ?? "Project"}” is published${exposure.onPortfolio ? " on your portfolio" : ". It appears once your portfolio is published"}.`, "/portfolio/studio/projects");
    return { ...this.itemView(saved), exposure, username: p.username };
  }

  /** Where a project appears now, and why not elsewhere (shown before and after publishing). */
  async itemExposure(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r || !PUBLISHABLE.includes(r.kind)) throw new NotFoundException("That project was not found.");
    const cfg = await this.config();
    // As if published now (with the visibility the owner would choose).
    const would = projectExposure(p, { ...r, published: true }, cfg);
    return { now: projectExposure(p, r, cfg), ifPublished: would, username: p.username, portfolio: { status: p.status, visibility: p.visibility, discoverable: p.discoverable === true, teen: p.teen === true } };
  }

  async unpublishItem(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r || !PUBLISHABLE.includes(r.kind)) throw new NotFoundException("That project was not found.");
    await this.items.updateOne({ _id: r._id }, { $set: { published: false } }).exec();
    if (p.status === "published") await this.removeFromPublished(p, String(r._id));
    await this.touch(p);
    await this.syncListings(p._id);
    return this.getItem(userId, id);
  }

  private async replaceInPublished(p: Lean, item: Lean) {
    const fresh = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    if (!fresh?.published) return;
    const files = (await this.files.find({ portfolioId: p._id, deletedAt: null }).lean().exec()) as Lean[];
    const view = projectItem(item, new Map(files.map((f) => [String(f._id), f])));
    const key = item.kind === "lab" ? "labs" : "projects";
    const id = String(item._id);
    const list = (fresh.published[key] ?? []).filter((x: Lean) => x.id !== id);
    const hidden = (fresh.published.unlistedProjects ?? []).filter((x: Lean) => x.id !== id);
    if (view && view.unlisted) hidden.push(view);
    else if (view) list.push(view);
    list.sort((a: Lean, b: Lean) => (a.order ?? 0) - (b.order ?? 0));
    const pub = { ...fresh.published, [key]: list, unlistedProjects: hidden };
    pub.featured = this.featured(pub, fresh.customize);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
  }

  async removeFromPublished(p: Lean, itemId: string) {
    const fresh = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    if (!fresh?.published) return;
    const pub: Lean = { ...fresh.published };
    for (const key of ["projects", "labs", "unlistedProjects", "certificates", "education", "experience", "internships", "research", "skills"]) pub[key] = (pub[key] ?? []).filter((x: Lean) => x.id !== itemId);
    pub.featured = this.featured(pub, fresh.customize);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
  }

  /** Moves a published entry between the listed and unlisted lists (content unchanged). */
  private async moveInPublished(p: Lean, itemId: string, unlisted: boolean) {
    const fresh = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    if (!fresh?.published) return;
    const pub: Lean = { ...fresh.published };
    const all = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])];
    const entry = all.find((x: Lean) => x.id === itemId);
    if (!entry) return;
    for (const key of ["projects", "labs", "unlistedProjects"]) pub[key] = (pub[key] ?? []).filter((x: Lean) => x.id !== itemId);
    const moved = { ...entry, unlisted };
    if (unlisted) pub.unlistedProjects.push(moved);
    else pub[entry.kind === "lab" ? "labs" : "projects"].push(moved);
    pub.featured = this.featured(pub, fresh.customize);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
  }

  /* ================================================================ discovery listings */

  async fieldNames(): Promise<Map<string, string>> {
    const rows = (await this.fields.find({}).lean().exec()) as Lean[];
    return new Map(rows.map((f) => [String(f.key), String(f.name)]));
  }

  /**
   * Rebuilds the discovery card of every project in one portfolio from its
   * published copy. Called after anything that changes what the public may see,
   * so the homepage, Explore, field pages and search update without anyone placing projects by hand.
   */
  async syncListings(portfolioId: unknown) {
    const p = (await this.portfolios.findById(portfolioId).lean().exec()) as Lean | null;
    const rows = (await this.items.find({ portfolioId, kind: { $in: PUBLISHABLE } }).lean().exec()) as Lean[];
    const cfg = await this.config();
    const names = await this.fieldNames();
    const pub = p?.published ?? {};
    const entries = new Map<string, Lean>([...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].map((e: Lean) => [String(e.id), e]));
    let changed = false;
    for (const it of rows) {
      const ex = p ? projectExposure(p, it, cfg) : null;
      const entry = entries.get(String(it._id));
      let listing: Lean | null = null;
      if (p && ex?.eligible && entry && !entry.unlisted) {
        const card = projectCard(p, entry);
        listing = { ...card, searchText: cardSearchText(card, names.get(card.fieldKey) ?? "") };
      }
      const listed = Boolean(listing && ex?.listed);
      const pendingReview = Boolean(listing && ex?.pendingReview);
      if (listed === (it.listed === true) && pendingReview === (it.pendingReview === true) && JSON.stringify(listing) === JSON.stringify(it.listing ?? null)) continue;
      await this.items.updateOne({ _id: it._id }, { $set: { listed, pendingReview, listing } }).exec();
      changed = true;
    }
    if (changed) await this.configs.updateOne({ _id: "global" }, { $set: { discoveryChangedAt: new Date() } }).exec();
  }

  private async syncPublished() {
    const ids = (await this.portfolios.find({ status: "published" }).select("_id").lean().exec()) as Lean[];
    for (const r of ids) await this.syncListings(r._id);
  }

  /** Re-lists every portfolio (after an administrator changes discovery or moderation settings). */
  async syncAll() {
    const ids = (await this.portfolios.find({}).select("_id").lean().exec()) as Lean[];
    for (const r of ids) await this.syncListings(r._id);
    await this.configs.updateOne({ _id: "global" }, { $set: { discoveryChangedAt: new Date() } }).exec();
  }

  private featured(pub: Lean, customize: Lean) {
    const all = [...(pub.projects ?? []), ...(pub.labs ?? [])];
    const ids: string[] = cleanCustomize(customize ?? {}).featuredProjectIds;
    return ids.length ? ids.map((id) => all.find((x: Lean) => x.id === id)).filter(Boolean) : all.slice(0, 3);
  }

  async analytics(userId: string, days = 30) {
    const p = await this.mine(userId);
    const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86_400_000).toISOString().slice(0, 10);
    const rows = (await this.views.find({ portfolioId: p._id, day: { $gte: since } }).sort({ day: 1 }).lean().exec()) as Lean[];
    const sum = (k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
    const refs: Lean = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.referrers ?? {})) refs[k] = (refs[k] ?? 0) + Number(v);
    const projects = (await this.items.find({ portfolioId: p._id, kind: { $in: PUBLISHABLE } }).select("data.title slug viewCount listed published visibility").lean().exec()) as Lean[];
    return {
      projects: projects
        .map((r) => ({ id: String(r._id), title: r.data?.title ?? "", slug: r.slug, views: Number(r.viewCount ?? 0), listed: r.listed === true, published: r.published === true, visibility: r.visibility }))
        .sort((a, b) => b.views - a.views),
      days: rows.map((r) => ({ day: r.day, portfolioViews: r.portfolioViews ?? 0, projectViews: r.projectViews ?? 0, resumeViews: r.resumeViews ?? 0, downloads: r.downloads ?? 0, contactClicks: r.contactClicks ?? 0 })),
      totals: { portfolioViews: sum("portfolioViews"), projectViews: sum("projectViews"), resumeViews: sum("resumeViews"), downloads: sum("downloads"), contactClicks: sum("contactClicks") },
      referrers: Object.entries(refs)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 10)
        .map(([source, count]) => ({ source: source.replace(/_/g, "."), count })),
    };
  }

  /* ================================================================ public */

  async catalog() {
    const [fields, templates] = await Promise.all([this.fields.find({ active: true }).sort({ order: 1 }).lean().exec(), this.templates.find({ active: true }).sort({ order: 1 }).lean().exec()]);
    return {
      home: this.homeSettings(await this.config()),
      difficulty: DIFFICULTY,
      fields: (fields as Lean[]).map((f) => ({ key: f.key, name: f.name, icon: f.icon })),
      templates: (templates as Lean[]).map((t) => ({ key: t.key, name: t.name, description: t.description, field: t.field, accent: t.accent, premium: t.premium === true, isDefault: t.isDefault === true })),
    };
  }

  private async byUsername(username: string) {
    return (await this.portfolios.findOne({ username: normalizeUsername(username) }).lean().exec()) as Lean | null;
  }

  /** View counts of the projects in a published copy (real counts kept on each project). */
  private async viewCounts(p: Lean, view: Lean) {
    const ids = [...(view?.projects ?? []), ...(view?.labs ?? []), ...(view?.unlistedProjects ?? [])].map((x: Lean) => x.id).filter((x: string) => Types.ObjectId.isValid(x));
    if (!ids.length) return {};
    const rows = (await this.items.find({ _id: { $in: ids.map((x: string) => new Types.ObjectId(x)) }, portfolioId: p._id }).select("viewCount").lean().exec()) as Lean[];
    return Object.fromEntries(rows.map((r) => [String(r._id), Number(r.viewCount ?? 0)]));
  }

  /** The published portfolio for visitors; the owner also gets a notice when it isn't public yet. */
  async publicView(username: string, viewerId?: string | null) {
    const p = await this.byUsername(username);
    const viewer = { userId: viewerId };
    if (!p || !canViewPublished(p, viewer)) throw new NotFoundException("This portfolio isn't available.");
    const owner = isOwner(p, viewer);
    if (owner && (!p.published || p.status !== "published" || p.visibility === "private")) {
      const view = await this.liveView(p, true);
      return { owner: true, notPublic: true, visibility: p.visibility, status: p.status, username: p.username, view, views: await this.viewCounts(p, view) };
    }
    const { unlistedProjects: _hidden, ...view } = p.published ?? {};
    return { owner, notPublic: false, visibility: p.visibility, status: p.status, username: p.username, suspended: Boolean(p.suspendedAt), view, views: await this.viewCounts(p, p.published) };
  }

  async publicProject(username: string, slug: string, viewerId?: string | null) {
    const p = await this.byUsername(username);
    if (!p || !canViewPublished(p, { userId: viewerId })) throw new NotFoundException("This project isn't available.");
    const owner = isOwner(p, { userId: viewerId });
    const notPublic = owner && (!p.published || p.status !== "published" || p.visibility === "private");
    const view = notPublic ? await this.liveView(p, true) : (p.published ?? {});
    const listed = [...(view.projects ?? []), ...(view.labs ?? [])];
    // Unlisted projects open by their direct link only.
    const project = [...listed, ...(view.unlistedProjects ?? [])].find((x: Lean) => x.slug === String(slug));
    if (!project) throw new NotFoundException("This project isn't available.");
    const related = listed.filter((x: Lean) => x.slug !== project.slug && !x.draft).slice(0, 3);
    const row = Types.ObjectId.isValid(project.id) ? ((await this.items.findOne({ _id: new Types.ObjectId(project.id), portfolioId: p._id }).select("viewCount savedBy").lean().exec()) as Lean | null) : null;
    const names = await this.fieldNames();
    const card = projectCard({ ...p, published: view }, project);
    return {
      owner,
      notPublic,
      username: p.username,
      profile: view.profile,
      project: { ...project, fieldKey: card.fieldKey, fieldName: names.get(card.fieldKey) ?? "" },
      related: related.map((x: Lean) => projectCard({ ...p, published: view }, x)),
      views: Number(row?.viewCount ?? 0),
      relatedViews: await this.viewCounts(p, { projects: related }),
      saved: Boolean(viewerId && (row?.savedBy ?? []).some((x: unknown) => String(x) === String(viewerId))),
    };
  }

  /** A file a visitor may open: in the published copy, passed the safety check, not deleted. */
  async publicFile(username: string, fileId: string, viewerId?: string | null) {
    const p = await this.byUsername(username);
    if (!p || !canViewPublished(p, { userId: viewerId })) throw new NotFoundException("File not found.");
    const f = (await this.files.findOne({ _id: oid(fileId, "file"), portfolioId: p._id, deletedAt: null }).lean().exec()) as Lean | null;
    if (!f) throw new NotFoundException("File not found.");
    if (isOwner(p, { userId: viewerId })) return f;
    const inPublished = JSON.stringify(p.published ?? {}).includes(`"id":"${String(f._id)}"`);
    if (!inPublished || !fileIsPublic(f)) throw new NotFoundException("File not found.");
    return f;
  }

  /** Public portfolios (Discover Public Portfolios, Explore → Portfolios, field pages). */
  async explore(q: Lean) {
    const cfg = await this.config();
    const size = Math.max(1, Math.min(48, Number(q.limit) || 24));
    const page = Math.max(1, Math.min(200, Number(q.page) || 1));
    if (cfg.discoveryEnabled === false) return { items: [], total: 0, page, pageSize: size };
    const filter: Lean = { status: "published", visibility: "public", discoverable: true, suspendedAt: null, teen: { $ne: true } };
    if (q.field) filter["published.profile.field"] = String(q.field).slice(0, 60);
    if (q.country) filter["published.profile.country"] = String(q.country).slice(0, 60);
    if (q.skill) filter["published.skills.name"] = String(q.skill).slice(0, 60);
    if (q.audience === "student") filter["published.profile.accountType"] = "student";
    if (q.audience === "professional") filter["published.profile.accountType"] = { $ne: "student" };
    if (q.featured === "1" || q.featured === "true") filter.featuredAt = { $ne: null };
    const school = searchRegex(q.school);
    if (school) filter["published.profile.school"] = new RegExp(school.source, "i");
    const search = searchRegex(q.search);
    if (search) filter.searchText = new RegExp(search.source, "i");
    const sort: Lean = q.sort === "featured" ? { featuredAt: -1, publishedAt: -1 } : q.sort === "name" ? { "published.profile.fullName": 1 } : { publishedAt: -1 };
    const [rows, total] = await Promise.all([this.portfolios.find(filter).sort(sort).skip((page - 1) * size).limit(size).lean().exec(), this.portfolios.countDocuments(filter).exec()]);
    return { items: (rows as Lean[]).filter(discoverable).map(exploreCard), total: Number(total), page, pageSize: size };
  }

  /** Published projects for discovery: the homepage, Explore → Projects, field pages and search. */
  async publicProjects(q: Lean) {
    const cfg = await this.config();
    const size = Math.max(1, Math.min(48, Number(q.limit) || 12));
    const page = Math.max(1, Math.min(200, Number(q.page) || 1));
    if (cfg.discoveryEnabled === false) return { items: [], total: 0, page, pageSize: size };
    const filter: Lean = { listed: true };
    if ((DIFFICULTY as readonly string[]).includes(q.difficulty)) filter["listing.difficulty"] = q.difficulty;
    if (/^[a-z0-9-]{1,40}$/.test(String(q.field ?? ""))) filter["listing.fieldKey"] = String(q.field);
    if (/^[a-z_]{1,30}$/.test(String(q.type ?? ""))) filter["listing.type"] = String(q.type);
    if (q.creator) filter["listing.username"] = normalizeUsername(q.creator).slice(0, 30);
    if (q.audience === "student" || q.audience === "professional") filter["listing.creator.audience"] = q.audience;
    const tool = searchRegex(q.tool);
    if (tool) filter["listing.tools"] = new RegExp(`^${tool.source}$`, "i");
    const days = Number(q.since);
    if ([7, 30, 90, 365].includes(days)) filter["listing.publishedAt"] = { $gte: new Date(Date.now() - days * 86_400_000) };
    if (q.featured === "1" || q.featured === "true") filter.featuredAt = { $ne: null };
    const search = searchRegex(q.search);
    if (search) filter["listing.searchText"] = search;
    const sort: Lean =
      q.sort === "views" ? { viewCount: -1, "listing.publishedAt": -1 } : q.sort === "featured" ? { featuredAt: -1, "listing.publishedAt": -1 } : q.sort === "oldest" ? { "listing.publishedAt": 1 } : { "listing.publishedAt": -1 };
    const [rows, total] = await Promise.all([
      this.items.find(filter).select("listing viewCount featuredAt").sort(sort).skip((page - 1) * size).limit(size).lean().exec(),
      this.items.countDocuments(filter).exec(),
    ]);
    return { items: (rows as Lean[]).map((r) => this.publicCard(r)), total: Number(total), page, pageSize: size };
  }

  private publicCard(r: Lean) {
    const { searchText: _s, ...card } = r.listing ?? {};
    return { ...card, views: Number(r.viewCount ?? 0), featured: Boolean(r.featuredAt) };
  }

  /** Counts for field cards and the filter lists (from listed projects only). */
  async facets() {
    const cfg = await this.config();
    if (cfg.discoveryEnabled === false) return { fields: {}, difficulty: {}, tools: [], types: {}, portfolios: {} };
    const rows = (await this.items.find({ listed: true }).select("listing.fieldKey listing.difficulty listing.tools listing.type").limit(5000).lean().exec()) as Lean[];
    const fields: Lean = {};
    const difficulty: Lean = {};
    const types: Lean = {};
    const tools = new Map<string, number>();
    for (const r of rows) {
      const l = r.listing ?? {};
      if (l.fieldKey) fields[l.fieldKey] = (fields[l.fieldKey] ?? 0) + 1;
      if (l.difficulty) difficulty[l.difficulty] = (difficulty[l.difficulty] ?? 0) + 1;
      if (l.type) types[l.type] = (types[l.type] ?? 0) + 1;
      for (const t of l.tools ?? []) tools.set(String(t), (tools.get(String(t)) ?? 0) + 1);
    }
    const ports = (await this.portfolios.find({ status: "published", visibility: "public", discoverable: true, suspendedAt: null, teen: { $ne: true } }).select("published.profile.field").limit(5000).lean().exec()) as Lean[];
    const portfolios: Lean = {};
    for (const p of ports) {
      const f = p.published?.profile?.field;
      if (f) portfolios[f] = (portfolios[f] ?? 0) + 1;
    }
    return {
      fields,
      difficulty,
      types,
      portfolios,
      tools: [...tools.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([name, count]) => ({ name, count })),
    };
  }

  /** Open pages poll this (it's tiny) and refetch only when something public changed. */
  async changes() {
    const cfg = await this.config();
    return { version: cfg.discoveryChangedAt ? new Date(cfg.discoveryChangedAt).toISOString() : "" };
  }

  /** Homepage settings an administrator chose (sections, counts, default sort). */
  homeSettings(cfg: Lean) {
    const h = cfg.home ?? {};
    const all = ["fields", "projects", "portfolios", "examples", "templates"];
    const order = [...new Set([...(Array.isArray(h.order) ? h.order.filter((x: string) => all.includes(x)) : []), ...all])];
    const hidden = Array.isArray(h.hidden) ? h.hidden.filter((x: string) => all.includes(x)) : [];
    const n = (v: unknown, d: number) => Math.max(3, Math.min(24, Number(v) || d));
    return { order, hidden, projectsCount: n(h.projectsCount, 6), portfoliosCount: n(h.portfoliosCount, 3), defaultSort: ["recent", "views", "featured"].includes(h.defaultSort) ? h.defaultSort : "recent" };
  }

  /** The Portfolio section of someone's Fockis profile: only a public, published portfolio the owner chose to show. */
  async byUser(userId: string) {
    if (!Types.ObjectId.isValid(String(userId ?? ""))) return { portfolio: null };
    const p = (await this.portfolios.findOne({ ownerId: new Types.ObjectId(String(userId)) }).lean().exec()) as Lean | null;
    // Teen portfolios aren't surfaced outside their own address (age privacy).
    if (!p || p.status !== "published" || p.visibility !== "public" || p.suspendedAt || p.teen || p.showOnProfile === false || !p.published) return { portfolio: null };
    const view = p.published;
    const list = [...(view.projects ?? []), ...(view.labs ?? [])];
    const featured = (view.featured ?? []).filter((x: Lean) => x && !x.unlisted);
    const pick = (featured.length ? featured : list).slice(0, 3);
    const views = await this.viewCounts(p, { projects: pick });
    return {
      portfolio: {
        ...exploreCard(p),
        projectCards: pick.map((x: Lean) => ({ ...projectCard(p, x), views: views[x.id] ?? 0 })),
      },
    };
  }

  /* ================================================================ saved projects */

  /** A project the viewer can see on a public or unlisted portfolio. */
  private async visibleProject(itemId: string, viewerId: string | null) {
    const it = (await this.items.findOne({ _id: oid(itemId, "project"), kind: { $in: PUBLISHABLE } }).lean().exec()) as Lean | null;
    if (!it) throw new NotFoundException("This project isn't available.");
    const p = (await this.portfolios.findById(it.portfolioId).lean().exec()) as Lean | null;
    if (!p || !canViewPublished(p, { userId: viewerId })) throw new NotFoundException("This project isn't available.");
    const pub = p.published ?? {};
    const entry = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].find((x: Lean) => x.id === String(it._id));
    if (!entry && !isOwner(p, { userId: viewerId })) throw new NotFoundException("This project isn't available.");
    return { it, p, entry };
  }

  async toggleSave(userId: string, itemId: string, save: boolean) {
    const { it } = await this.visibleProject(itemId, userId);
    const uid = oid(userId, "account");
    await this.items.updateOne({ _id: it._id }, save ? { $addToSet: { savedBy: uid } } : { $pull: { savedBy: uid } }).exec();
    return { saved: save };
  }

  /** The viewer's saved projects that are still visible to them. */
  async savedProjects(userId: string) {
    const rows = (await this.items.find({ savedBy: oid(userId, "account") }).sort({ updatedAt: -1 }).limit(200).lean().exec()) as Lean[];
    const out: Lean[] = [];
    for (const r of rows) {
      const p = (await this.portfolios.findById(r.portfolioId).lean().exec()) as Lean | null;
      if (!p || !canViewPublished(p, { userId }) || p.status !== "published" || p.visibility === "private") continue;
      const pub = p.published ?? {};
      const entry = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].find((x: Lean) => x.id === String(r._id));
      if (entry) out.push({ ...projectCard(p, entry), views: Number(r.viewCount ?? 0) });
    }
    return { items: out };
  }

  /** Daily counts only; the owner's own visits and obvious bots aren't counted. */
  async recordView(username: string, body: Lean, viewerId: string | null, userAgent: string, ip = "") {
    if (!userAgent || /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|curl|wget|python|httpclient|axios|node-fetch/i.test(userAgent)) return { ok: true };
    const p = await this.byUsername(username);
    if (!p || !canViewPublished(p, { userId: viewerId }) || isOwner(p, { userId: viewerId }) || p.status !== "published") return { ok: true };
    const kind = ["portfolio", "project", "resume", "download", "contact"].includes(body?.kind) ? body.kind : "portfolio";
    if (kind === "project" || kind === "portfolio") {
      // One counted view per visitor per page every 6 hours: refreshing doesn't add views.
      const who = viewerId || `${ip}|${userAgent}`.slice(0, 300);
      if (this.seenRecently(`${who}|${p._id}|${kind}|${String(body?.slug ?? "")}`)) return { ok: true };
    }
    if (kind === "project" && body?.slug) {
      const pub = p.published ?? {};
      const entry = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].find((x: Lean) => x.slug === String(body.slug));
      if (entry && Types.ObjectId.isValid(entry.id)) await this.items.updateOne({ _id: new Types.ObjectId(entry.id), portfolioId: p._id }, { $inc: { viewCount: 1 } }).exec();
    }
    const field = { portfolio: "portfolioViews", project: "projectViews", resume: "resumeViews", download: "downloads", contact: "contactClicks" }[kind as string]!;
    const inc: Lean = { [field]: 1 };
    if (kind === "portfolio") {
      let ref = "direct";
      try {
        const h = new URL(String(body?.referrer ?? "")).hostname.replace(/^www\./, "");
        if (h) ref = h.replace(/\./g, "_").slice(0, 60);
      } catch {
        /* no referrer */
      }
      inc[`referrers.${ref}`] = 1;
    }
    await this.views.updateOne({ portfolioId: p._id, day: new Date().toISOString().slice(0, 10) }, { $inc: inc }, { upsert: true }).exec();
    return { ok: true };
  }

  private seen = new Map<string, number>();
  private seenRecently(key: string) {
    const now = Date.now();
    if (this.seen.size > 50_000) for (const [k, t] of this.seen) if (now - t > 6 * 3_600_000) this.seen.delete(k);
    const last = this.seen.get(key);
    if (last && now - last < 6 * 3_600_000) return true;
    this.seen.set(key, now);
    return false;
  }

  async report(username: string, body: Lean, viewerId: string | null) {
    const p = await this.byUsername(username);
    if (!p || !canViewPublished(p, { userId: viewerId })) throw new NotFoundException("This portfolio isn't available.");
    const reason = ["impersonation", "inappropriate", "copyright", "private_information", "misleading_difficulty", "spam", "other"].includes(body?.reason) ? body.reason : null;
    if (!reason) throw new BadRequestException("Choose a reason.");
    let itemId: Types.ObjectId | null = null;
    if (body?.projectSlug) {
      const pub = p.published ?? {};
      const entry = [...(pub.projects ?? []), ...(pub.labs ?? []), ...(pub.unlistedProjects ?? [])].find((x: Lean) => x.slug === String(body.projectSlug));
      if (!entry) throw new NotFoundException("This project isn't available.");
      itemId = new Types.ObjectId(entry.id);
    }
    await this.reports.create({ status: "open", portfolioId: p._id, itemId, reporterId: viewerId && Types.ObjectId.isValid(viewerId) ? new Types.ObjectId(viewerId) : null, reason, details: String(body?.details ?? "").slice(0, 2000) });
    return { received: true };
  }
}
