import { Schema } from "mongoose";

import { ACCOUNT_TYPES, FILE_CATEGORIES, ITEM_KINDS, ITEM_VISIBILITY, LIFECYCLE, VISIBILITY } from "./portfolio.rules";

/**
 * Fockis Portfolio collections (new; nothing existing is changed):
 *  - fockis_portfolios          one per user; profile, settings, the frozen published copy
 *  - fockis_portfolio_items     projects, labs, certificates, education, experience, research, skills
 *  - fockis_portfolio_files     uploaded files (private storage; visitors only after the safety check)
 *  - fockis_portfolio_fields    professional fields shown on the homepage (admin-editable)
 *  - fockis_portfolio_templates templates (the reference design is the default)
 *  - fockis_portfolio_views     daily view counts (no visitor identities)
 *  - fockis_portfolio_config    global switches and limits (one document)
 *  - fockis_portfolio_reports   "Report Portfolio" / "Report Project" from visitors
 *
 * Discovery (homepage, Explore, field pages, search) reads the `listing` card kept
 * on each project document. It is rebuilt from the owner's published copy whenever
 * publishing, visibility or moderation changes, so there is one record per project
 * and no separate copy to keep in step. New fields are optional; old documents work as they are.
 */
export const PORTFOLIO_MODELS = {
  portfolio: "FockisPortfolio",
  item: "FockisPortfolioItem",
  file: "FockisPortfolioFile",
  field: "FockisPortfolioField",
  template: "FockisPortfolioTemplate",
  view: "FockisPortfolioView",
  config: "FockisPortfolioConfig",
  report: "FockisPortfolioReport",
} as const;

export const PortfolioSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, unique: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    profile: {
      accountType: { type: String, enum: ACCOUNT_TYPES, default: "professional" },
      fullName: String,
      field: String,
      title: String,
      school: String,
      program: String,
      expectedGraduation: String,
      country: String,
      city: String,
      bio: String,
      about: String,
      links: { type: [{ label: String, url: String, _id: false }], default: [] },
    },
    photoFileId: { type: Schema.Types.ObjectId, default: null },
    templateKey: { type: String, default: "fockis-professional" },
    customize: { type: Schema.Types.Mixed, default: {} },
    contact: { type: Schema.Types.Mixed, default: { enabled: true, employers: true } },
    resume: { type: Schema.Types.Mixed, default: { mode: "none", visibility: "private" } },
    // Private by default. Draft until the owner publishes.
    visibility: { type: String, enum: VISIBILITY, default: "private", index: true },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    discoverable: { type: Boolean, default: false },
    searchIndexing: { type: Boolean, default: false },
    teen: { type: Boolean, default: false },
    // The copy visitors see; only replaced when the owner publishes.
    published: { type: Schema.Types.Mixed, default: null },
    publishedAt: { type: Date, default: null },
    firstPublishedAt: { type: Date, default: null },
    hasUnpublishedChanges: { type: Boolean, default: false },
    lastSavedAt: { type: Date, default: () => new Date() },
    suspendedAt: { type: Date, default: null },
    suspendedReason: { type: String, default: "" },
    searchText: { type: String, default: "" },
    // Shown in the Portfolio section of the owner's Fockis profile (owner setting).
    showOnProfile: { type: Boolean, default: true },
    // Set by an administrator; only eligible public portfolios can be featured.
    featuredAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_portfolios" },
);
PortfolioSchema.index({ status: 1, visibility: 1, discoverable: 1 });
PortfolioSchema.index({ status: 1, visibility: 1, discoverable: 1, featuredAt: -1 });
PortfolioSchema.index({ searchText: "text" });

export const PortfolioItemSchema = new Schema(
  {
    portfolioId: { type: Schema.Types.ObjectId, required: true, index: true },
    ownerId: { type: Schema.Types.ObjectId, required: true, index: true },
    kind: { type: String, enum: ITEM_KINDS, required: true },
    slug: { type: String, default: "" },
    data: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: LIFECYCLE, default: "draft" },
    published: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    visibility: { type: String, enum: ITEM_VISIBILITY, default: "public" },
    fileIds: { type: [Schema.Types.ObjectId], default: [] },
    order: { type: Number, default: 0 },
    // Owner preference: false keeps a public project off discovery (it stays on the portfolio).
    discoverable: { type: Boolean, default: true },
    // Discovery card, rebuilt from the published copy (see above). `listed` = shown in discovery now.
    listed: { type: Boolean, default: false },
    pendingReview: { type: Boolean, default: false },
    listing: { type: Schema.Types.Mixed, default: null },
    viewCount: { type: Number, default: 0 },
    savedBy: { type: [Schema.Types.ObjectId], default: [] },
    featuredAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    suspendedAt: { type: Date, default: null },
    suspendedReason: { type: String, default: "" },
    // The published entry at suspension, put back on restore.
    suspendedEntry: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "fockis_portfolio_items" },
);
PortfolioItemSchema.index({ listed: 1, "listing.publishedAt": -1 });
PortfolioItemSchema.index({ listed: 1, "listing.fieldKey": 1, "listing.publishedAt": -1 });
PortfolioItemSchema.index({ listed: 1, "listing.difficulty": 1, "listing.publishedAt": -1 });
PortfolioItemSchema.index({ listed: 1, viewCount: -1 });
PortfolioItemSchema.index({ listed: 1, featuredAt: -1 });
PortfolioItemSchema.index({ savedBy: 1 });
PortfolioItemSchema.index({ portfolioId: 1, kind: 1, order: 1 });
PortfolioItemSchema.index({ portfolioId: 1, slug: 1 }, { unique: true, partialFilterExpression: { slug: { $gt: "" } } });

export const PortfolioFileSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, index: true },
    portfolioId: { type: Schema.Types.ObjectId, required: true, index: true },
    itemId: { type: Schema.Types.ObjectId, default: null, index: true },
    category: { type: String, enum: FILE_CATEGORIES, default: "documentation" },
    objectKey: { type: String, required: true },
    originalName: { type: String, required: true },
    ext: String,
    mime: String,
    size: { type: Number, default: 0 },
    description: { type: String, default: "" },
    // sanitized = image re-encoded by Fockis (metadata removed); pending_scan = waits for a malware scanner; rejected = refused.
    scanStatus: { type: String, enum: ["pending_scan", "clean", "sanitized", "rejected"], default: "pending_scan", index: true },
    visibility: { type: String, enum: ["public", "private"], default: "public" },
    allowDownload: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_portfolio_files" },
);

export const PortfolioFieldSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    icon: { type: String, default: "grid" },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "fockis_portfolio_fields" },
);

export const PortfolioTemplateSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    field: { type: String, default: "" },
    accent: { type: String, default: "navy" },
    sectionOrder: { type: [String], default: [] },
    premium: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    isDefault: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "fockis_portfolio_templates" },
);

export const PortfolioViewSchema = new Schema(
  {
    portfolioId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true }, // YYYY-MM-DD (UTC)
    portfolioViews: { type: Number, default: 0 },
    projectViews: { type: Number, default: 0 },
    resumeViews: { type: Number, default: 0 },
    downloads: { type: Number, default: 0 },
    contactClicks: { type: Number, default: 0 },
    referrers: { type: Schema.Types.Mixed, default: {} },
  },
  { collection: "fockis_portfolio_views" },
);
PortfolioViewSchema.index({ portfolioId: 1, day: 1 }, { unique: true });

export const PortfolioConfigSchema = new Schema(
  {
    _id: { type: String, default: "global" },
    enabled: { type: Boolean, default: true },
    creationEnabled: { type: Boolean, default: true },
    discoveryEnabled: { type: Boolean, default: true },
    maxProjects: { type: Number, default: 100 },
    maxItems: { type: Number, default: 500 },
    storageBytes: { type: Number, default: 500 * 1024 * 1024 },
    maxFileBytes: { type: Number, default: 50 * 1024 * 1024 },
    // Homepage sections, counts and default sort (Admin Center → Portfolio → Homepage).
    home: { type: Schema.Types.Mixed, default: {} },
    // e.g. { requireProjectApproval: false } — ordinary publishing is automatic unless turned on.
    moderation: { type: Schema.Types.Mixed, default: {} },
    // Changes whenever public discovery changes; open pages poll it to refresh.
    discoveryChangedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_portfolio_config" },
);

export const PortfolioReportSchema = new Schema(
  {
    portfolioId: { type: Schema.Types.ObjectId, required: true, index: true },
    // Set when a single project was reported.
    itemId: { type: Schema.Types.ObjectId, default: null, index: true },
    reporterId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, required: true },
    details: { type: String, default: "" },
    status: { type: String, enum: ["open", "reviewed", "dismissed"], default: "open", index: true },
    resolvedBy: { type: Schema.Types.ObjectId, default: null },
    resolvedAt: { type: Date, default: null },
    resolution: { type: String, default: "" },
  },
  { timestamps: true, collection: "fockis_portfolio_reports" },
);

export const PORTFOLIO_SCHEMAS = [
  { name: PORTFOLIO_MODELS.portfolio, schema: PortfolioSchema },
  { name: PORTFOLIO_MODELS.item, schema: PortfolioItemSchema },
  { name: PORTFOLIO_MODELS.file, schema: PortfolioFileSchema },
  { name: PORTFOLIO_MODELS.field, schema: PortfolioFieldSchema },
  { name: PORTFOLIO_MODELS.template, schema: PortfolioTemplateSchema },
  { name: PORTFOLIO_MODELS.view, schema: PortfolioViewSchema },
  { name: PORTFOLIO_MODELS.config, schema: PortfolioConfigSchema },
  { name: PORTFOLIO_MODELS.report, schema: PortfolioReportSchema },
];

export const DEFAULT_FIELDS = [
  { key: "cybersecurity", name: "Cybersecurity", icon: "shield" },
  { key: "computer-science", name: "Computer Science", icon: "code" },
  { key: "it-networking", name: "IT & Networking", icon: "network" },
  { key: "engineering", name: "Engineering", icon: "hardhat" },
  { key: "business", name: "Business", icon: "briefcase" },
  { key: "healthcare", name: "Healthcare", icon: "heart" },
  { key: "education", name: "Education", icon: "graduation" },
  { key: "arts-design", name: "Arts & Design", icon: "palette" },
  { key: "data-analytics", name: "Data & Analytics", icon: "chart" },
  { key: "other", name: "Other Fields", icon: "grid" },
];

const ORDER_TECH = ["projects", "labs", "about", "skills", "certificates", "education", "experience", "internships", "research", "resume", "links", "contact"];
const ORDER_ACADEMIC = ["about", "research", "projects", "education", "certificates", "skills", "experience", "internships", "labs", "resume", "links", "contact"];
const ORDER_PRO = ["about", "experience", "projects", "skills", "certificates", "education", "internships", "labs", "research", "resume", "links", "contact"];

export const DEFAULT_TEMPLATES = [
  { key: "fockis-professional", name: "Fockis Professional", description: "The default Fockis portfolio: profile introduction and featured projects first.", field: "", accent: "navy", sectionOrder: ORDER_TECH, isDefault: true },
  { key: "cybersecurity", name: "Cybersecurity", description: "Labs, findings and certifications up front.", field: "cybersecurity", accent: "navy", sectionOrder: ["labs", ...ORDER_TECH.filter((s) => s !== "labs")] },
  { key: "it-networking", name: "IT & Networking", description: "Network labs and topologies first.", field: "it-networking", accent: "slate", sectionOrder: ["labs", ...ORDER_TECH.filter((s) => s !== "labs")] },
  { key: "software-development", name: "Software Development", description: "Projects, skills and repositories.", field: "computer-science", accent: "slate", sectionOrder: ORDER_TECH },
  { key: "student", name: "Student", description: "Education, coursework projects and certificates.", field: "", accent: "navy", sectionOrder: ["about", "education", "projects", "labs", "certificates", "skills", "internships", "experience", "research", "resume", "links", "contact"] },
  { key: "engineering", name: "Engineering", description: "Design projects and technical results.", field: "engineering", accent: "slate", sectionOrder: ORDER_TECH },
  { key: "business", name: "Business", description: "Experience and outcomes first.", field: "business", accent: "burgundy", sectionOrder: ORDER_PRO },
  { key: "academic-research", name: "Academic & Research", description: "Publications and research first.", field: "", accent: "navy", sectionOrder: ORDER_ACADEMIC },
  { key: "creative", name: "Creative", description: "Large project covers and a short bio.", field: "arts-design", accent: "forest", sectionOrder: ORDER_TECH },
  { key: "general-professional", name: "General Professional", description: "Experience, skills and certificates.", field: "", accent: "navy", sectionOrder: ORDER_PRO },
];
