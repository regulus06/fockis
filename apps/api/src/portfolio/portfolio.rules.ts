/**
 * Fockis Portfolio — pure rules (no database): addresses, field cleaning,
 * visibility and what the public may see. Everything a visitor receives is
 * built here from saved data, so the rules can be tested on their own.
 */

export const ACCOUNT_TYPES = ["student", "professional", "independent_learner", "freelancer", "researcher", "educator", "other"] as const;
export const VISIBILITY = ["private", "unlisted", "public"] as const;
export type Visibility = (typeof VISIBILITY)[number];

export const ITEM_KINDS = ["project", "lab", "certificate", "education", "experience", "research", "skill"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const PUBLISHABLE: ItemKind[] = ["project", "lab"];

export const PROJECT_TYPES = ["practical_lab", "academic", "personal", "professional", "research", "capstone", "internship", "team", "other"] as const;
// Creator-chosen project level (not a Fockis certification). All four are kept; existing values are never changed.
export const DIFFICULTY = ["beginner", "intermediate", "advanced", "expert"] as const;
/** Projects can also be unlisted: open by direct link, never listed anywhere. */
export const ITEM_VISIBILITY = ["public", "unlisted", "private"] as const;
export const LIFECYCLE = ["draft", "in_progress", "completed", "archived"] as const;
export const EDU_STATUS = ["enrolled", "completed", "graduated", "on_hold"] as const;
export const EDU_LEVEL = ["high_school", "certificate", "associate", "bachelor", "master", "doctorate", "bootcamp", "other"] as const;
export const EXP_TYPES = ["employment", "internship", "volunteer", "freelance", "independent", "research"] as const;
export const SKILL_GROUPS = ["technical", "professional", "programming", "networking", "cybersecurity", "operating_systems", "software_tools", "communication", "languages", "other"] as const;
export const SECTIONS = ["projects", "labs", "about", "skills", "certificates", "education", "experience", "internships", "research", "resume", "links", "contact"] as const;
export type SectionKey = (typeof SECTIONS)[number];
export const ACCENTS = ["navy", "slate", "forest", "burgundy"] as const;
export const FONTS = ["modern", "classic"] as const;
export const FILE_CATEGORIES = ["project_report", "lab_file", "configuration", "screenshot", "video", "source_code", "topology", "presentation", "documentation", "certificate", "resume", "profile_photo", "cover"] as const;

/** Paths under /portfolio that can never be a username. */
export const RESERVED = new Set([
  "create", "studio", "explore", "templates", "students", "employers", "help", "examples", "example", "new", "edit", "preview", "settings",
  "admin", "api", "public", "me", "login", "register", "search", "messages", "notifications", "resume", "projects", "about", "contact",
  "fields", "saved", "fockis", "fockisofficial", "official", "support", "staff", "moderator", "security", "root", "system", "null", "undefined", "portfolio",
]);
/** Names that could be used to pose as Fockis staff. */
const IMPERSONATION = /(^|[-_.])(fockis|admin|support|official|staff|moderator)([-_.]|$)/;

export type Lean = Record<string, any>;

/* ------------------------------------------------------------------ addresses */

export function normalizeUsername(raw: unknown) {
  return String(raw ?? "").trim().toLowerCase();
}

/** 3–30 characters: letters, numbers and single hyphens; not reserved or official-looking. */
export function usernameProblem(raw: unknown): null | "invalid" | "reserved" {
  const u = normalizeUsername(raw);
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(u) || u.includes("--")) return "invalid";
  if (RESERVED.has(u) || IMPERSONATION.test(u.replace(/-/g, "."))) return "reserved";
  return null;
}

export function slugify(raw: unknown, max = 70) {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max)
    .replace(/-$/, "");
}

/* ------------------------------------------------------------------ cleaning */

export class PortfolioInputError extends Error {}

const str = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\r\n/g, "\n")
    // Control characters (keep newlines and tabs).
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

const oneOf = <T extends readonly string[]>(v: unknown, list: T, fallback: T[number] | "" = "") =>
  ((list as readonly string[]).includes(String(v)) ? String(v) : fallback) as T[number] | "";

const date = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  // YYYY-MM or YYYY-MM-DD
  return /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(s) ? s : "";
};

const list = (v: unknown, max: number, each: number) =>
  [...new Set((Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => str(x, each)).filter(Boolean))].slice(0, max);

/** Only http(s) links; everything else (javascript:, data:, …) is dropped. */
export function safeUrl(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s || s.length > 500) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const links = (v: unknown, max = 10) =>
  (Array.isArray(v) ? v : [])
    .map((l: Lean) => ({ label: str(l?.label, 60), url: safeUrl(l?.url) }))
    .filter((l) => l.url)
    .slice(0, max);

/** YouTube id from a watch/share/embed link, or "". */
export function youtubeId(raw: unknown): string {
  const url = safeUrl(raw);
  if (!url) return "";
  const u = new URL(url);
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id = "";
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") id = u.searchParams.get("v") ?? u.pathname.split("/").filter(Boolean).pop() ?? "";
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
}

const table = (v: unknown, cols: number, rows = 60) =>
  (Array.isArray(v) ? v : [])
    .slice(0, rows)
    .map((r) => (Array.isArray(r) ? r : []).slice(0, cols).map((c) => str(c, 120)))
    .filter((r) => r.some(Boolean));

const ids = (v: unknown, max = 40) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => /^[a-f0-9]{24}$/i.test(x)))].slice(0, max);

const LONG = 20_000;

/** Documentation fields shared by projects and labs (plain text; code goes in fenced blocks). */
const PROJECT_TEXT: Record<string, number> = {
  title: 140, number: 30, field: 60, category: 80, summary: 300, environment: 2000, requirements: 4000,
  description: LONG, objectives: LONG, scenario: LONG, implementation: LONG, commands: LONG, testing: LONG, results: LONG,
  troubleshooting: LONG, challenges: LONG, lessons: LONG, conclusion: LONG,
  // Lab evidence
  topology: LONG, vlans: LONG, deviceConfig: LONG, routing: LONG, firewallRules: LONG, acls: LONG, findings: LONG, remediation: LONG, verification: LONG,
};

export function cleanItem(kind: ItemKind, b: Lean): Lean {
  const d = b ?? {};
  if (kind === "project" || kind === "lab") {
    const out: Lean = {};
    for (const [k, max] of Object.entries(PROJECT_TEXT)) out[k] = str(d[k], max);
    if (out.title.length < 2) throw new PortfolioInputError("Give the project a title.");
    out.type = oneOf(d.type, PROJECT_TYPES, kind === "lab" ? "practical_lab" : "personal");
    out.difficulty = oneOf(d.difficulty, DIFFICULTY, "");
    // One of the professional field keys (checked against the active list by the service); "" = the portfolio's field.
    out.fieldKey = /^[a-z0-9-]{1,40}$/.test(String(d.fieldKey ?? "")) ? String(d.fieldKey) : "";
    out.tools = list(d.tools, 20, 40);
    out.skills = list(d.skills, 20, 40);
    out.tags = list(d.tags, 15, 30);
    out.contributors = list(d.contributors, 10, 80);
    out.startDate = date(d.startDate);
    out.completionDate = date(d.completionDate);
    out.links = links(d.links);
    out.videoUrl = youtubeId(d.videoUrl) ? safeUrl(d.videoUrl) : "";
    out.ipTable = table(d.ipTable, 6);
    out.coverFileId = ids([d.coverFileId], 1)[0] ?? "";
    out.educationId = ids([d.educationId], 1)[0] ?? "";
    out.customSections = (Array.isArray(d.customSections) ? d.customSections : [])
      .map((s: Lean) => ({ title: str(s?.title, 80), body: str(s?.body, LONG) }))
      .filter((s: Lean) => s.title && s.body)
      .slice(0, 10);
    return out;
  }
  if (kind === "certificate") {
    const out = {
      title: str(d.title, 140),
      issuer: str(d.issuer, 120),
      issueDate: date(d.issueDate),
      expirationDate: date(d.expirationDate),
      credentialId: str(d.credentialId, 80),
      verificationUrl: safeUrl(d.verificationUrl),
      fileId: ids([d.fileId], 1)[0] ?? "",
      description: str(d.description, 2000),
      skills: list(d.skills, 15, 40),
      educationId: ids([d.educationId], 1)[0] ?? "",
    };
    if (out.title.length < 2) throw new PortfolioInputError("Enter the certificate title.");
    return out;
  }
  if (kind === "education") {
    const out = {
      school: str(d.school, 140),
      degree: str(d.degree, 120),
      program: str(d.program, 120),
      fieldOfStudy: str(d.fieldOfStudy, 120),
      level: oneOf(d.level, EDU_LEVEL, ""),
      startDate: date(d.startDate),
      expectedGraduation: date(d.expectedGraduation),
      graduationDate: date(d.graduationDate),
      status: oneOf(d.status, EDU_STATUS, "enrolled"),
      description: str(d.description, 4000),
      achievements: str(d.achievements, 4000),
    };
    if (out.school.length < 2) throw new PortfolioInputError("Enter the school or university.");
    return out;
  }
  if (kind === "experience") {
    const out = {
      organization: str(d.organization, 140),
      position: str(d.position, 140),
      type: oneOf(d.type, EXP_TYPES, "employment"),
      location: str(d.location, 120),
      startDate: date(d.startDate),
      endDate: d.current === true ? "" : date(d.endDate),
      current: d.current === true,
      description: str(d.description, 4000),
      responsibilities: str(d.responsibilities, 6000),
      achievements: str(d.achievements, 4000),
      skills: list(d.skills, 20, 40),
      links: links(d.links, 5),
    };
    if (out.organization.length < 2 || out.position.length < 2) throw new PortfolioInputError("Enter the organization and your position.");
    return out;
  }
  if (kind === "research") {
    const out = {
      title: str(d.title, 200),
      type: str(d.type, 60),
      venue: str(d.venue, 140),
      date: date(d.date),
      authors: str(d.authors, 400),
      abstract: str(d.abstract, 6000),
      url: safeUrl(d.url),
    };
    if (out.title.length < 2) throw new PortfolioInputError("Enter the research title.");
    return out;
  }
  // skill
  const out = { name: str(d.name, 60), group: oneOf(d.group, SKILL_GROUPS, "technical"), level: oneOf(d.level, DIFFICULTY, "") };
  if (!out.name) throw new PortfolioInputError("Enter the skill.");
  return out;
}

/** Portfolio profile fields (the wizard and Customize). */
export function cleanProfile(b: Lean): Lean {
  const d = b ?? {};
  return {
    accountType: oneOf(d.accountType, ACCOUNT_TYPES, "professional"),
    fullName: str(d.fullName, 100),
    field: str(d.field, 60),
    title: str(d.title, 120),
    school: str(d.school, 140),
    program: str(d.program, 120),
    expectedGraduation: date(d.expectedGraduation),
    country: str(d.country, 60),
    city: str(d.city, 80),
    bio: str(d.bio, 1200),
    about: str(d.about, 6000),
    links: links(d.links),
  };
}

export function cleanCustomize(b: Lean, current: Lean = {}): Lean {
  const d = b ?? {};
  const order = (Array.isArray(d.sectionOrder) ? d.sectionOrder : current.sectionOrder ?? SECTIONS).map(String).filter((s: string) => (SECTIONS as readonly string[]).includes(s));
  const full = [...new Set([...order, ...SECTIONS])];
  return {
    accent: oneOf(d.accent ?? current.accent, ACCENTS, "navy"),
    font: oneOf(d.font ?? current.font, FONTS, "modern"),
    sectionOrder: full,
    hiddenSections: list(d.hiddenSections ?? current.hiddenSections, SECTIONS.length, 20).filter((s) => (SECTIONS as readonly string[]).includes(s)),
    featuredProjectIds: ids(d.featuredProjectIds ?? current.featuredProjectIds, 6),
    showStats: (d.showStats ?? current.showStats) === true,
    footerText: str(d.footerText ?? current.footerText, 200),
  };
}

export function cleanContact(b: Lean, current: Lean = {}): Lean {
  const d = b ?? {};
  return {
    enabled: (d.enabled ?? current.enabled ?? true) === true,
    // Who may start a conversation from the portfolio (the existing Messages privacy rules still apply).
    employers: (d.employers ?? current.employers ?? true) === true,
  };
}

/* ------------------------------------------------------------------ visibility */

export type Viewer = { userId?: string | null };

export function isOwner(p: Lean, v: Viewer) {
  return Boolean(v.userId) && String(p.ownerId) === String(v.userId);
}

/** Can this viewer open the published portfolio at all? */
export function canViewPublished(p: Lean, v: Viewer) {
  if (!p) return false;
  if (isOwner(p, v)) return true;
  if (p.suspendedAt) return false;
  if (p.status !== "published" || !p.published) return false;
  return p.visibility === "public" || p.visibility === "unlisted";
}

/** Listed in Explore / search engines only when public, published and opted in. */
export function discoverable(p: Lean) {
  return p.status === "published" && p.visibility === "public" && !p.suspendedAt && p.discoverable === true && !p.teen;
}

export function itemIsPublic(it: Lean) {
  if (PUBLISHABLE.includes(it.kind)) return (it.visibility === "public" || it.visibility === "unlisted") && it.published === true && it.status !== "archived" && !it.suspendedAt;
  return it.visibility === "public";
}

/** File may be shown to visitors: public, linked to visible content, and passed the safety check. */
export function fileIsPublic(f: Lean) {
  return f && f.visibility === "public" && (f.scanStatus === "clean" || f.scanStatus === "sanitized") && !f.deletedAt;
}

/* ------------------------------------------------------------------ public projection */

const PROJECT_PUBLIC_KEYS = [...Object.keys(PROJECT_TEXT), "type", "difficulty", "fieldKey", "tools", "skills", "tags", "contributors", "startDate", "completionDate", "links", "videoUrl", "ipTable", "customSections"];

function fileRef(f: Lean | undefined, owner: boolean) {
  if (!f) return null;
  return { id: String(f._id), name: f.originalName, category: f.category, mime: f.mime, size: f.size, description: f.description ?? "", download: f.allowDownload !== false, ready: owner || fileIsPublic(f), scanStatus: f.scanStatus };
}

/**
 * What a visitor may see of one item. `preview` is the owner's preview (all
 * non-archived items, marked as drafts when they wouldn't be public).
 */
export function projectItem(it: Lean, files: Map<string, Lean>, opts: { preview?: boolean } = {}): Lean | null {
  const visible = itemIsPublic(it);
  if (!visible && !(opts.preview && it.status !== "archived")) return null;
  const owner = Boolean(opts.preview);
  const pick = (f: Lean | undefined) => (f && (owner || fileIsPublic(f)) ? fileRef(f, owner) : null);
  const base: Lean = { id: String(it._id), kind: it.kind, draft: !visible, order: it.order ?? 0 };
  const d = it.data ?? {};
  if (it.kind === "project" || it.kind === "lab") {
    const out: Lean = { ...base, slug: it.slug, status: it.status, publishedAt: it.publishedAt ?? null, updatedAt: it.updatedAt ?? null, unlisted: it.visibility === "unlisted" };
    for (const k of PROJECT_PUBLIC_KEYS) out[k] = d[k];
    out.files = (it.fileIds ?? [])
      .map((id: string) => pick(files.get(String(id))))
      .filter(Boolean);
    // The chosen cover, or else the project's first image, so cards show a picture without an extra step.
    out.cover = pick(files.get(String(d.coverFileId))) ?? out.files.find((f: Lean) => /^image\//.test(String(f.mime ?? ""))) ?? null;
    return out;
  }
  if (it.kind === "certificate") {
    const { fileId, educationId: _e, ...rest } = d;
    return { ...base, ...rest, file: pick(files.get(String(fileId))), verification: "user_uploaded" };
  }
  const { educationId: _e2, ...rest } = d;
  return { ...base, ...rest };
}

export function publicProfile(p: Lean, owner: Lean | null, photo: Lean | null, opts: { preview?: boolean } = {}) {
  const prof = p.profile ?? {};
  return {
    username: p.username,
    fullName: prof.fullName || [owner?.firstName, owner?.lastName].filter(Boolean).join(" ") || p.username,
    title: prof.title,
    field: prof.field,
    accountType: prof.accountType,
    school: prof.school,
    program: prof.program,
    expectedGraduation: prof.expectedGraduation,
    // Only city/country — never an address.
    location: [prof.city, prof.country].filter(Boolean).join(", "),
    country: prof.country,
    bio: prof.bio,
    about: prof.about,
    links: prof.links ?? [],
    photo: photo && (opts.preview || fileIsPublic(photo)) ? { id: String(photo._id) } : null,
    useAccountPhoto: !photo && Boolean(owner?.profilePicture),
    accountPhoto: !photo && owner?.profilePicture ? String(owner.profilePicture) : "",
  };
}

/** The whole public document (also what is frozen at publish time). */
export function buildView(p: Lean, items: Lean[], files: Lean[], owner: Lean | null, opts: { preview?: boolean } = {}) {
  const fmap = new Map(files.map((f) => [String(f._id), f]));
  const byKind = (k: ItemKind) =>
    items
      .filter((it) => it.kind === k)
      .map((it) => projectItem(it, fmap, opts))
      .filter((x): x is Lean => Boolean(x))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const experience = byKind("experience");
  const customize = cleanCustomize(p.customize ?? {});
  // Unlisted projects open by direct link only: kept apart so no list, card or count shows them.
  const listedOnly = (xs: Lean[]) => (opts.preview ? xs : xs.filter((x) => !x.unlisted));
  const projects = listedOnly(byKind("project"));
  const labs = listedOnly(byKind("lab"));
  const unlistedProjects = opts.preview ? [] : [...byKind("project"), ...byKind("lab")].filter((x) => x.unlisted);
  const all = [...projects, ...labs];
  const featuredIds: string[] = customize.featuredProjectIds;
  const featured = featuredIds.length ? featuredIds.map((id) => all.find((x) => x.id === id)).filter(Boolean) : all.filter((x) => !x.draft).slice(0, 3);
  const photo = p.photoFileId ? fmap.get(String(p.photoFileId)) ?? null : null;
  const resumeFile = p.resume?.mode === "file" && p.resume?.fileId ? fmap.get(String(p.resume.fileId)) : null;
  const teen = p.teen === true;
  return {
    profile: publicProfile(p, owner, photo, opts),
    template: p.templateKey || "fockis-professional",
    customize,
    featured,
    projects,
    labs,
    unlistedProjects,
    certificates: byKind("certificate"),
    education: byKind("education"),
    experience: experience.filter((e) => e.type !== "internship"),
    internships: experience.filter((e) => e.type === "internship"),
    research: byKind("research"),
    skills: byKind("skill"),
    resume:
      p.resume?.visibility === "public" || opts.preview
        ? p.resume?.mode === "generated"
          ? { mode: "generated" }
          : resumeFile && (opts.preview || fileIsPublic(resumeFile))
            ? { mode: "file", file: fileRef(resumeFile, Boolean(opts.preview)) }
            : null
        : null,
    // Contact goes through Fockis Messages; never an email or phone number. Teens: off.
    contact: !teen && p.contact?.enabled !== false ? { enabled: true, ownerUserId: String(p.ownerId) } : { enabled: false },
    stats: customize.showStats ? { projects: all.filter((x) => !x.draft).length, certificates: byKind("certificate").length, skills: byKind("skill").length } : null,
    poweredBy: true,
    searchIndexing: p.searchIndexing === true && p.visibility === "public" && !teen,
  };
}

/** Explore card: only what the owner published (never unlisted projects). */
export function exploreCard(p: Lean) {
  const v = p.published ?? {};
  return {
    username: p.username,
    fullName: v.profile?.fullName ?? p.username,
    title: v.profile?.title ?? "",
    field: v.profile?.field ?? "",
    accountType: v.profile?.accountType ?? "",
    school: v.profile?.school ?? "",
    bio: String(v.profile?.bio ?? "").slice(0, 200),
    location: v.profile?.country ?? "",
    photo: v.profile?.photo ?? null,
    accountPhoto: v.profile?.accountPhoto ?? "",
    skills: (v.skills ?? []).slice(0, 5).map((s: Lean) => s.name),
    projects: (v.projects ?? []).length + (v.labs ?? []).length,
    featured: Boolean(p.featuredAt),
  };
}

/* ------------------------------------------------------------------ discovery */

/** Why a project is or isn't listed in public discovery (homepage, Explore, fields, search). */
export function projectExposure(p: Lean, it: Lean, cfg: Lean = {}) {
  const reasons: string[] = [];
  if (!it.published) reasons.push("not_published");
  if (it.status === "archived") reasons.push("archived");
  if (it.visibility === "private") reasons.push("project_private");
  if (it.visibility === "unlisted") reasons.push("project_unlisted");
  if (it.discoverable === false) reasons.push("project_not_discoverable");
  if (it.suspendedAt) reasons.push("project_suspended");
  if (p.status !== "published" || !p.published) reasons.push("portfolio_unpublished");
  else if (p.visibility === "private") reasons.push("portfolio_private");
  else if (p.visibility === "unlisted") reasons.push("portfolio_unlisted");
  if (p.suspendedAt) reasons.push("portfolio_suspended");
  if (p.teen) reasons.push("age_privacy");
  else if (p.discoverable !== true) reasons.push("portfolio_not_discoverable");
  if (cfg.discoveryEnabled === false) reasons.push("discovery_off");
  const eligible = reasons.length === 0;
  const needsReview = cfg.moderation?.requireProjectApproval === true && !it.approvedAt;
  return {
    eligible,
    listed: eligible && !needsReview,
    pendingReview: eligible && needsReview,
    // On the owner's public portfolio (direct link for unlisted projects).
    onPortfolio: Boolean(it.published && it.status !== "archived" && it.visibility !== "private" && !it.suspendedAt && p.status === "published" && p.visibility !== "private" && !p.suspendedAt),
    reasons,
  };
}

const lower = (xs: unknown[]) => xs.filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " ").slice(0, 2000);

/** The public card of one published project, built only from the published copy. */
export function projectCard(p: Lean, entry: Lean) {
  const prof = p.published?.profile ?? {};
  const fieldKey = entry.fieldKey || (/^[a-z0-9-]{1,40}$/.test(String(prof.field ?? "")) ? String(prof.field) : "");
  const cover = entry.cover && entry.cover.ready !== false && /^image\//.test(String(entry.cover.mime ?? "")) ? { id: String(entry.cover.id) } : null;
  return {
    id: String(entry.id),
    slug: entry.slug,
    kind: entry.kind,
    username: p.username,
    title: entry.title ?? "",
    summary: entry.summary || String(entry.description ?? "").slice(0, 220),
    difficulty: (DIFFICULTY as readonly string[]).includes(entry.difficulty) ? entry.difficulty : "",
    fieldKey,
    type: entry.type ?? "",
    tools: (entry.tools ?? []).slice(0, 8),
    cover,
    creator: { name: prof.fullName ?? p.username, photo: prof.photo ?? null, accountPhoto: prof.accountPhoto ?? "", audience: prof.accountType === "student" ? "student" : "professional", school: prof.school ?? "" },
    publishedAt: entry.publishedAt ?? null,
    updatedAt: entry.updatedAt ?? entry.publishedAt ?? null,
  };
}

export function cardSearchText(card: Lean, fieldName = "") {
  return lower([card.title, card.summary, ...(card.tools ?? []), card.type, fieldName, card.fieldKey, card.creator?.name, card.username, card.creator?.school]);
}

/** Escaped, case-insensitive search for user text. */
export function searchRegex(raw: unknown) {
  const s = String(raw ?? "").trim().toLowerCase().slice(0, 100);
  return s ? new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : null;
}

/* ------------------------------------------------------------------ files */

export const BLOCKED_EXT = new Set(["exe", "dll", "bat", "cmd", "com", "msi", "scr", "ps1", "vbs", "js", "jar", "sh", "app", "apk", "dmg", "iso", "lnk", "reg", "hta", "cpl", "msp", "html", "htm", "svg", "php", "py"]);
export const ALLOWED_EXT: Record<string, string[]> = {
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  txt: ["text/plain"],
  csv: ["text/csv", "text/plain", "application/vnd.ms-excel"],
  json: ["application/json", "text/plain"],
  yaml: ["application/x-yaml", "text/yaml", "text/plain", "application/octet-stream"],
  yml: ["application/x-yaml", "text/yaml", "text/plain", "application/octet-stream"],
  conf: ["text/plain", "application/octet-stream"],
  cfg: ["text/plain", "application/octet-stream"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  webp: ["image/webp"],
  mp4: ["video/mp4"],
  zip: ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
  pkt: ["application/octet-stream", "application/x-pkt"],
  pka: ["application/octet-stream"],
  // Source code (stored as text, never run)
  c: ["text/plain", "text/x-c", "application/octet-stream"],
  cpp: ["text/plain", "text/x-c++", "application/octet-stream"],
  java: ["text/plain", "text/x-java", "application/octet-stream"],
  ts: ["text/plain", "video/mp2t", "application/octet-stream"],
  go: ["text/plain", "application/octet-stream"],
  rs: ["text/plain", "application/octet-stream"],
  md: ["text/markdown", "text/plain", "application/octet-stream"],
  sql: ["text/plain", "application/sql", "application/octet-stream"],
};
export const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);

/** Checks name, declared type and the first bytes. Returns the extension or a reason. */
export function checkUpload(name: string, mime: string, head: Buffer): { ok: true; ext: string } | { ok: false; reason: string } {
  const clean = String(name ?? "").toLowerCase();
  const parts = clean.split(".");
  const ext = parts.length > 1 ? parts.pop()! : "";
  // Double extensions like report.pdf.exe are caught because only the last part counts and it must be allowed.
  if (!ext || BLOCKED_EXT.has(ext) || parts.some((p) => BLOCKED_EXT.has(p) && p !== parts[0])) return { ok: false, reason: "This file type isn't allowed." };
  const allowed = ALLOWED_EXT[ext];
  if (!allowed) return { ok: false, reason: "This file type isn't allowed." };
  if (mime && !allowed.includes(mime) && mime !== "application/octet-stream") return { ok: false, reason: "The file doesn't match its type." };
  const sig = head.subarray(0, 8);
  const starts = (...b: number[]) => b.every((x, i) => sig[i] === x);
  if (ext === "pdf" && !starts(0x25, 0x50, 0x44, 0x46)) return { ok: false, reason: "This isn't a valid PDF." };
  if (ext === "png" && !starts(0x89, 0x50, 0x4e, 0x47)) return { ok: false, reason: "This isn't a valid PNG image." };
  if ((ext === "jpg" || ext === "jpeg") && !starts(0xff, 0xd8, 0xff)) return { ok: false, reason: "This isn't a valid JPEG image." };
  if (ext === "webp" && !(starts(0x52, 0x49, 0x46, 0x46) && head.subarray(8, 12).toString() === "WEBP")) return { ok: false, reason: "This isn't a valid WebP image." };
  if (["zip", "docx", "pptx"].includes(ext) && !starts(0x50, 0x4b)) return { ok: false, reason: "This file is damaged or isn't the right type." };
  // Windows/Linux executables renamed to something harmless.
  if (starts(0x4d, 0x5a) || starts(0x7f, 0x45, 0x4c, 0x46)) return { ok: false, reason: "Programs can't be uploaded." };
  return { ok: true, ext };
}
