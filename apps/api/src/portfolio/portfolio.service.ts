import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { ageGroupOf } from "../age-assurance/age.rules";
import { NotificationsService } from "../notifications/notifications.service";
import {
  ITEM_KINDS,
  LIFECYCLE,
  PUBLISHABLE,
  PortfolioInputError,
  buildView,
  canViewPublished,
  cleanContact,
  cleanCustomize,
  cleanItem,
  cleanProfile,
  discoverable,
  exploreCard,
  fileIsPublic,
  isOwner,
  normalizeUsername,
  projectItem,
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
    @InjectModel(PORTFOLIO_MODELS.field) private readonly fields: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.template) private readonly templates: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.view) private readonly views: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.config) private readonly configs: Model<any>,
    @InjectModel(PORTFOLIO_MODELS.report) private readonly reports: Model<any>,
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

  private async notify(userId: unknown, title: string, message: string, link: string) {
    await this.notifications.create({ recipientId: String(userId), type: "PORTFOLIO", title, message, entityType: "portfolio", entityId: "", link } as any).catch(() => undefined);
  }

  private async audit(userId: string, action: string, targetId: unknown, details = "") {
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
    if (p.status !== "published") await this.notify(userId, "Portfolio published", `Your portfolio is now ${visibility === "public" ? "public" : "unlisted"} at fockis.com/portfolio/${p.username}.`, `/portfolio/${p.username}`);
    await this.audit(userId, "published", p._id, visibility);
    return this.me(userId);
  }

  async unpublish(userId: string) {
    const p = await this.mine(userId);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { status: "draft", published: null, discoverable: false, hasUnpublishedChanges: false } }).exec();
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
    return { id: String(r._id), kind: r.kind, slug: r.slug, data: r.data ?? {}, status: r.status, published: r.published === true, publishedAt: r.publishedAt, visibility: r.visibility, fileIds: (r.fileIds ?? []).map(String), order: r.order, updatedAt: r.updatedAt, createdAt: r.createdAt };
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
    const last = (await this.items.findOne({ portfolioId: p._id, kind: k }).sort({ order: -1 }).select("order").lean().exec()) as Lean | null;
    const doc = await this.items.create({
      portfolioId: p._id,
      ownerId: p.ownerId,
      kind: k,
      slug: PUBLISHABLE.includes(k) ? await this.uniqueSlug(p._id, data.title) : "",
      data,
      status: PUBLISHABLE.includes(k) ? ((LIFECYCLE as readonly string[]).includes(body?.status) ? body.status : "draft") : "completed",
      visibility: body?.visibility === "private" ? "private" : "public",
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
      if (PUBLISHABLE.includes(r.kind) && body?.regenerateSlug === true) set.slug = await this.uniqueSlug(p._id, set.data.title, r._id);
    }
    if (body?.status && (LIFECYCLE as readonly string[]).includes(body.status)) set.status = body.status;
    if (body?.visibility === "public" || body?.visibility === "private") set.visibility = body.visibility;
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
    await this.touch(p);
    return this.itemView({ ...r, ...set });
  }

  async deleteItem(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOneAndDelete({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That item was not found.");
    if (p.status === "published") await this.removeFromPublished(p, String(r._id));
    await this.touch(p);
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
    const now = new Date();
    await this.items.updateOne({ _id: r._id }, { $set: { published: true, publishedAt: now, visibility: "public" } }).exec();
    if (p.status === "published") await this.replaceInPublished(p, { ...r, published: true, publishedAt: now, visibility: "public" });
    await this.touch(p);
    await this.notify(userId, "Project published", `“${r.data?.title ?? "Project"}” is published${p.status === "published" ? " on your portfolio" : ". It appears once your portfolio is published"}.`, "/portfolio/studio/projects");
    return this.getItem(userId, id);
  }

  async unpublishItem(userId: string, id: string) {
    const p = await this.mine(userId);
    const r = (await this.items.findOne({ _id: oid(id), portfolioId: p._id }).lean().exec()) as Lean | null;
    if (!r || !PUBLISHABLE.includes(r.kind)) throw new NotFoundException("That project was not found.");
    await this.items.updateOne({ _id: r._id }, { $set: { published: false } }).exec();
    if (p.status === "published") await this.removeFromPublished(p, String(r._id));
    await this.touch(p);
    return this.getItem(userId, id);
  }

  private async replaceInPublished(p: Lean, item: Lean) {
    const fresh = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    if (!fresh?.published) return;
    const files = (await this.files.find({ portfolioId: p._id, deletedAt: null }).lean().exec()) as Lean[];
    const view = projectItem(item, new Map(files.map((f) => [String(f._id), f])));
    const key = item.kind === "lab" ? "labs" : "projects";
    const list = (fresh.published[key] ?? []).filter((x: Lean) => x.id !== String(item._id));
    if (view) list.push(view);
    list.sort((a: Lean, b: Lean) => (a.order ?? 0) - (b.order ?? 0));
    const pub = { ...fresh.published, [key]: list };
    pub.featured = this.featured(pub, fresh.customize);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
  }

  private async removeFromPublished(p: Lean, itemId: string) {
    const fresh = (await this.portfolios.findById(p._id).lean().exec()) as Lean;
    if (!fresh?.published) return;
    const pub: Lean = { ...fresh.published };
    for (const key of ["projects", "labs", "certificates", "education", "experience", "internships", "research", "skills"]) pub[key] = (pub[key] ?? []).filter((x: Lean) => x.id !== itemId);
    pub.featured = this.featured(pub, fresh.customize);
    await this.portfolios.updateOne({ _id: p._id }, { $set: { published: pub } }).exec();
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
    return {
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
      fields: (fields as Lean[]).map((f) => ({ key: f.key, name: f.name, icon: f.icon })),
      templates: (templates as Lean[]).map((t) => ({ key: t.key, name: t.name, description: t.description, field: t.field, accent: t.accent, premium: t.premium === true, isDefault: t.isDefault === true })),
    };
  }

  private async byUsername(username: string) {
    return (await this.portfolios.findOne({ username: normalizeUsername(username) }).lean().exec()) as Lean | null;
  }

  /** The published portfolio for visitors; the owner also gets a notice when it isn't public yet. */
  async publicView(username: string, viewerId?: string | null) {
    const p = await this.byUsername(username);
    const viewer = { userId: viewerId };
    if (!p || !canViewPublished(p, viewer)) throw new NotFoundException("This portfolio isn't available.");
    const owner = isOwner(p, viewer);
    if (owner && (!p.published || p.status !== "published" || p.visibility === "private")) {
      return { owner: true, notPublic: true, visibility: p.visibility, status: p.status, username: p.username, view: await this.liveView(p, true) };
    }
    return { owner, notPublic: false, visibility: p.visibility, status: p.status, username: p.username, suspended: Boolean(p.suspendedAt), view: p.published };
  }

  async publicProject(username: string, slug: string, viewerId?: string | null) {
    const res = await this.publicView(username, viewerId);
    const view = res.view ?? {};
    const project = [...(view.projects ?? []), ...(view.labs ?? [])].find((x: Lean) => x.slug === String(slug));
    if (!project) throw new NotFoundException("This project isn't available.");
    const related = [...(view.projects ?? []), ...(view.labs ?? [])].filter((x: Lean) => x.slug !== project.slug && !x.draft).slice(0, 3);
    return { owner: res.owner, notPublic: res.notPublic, username: res.username, profile: view.profile, project, related };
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

  async explore(q: Lean) {
    const cfg = await this.config();
    if (cfg.discoveryEnabled === false) return { items: [], total: 0, page: 1 };
    const filter: Lean = { status: "published", visibility: "public", discoverable: true, suspendedAt: null, teen: { $ne: true } };
    if (q.field) filter["published.profile.field"] = String(q.field).slice(0, 60);
    if (q.country) filter["published.profile.country"] = String(q.country).slice(0, 60);
    if (q.skill) filter["published.skills.name"] = String(q.skill).slice(0, 60);
    if (q.search) filter.$text = { $search: String(q.search).slice(0, 100) };
    const page = Math.max(1, Math.min(100, Number(q.page) || 1));
    const [rows, total] = await Promise.all([
      this.portfolios.find(filter).sort({ publishedAt: -1 }).skip((page - 1) * 24).limit(24).lean().exec(),
      this.portfolios.countDocuments(filter).exec(),
    ]);
    return { items: (rows as Lean[]).filter(discoverable).map(exploreCard), total: Number(total), page };
  }

  /** Daily counts only; the owner's own visits and obvious bots aren't counted. */
  async recordView(username: string, body: Lean, viewerId: string | null, userAgent: string) {
    if (/bot|crawl|spider|slurp|preview|facebookexternalhit|headless/i.test(userAgent || "")) return { ok: true };
    const p = await this.byUsername(username);
    if (!p || !canViewPublished(p, { userId: viewerId }) || isOwner(p, { userId: viewerId }) || p.status !== "published") return { ok: true };
    const kind = ["portfolio", "project", "resume", "download", "contact"].includes(body?.kind) ? body.kind : "portfolio";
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

  async report(username: string, body: Lean, viewerId: string | null) {
    const p = await this.byUsername(username);
    if (!p) throw new NotFoundException("This portfolio isn't available.");
    const reason = ["impersonation", "inappropriate", "copyright", "private_information", "spam", "other"].includes(body?.reason) ? body.reason : null;
    if (!reason) throw new BadRequestException("Choose a reason.");
    await this.reports.create({ portfolioId: p._id, reporterId: viewerId && Types.ObjectId.isValid(viewerId) ? new Types.ObjectId(viewerId) : null, reason, details: String(body?.details ?? "").slice(0, 2000) });
    return { received: true };
  }
}
