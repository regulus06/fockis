/**
 * Admin Center → Platform Services & Support: the "New Service Request" and
 * "New Support Ticket" forms (drafts, final submission, customer and account
 * search), team collaboration (acknowledge, claim, collaborators, team
 * alerts, escalation), the shared live queue / operations display, and
 * temporary problem-specific specialist access.
 *
 * Everything here belongs to the PLATFORM support scope. An organization or a
 * business can be referenced as the affected entity; that never gives its
 * administrators access to the request.
 */

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { Types } from "mongoose";

import { AccountSecurityService } from "../admin/security/platform-security/account-security.service";
import { SecurityEventsService } from "../admin/security/platform-security/security-events.service";
import { actorId, hasPermission, isSuperAdmin, type Actor } from "../reports/utils/actor";
import type { UploadedSupportFile } from "../support/services/support-attachments.service";
import {
  ACCESS_APPROVAL_MINUTES,
  ACCESS_DURATIONS,
  ACCESS_MAX_MINUTES,
  ACCESS_MODES,
  ACCESS_PERMISSIONS,
  ACCOUNT_TYPES,
  ADMIN_SOURCES,
  ADMIN_TICKET_CATEGORIES,
  ASSIGN_MODES,
  CONTACT_METHODS,
  CURRENCIES,
  CUSTOMER_TYPES,
  DEPARTMENTS,
  DEVICES,
  FINAL_STATUSES,
  FREQUENCIES,
  IMPACTS,
  INITIAL_STATUS,
  LANGUAGES,
  PRIORITIES,
  SECURITY_CATEGORIES,
  SS,
  STATUS_LABEL,
  TICKET_PLATFORMS,
  VIEW_ONLY_PERMISSIONS,
} from "./ss.constants";
import { SsCasesService, redactSecrets, safeSubject, sanitizeUrl, str } from "./ss-cases.service";
import { oid, type Lean } from "./ss.schemas";
import { SsStore, fullName } from "./ss.store";

type DeskKind = "service_request" | "ticket";
const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pick = <T extends readonly string[]>(v: unknown, list: T, d: T[number]): T[number] => ((list as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : d);
const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const bool = (v: unknown, d = false) => (v === undefined || v === null || v === "" ? d : v === true || v === "true");
const KEY = /^[A-Za-z0-9-]{16,64}$/;

export const LABELS: Record<string, string> = {
  login_authentication: "Login & Authentication",
  account_access: "Account Access",
  website_not_loading: "Website Not Loading",
  page_configuration: "Page Configuration",
  organization_management: "Organization Management",
  business_management: "Business Management",
  membership: "Membership",
  smart_checkin: "Smart Check-in",
  attendance: "Attendance",
  marketplace: "Marketplace",
  product_upload: "Product Upload",
  payments_billing: "Payments & Billing",
  subscriptions: "Subscriptions",
  academy: "Academy",
  courses_certificates: "Courses & Certificates",
  meetings: "Meetings",
  fockis_live: "Fockis Live",
  messaging: "Messaging",
  notifications: "Notifications",
  file_uploads: "File Uploads",
  mobile_application: "Mobile Application",
  security: "Security",
  performance: "Performance",
  other_technical: "Other Technical Problems",
  public_pages: "Public pages",
  business_pages: "Business pages",
  organization_pages: "Organization pages",
  church_pages: "Church pages",
  seller_center: "Seller Center",
  employer_center: "Employer Center",
  live_streaming: "Live streaming",
  messages: "Messages",
  payments: "Payments",
  billing: "Billing",
  account_security: "Account security",
  mobile_apps: "Mobile apps",
  other: "Other",
  physical_visit: "In-person visit",
  telephone: "Telephone call",
  email: "Email",
  whatsapp: "WhatsApp",
  fockis_message: "Fockis message",
  online_consultation: "Online consultation",
  referral: "Customer referral",
  admin_registration: "Administrative registration",
  once: "Happened once",
  occasionally: "Occasionally",
  frequently: "Frequently",
  every_time: "Every time",
  unknown: "Unknown",
  desktop: "Desktop",
  laptop: "Laptop",
  smartphone: "Smartphone",
  tablet: "Tablet",
  smart_tv: "Smart TV",
  none: "No impact",
  low: "Low",
  moderate: "Moderate",
  high: "High",
  critical: "Critical",
  personal: "Personal Fockis account",
  business: "Business",
  church: "Church",
  organization: "Organization",
  school: "School",
  seller: "Seller account",
  employer: "Employer account",
  creator: "Creator account",
  public_page: "Public page",
  platform: "Entire Fockis platform",
  customer_services: "Customer Services",
  technical_support: "Technical Support",
  website_services: "Website Services",
  design_branding: "Design & Branding",
  marketing: "Digital Marketing",
  academy_education: "Academy & Education",
  view_only: "View Only",
  inspect_repair: "Inspect and Repair",
  module_admin: "Authorized Module Administration",
  view_page: "View affected page",
  inspect_configuration: "Inspect relevant configuration",
  inspect_error_logs: "Inspect relevant error logs",
  inspect_records: "Inspect authorized database records",
  repair_configuration: "Repair affected configuration",
  test_functionality: "Test affected functionality",
  upload_files: "Upload replacement files",
  submit_report: "Submit resolution report",
};
const label = (k: string) => LABELS[k] ?? k;

/** Masks an email for screens and lists that don't need the full address. */
const maskEmail = (e: unknown) => {
  const s = String(e ?? "");
  const [u, d] = s.split("@");
  return d ? `${u.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}` : "";
};

export interface ReqInfo {
  /** The request carried a valid X-Fockis-Reauth token (password + two-factor code). */
  reauthenticated: boolean;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class SsDeskService {
  constructor(
    private readonly s: SsStore,
    private readonly cases: SsCasesService,
    @Optional() private readonly accounts?: AccountSecurityService,
    @Optional() private readonly securityEvents?: SecurityEventsService,
  ) {}

  /** True when the request carries a valid reauthentication token for this user. */
  reauthenticated(req: any, userId: string): boolean {
    return Boolean(this.accounts?.isReauthenticated(req, userId));
  }

  private need(actor: Actor, ...anyOf: string[]) {
    if (!anyOf.some((p) => hasPermission(actor, p))) throw new ForbiddenException("You do not have permission for this action.");
    const id = actorId(actor);
    if (!id || !Types.ObjectId.isValid(id)) throw new ForbiddenException("Sign in again.");
    return id;
  }
  private createPerm(kind: string) {
    if (kind === "service_request") return SS.CREATE_REQUEST;
    if (kind === "ticket") return SS.CREATE_TICKET;
    throw new BadRequestException("Unknown form.");
  }
  private async name(id: string) {
    return (await this.s.names([id])).get(id) ?? "Fockis team";
  }
  private async must(id: string): Promise<Lean> {
    const c = (await this.s.cases.findById(oid(id)).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Request not found.");
    return c;
  }

  /* ============================================================ options */

  /** Everything the two forms need, from the database and the platform lists. */
  async options(actor: Actor) {
    const me = this.need(actor, SS.CREATE_REQUEST, SS.CREATE_TICKET);
    const services = (await this.s.services.find({ status: "published" }).sort({ order: 1 }).select("name slug icon available").lean().exec()) as Lean[];
    const list = (keys: readonly string[]) => keys.map((id) => ({ id, label: label(id) }));
    return {
      me: { id: me, name: await this.name(me), superAdmin: isSuperAdmin(actor) },
      can: {
        createRequest: hasPermission(actor, SS.CREATE_REQUEST),
        createTicket: hasPermission(actor, SS.CREATE_TICKET),
        customers: hasPermission(actor, SS.CUSTOMERS),
        searchAccounts: hasPermission(actor, SS.ACCOUNTS_SEARCH),
        assign: hasPermission(actor, SS.ASSIGN),
        notes: hasPermission(actor, SS.NOTES),
        grantAccess: hasPermission(actor, SS.ACCESS_GRANT),
      },
      services: services.map((x) => ({ id: String(x._id), name: x.name, slug: x.slug, icon: x.icon, available: x.available !== false })),
      staff: await this.workload(),
      departments: list(DEPARTMENTS),
      categories: list(ADMIN_TICKET_CATEGORIES),
      modules: list(TICKET_PLATFORMS),
      sources: list(ADMIN_SOURCES),
      priorities: list(PRIORITIES),
      frequencies: list(FREQUENCIES),
      devices: list(DEVICES),
      impacts: list(IMPACTS),
      currencies: CURRENCIES.map((id) => ({ id, label: id })),
      accountTypes: list(ACCOUNT_TYPES),
      customerTypes: list(CUSTOMER_TYPES),
      languages: LANGUAGES.map((id) => ({ id, label: { en: "English", fr: "Français", ht: "Kreyòl", es: "Español" }[id] })),
      contactMethods: CONTACT_METHODS.map((id) => ({ id, label: { email: "Email", phone: "Telephone", whatsapp: "WhatsApp", any: "Any" }[id] })),
      assignModes: ASSIGN_MODES,
      access: { modes: list(ACCESS_MODES), permissions: list(ACCESS_PERMISSIONS), viewOnly: [...VIEW_ONLY_PERMISSIONS], durations: ACCESS_DURATIONS, approvalMinutes: ACCESS_APPROVAL_MINUTES, maxMinutes: ACCESS_MAX_MINUTES },
    };
  }

  /** Support team with real availability (online flag) and open workload. */
  async workload() {
    const ids = await this.s.staffWith(SS.VIEW);
    const User = this.s.model("User");
    if (!User || !ids.length) return [];
    const users = (await User.find({ _id: { $in: ids.map((x) => new Types.ObjectId(x)) } }).select("firstName lastName username online lastSeen lastActiveAt profilePicture role isSuperAdmin").lean().exec()) as Lean[];
    const counts = (await this.s.cases
      .aggregate([{ $match: { assignedTo: { $in: ids.map((x) => new Types.ObjectId(x)) }, status: { $nin: [...FINAL_STATUSES, "draft"] } } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }])
      .exec()) as Lean[];
    const by = new Map(counts.map((r) => [String(r._id), Number(r.n)]));
    return users
      .map((u) => ({
        id: String(u._id),
        name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.username || "Staff",
        photo: u.profilePicture || null,
        online: u.online === true,
        lastSeen: u.lastSeen ?? u.lastActiveAt ?? null,
        superAdmin: u.isSuperAdmin === true || u.role === "super_admin",
        active: by.get(String(u._id)) ?? 0,
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.active - b.active || a.name.localeCompare(b.name));
  }

  /* =================================================== customer & accounts */

  /** Customer records: name, email, phone, Fockis ID of a linked account, record id, business / organization. */
  async searchCustomers(actor: Actor, q: unknown) {
    this.need(actor, SS.CUSTOMERS, SS.VIEW);
    const term = str(q, 80);
    if (term.length < 2) return { items: [] };
    const re = new RegExp(rx(term), "i");
    const or: Lean[] = [{ "contact.firstName": re }, { "contact.lastName": re }, { "contact.email": re }, { "contact.phone": re }, { "contact.whatsapp": re }, { "entity.name": re }];
    if (oid(term)) or.push({ _id: oid(term) }, { linkedUserId: oid(term) });
    const User = this.s.model("User");
    if (User) {
      const u = (await User.find({ fockisId: term }).select("_id").limit(3).lean().exec()) as Lean[];
      if (u.length) or.push({ linkedUserId: { $in: u.map((x) => x._id) } });
    }
    const rows = (await this.s.customers.find({ mergedInto: null, $or: or }).sort({ updatedAt: -1 }).limit(15).lean().exec()) as Lean[];
    return {
      items: rows.map((r) => ({
        id: String(r._id),
        reference: `CR-${String(r._id).slice(-6).toUpperCase()}`,
        name: fullName(r.contact) || r.entity?.name || "Customer",
        email: r.contact?.email ?? "",
        phone: r.contact?.phone ?? "",
        organization: r.entity?.name ?? "",
        customerType: r.entity?.customerType ?? "",
        linkedUserId: r.linkedUserId ? String(r.linkedUserId) : null,
        contact: r.contact,
        entity: r.entity,
      })),
    };
  }

  /**
   * Authorized account search. Returns the minimum needed to identify the
   * account (no private data); selecting one grants nothing.
   */
  async searchAccounts(actor: Actor, q: unknown, type: unknown) {
    const me = this.need(actor, SS.ACCOUNTS_SEARCH);
    let term = str(q, 120);
    if (term.length < 2) return { items: [] };
    const out: Lean[] = [];
    // A pasted page address: /organizations/<id>, /businesses/<id>, /u/<username>, /profile/<id>…
    let urlId: Types.ObjectId | null = null;
    let urlUser = "";
    if (/^(https?:\/\/|\/)/i.test(term)) {
      try {
        const path = new URL(term, "https://fockis.invalid").pathname;
        const id = path.match(/[a-f0-9]{24}/i)?.[0];
        if (id) urlId = oid(id);
        const u = path.match(/^\/(?:u|@|profile)\/?@?([A-Za-z0-9._-]{2,40})\/?$/);
        if (u && !oid(u[1])) urlUser = u[1];
      } catch {
        /* not an address */
      }
      if (!urlId && !urlUser) term = term.replace(/^https?:\/\/[^/]+/i, "");
    }
    const id = urlId ?? oid(term);
    const re = new RegExp(rx(term.replace(/^@/, "")), "i");
    const want = String(type ?? "");
    const userTypes = new Set(["", "personal", "seller", "employer", "creator", "other"]);
    const User = this.s.model("User");
    if (User && userTypes.has(want)) {
      const or: Lean[] = id ? [{ _id: id }] : urlUser ? [{ username: urlUser }] : [{ username: re }, { email: re }, { fockisId: term }, { firstName: re }, { lastName: re }];
      if (!id && !urlUser && term.includes(" ")) {
        const [a, ...b] = term.split(/\s+/);
        or.push({ firstName: new RegExp(`^${rx(a)}`, "i"), lastName: new RegExp(`^${rx(b.join(" "))}`, "i") });
      }
      const rows = (await User.find({ $or: or }).select("firstName lastName username email fockisId profilePicture isActive lockedUntil accountType sellerApproved storeName").limit(10).lean().exec()) as Lean[];
      out.push(
        ...rows.map((u) => ({
          refType: "user",
          id: String(u._id),
          type: u.storeName || u.sellerApproved ? "seller" : u.accountType === "business" ? "business" : "personal",
          name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.username,
          photo: u.profilePicture || null,
          status: u.isActive === false ? "deactivated" : u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() ? "locked" : "active",
          ref: u.fockisId ? `Fockis ID ${u.fockisId}` : `@${u.username ?? String(u._id).slice(-6)}`,
          email: maskEmail(u.email),
          // Contact details for pre-filling the customer section (the searcher holds the account-search permission).
          contact: { firstName: u.firstName ?? "", lastName: u.lastName ?? "", email: u.email ?? "" },
        })),
      );
    }
    const Org = this.s.model("Organization");
    if (Org && ["", "organization", "church", "school", "academy", "public_page", "other"].includes(want)) {
      const rows = (await Org.find(id ? { _id: id } : { name: re }).select("name organizationType logoUrl status").limit(10).lean().exec()) as Lean[];
      out.push(...rows.map((o) => ({ refType: "organization", id: String(o._id), type: ["church", "school", "academy"].includes(o.organizationType) ? o.organizationType : "organization", name: o.name, photo: o.logoUrl || null, status: o.status ?? "active", ref: `ORG-${String(o._id).slice(-6).toUpperCase()}`, contact: null })));
    }
    const Biz = this.s.model("Business");
    if (Biz && ["", "business", "public_page", "other"].includes(want)) {
      const rows = (await Biz.find(id ? { _id: id } : { name: re }).select("name logo status").limit(10).lean().exec()) as Lean[];
      out.push(...rows.map((b) => ({ refType: "business", id: String(b._id), type: "business", name: b.name, photo: typeof b.logo === "string" ? b.logo : null, status: b.status ?? "active", ref: `BIZ-${String(b._id).slice(-6).toUpperCase()}`, contact: null })));
    }
    await this.audit(me, "account_search", null, `${out.length} result(s)`);
    return { items: out.slice(0, 20) };
  }

  /** Validates a selected account / entity and returns what is stored on the case. */
  private async resolveAccount(b: Lean): Promise<Lean | null> {
    const refType = pick(b?.refType, ["", "user", "organization", "business"] as const, "");
    const refId = oid(b?.refId);
    if (!refType || !refId) return null;
    const model = this.s.model(refType === "user" ? "User" : refType === "organization" ? "Organization" : "Business");
    const row = model ? ((await model.findById(refId).select(refType === "user" ? "firstName lastName username fockisId" : "name").lean().exec()) as Lean | null) : null;
    if (!row) throw new BadRequestException("The selected account was not found.");
    return {
      refType,
      refId,
      name: refType === "user" ? `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim() || row.username : row.name,
      ref: refType === "user" ? (row.fockisId ? `Fockis ID ${row.fockisId}` : `@${row.username ?? ""}`) : `${refType === "organization" ? "ORG" : "BIZ"}-${String(refId).slice(-6).toUpperCase()}`,
    };
  }

  /**
   * Account summary for "Inspect Affected Account": identification and
   * status only. Needs the inspect permission or an active grant for this
   * ticket that includes viewing. Every look is recorded.
   */
  async accountSummary(actor: Actor, caseId: string, req: ReqInfo) {
    const me = actorId(actor);
    const c = await this.must(caseId);
    const a = c.affectedAccount;
    if (!a?.refId) throw new NotFoundException("No account is linked to this request.");
    const grant = hasPermission(actor, SS.ACCOUNT_INSPECT) ? null : await this.activeGrant(me, c._id, "view_page");
    if (!hasPermission(actor, SS.ACCOUNT_INSPECT) && !grant) throw new ForbiddenException("You need the inspect permission or an active access grant for this ticket.");
    const model = this.s.model(a.refType === "user" ? "User" : a.refType === "organization" ? "Organization" : "Business");
    const row = model ? ((await model.findById(a.refId).lean().exec()) as Lean | null) : null;
    if (!row) throw new NotFoundException("The account no longer exists.");
    await this.secEvent("services_support.account_inspected", me, String(a.refId), a.refType, req, { reference: c.reference, via: grant ? "grant" : "permission" });
    if (a.refType === "user") {
      return {
        refType: "user",
        name: `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim() || row.username,
        photo: row.profilePicture || null,
        type: row.accountType ?? "personal",
        status: row.isActive === false ? "deactivated" : row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now() ? "locked" : "active",
        ref: row.fockisId ? `Fockis ID ${row.fockisId}` : `@${row.username}`,
        facts: [
          ["Username", `@${row.username ?? ""}`],
          ["Email", maskEmail(row.email)],
          ["Two-factor sign-in", row.mfaEnabled ? "On" : "Off"],
          ["Email verified", row.emailVerified === false ? "No" : "Yes"],
          ["Account created", row.createdAt ? new Date(row.createdAt).toISOString().slice(0, 10) : ""],
          ["Last sign-in", row.lastLoginAt ? new Date(row.lastLoginAt).toISOString().slice(0, 16).replace("T", " ") : "—"],
          ["Failed sign-ins", String(row.failedLoginAttempts ?? 0)],
          ["Admin role", row.role && row.role !== "user" ? row.role : "—"],
        ],
        module: c.ticket?.module ? label(c.ticket.module) : "",
        resource: c.affectedAccount?.resource || c.ticket?.affectedPage || "",
      };
    }
    return {
      refType: a.refType,
      name: row.name,
      photo: row.logoUrl || (typeof row.logo === "string" ? row.logo : null),
      type: row.organizationType ?? a.refType,
      status: row.status ?? "active",
      ref: a.ref,
      facts: [
        ["Type", row.organizationType ?? a.refType],
        ["Status", row.status ?? "active"],
        ["Created", row.createdAt ? new Date(row.createdAt).toISOString().slice(0, 10) : ""],
        ["Public page", a.refType === "organization" ? `/organizations/${String(row._id)}` : `/businesses/${String(row._id)}`],
      ],
      module: c.ticket?.module ? label(c.ticket.module) : "",
      resource: c.affectedAccount?.resource || c.ticket?.affectedPage || "",
    };
  }

  /* ======================================================= form → record */

  /** The administrative fields of both forms (validated). */
  private async adminFields(kind: DeskKind, b: Lean, me: string, final: boolean): Promise<Lean> {
    const out: Lean = {};
    out.priority = pick(b?.priority, PRIORITIES, "normal");
    out.currency = pick(b?.currency, CURRENCIES, "USD");
    out.draftStep = Math.max(1, Math.min(4, Number(b?.draftStep) || 1));
    // Customer
    const customerId = oid(b?.customerId);
    if (customerId && !(await this.s.customers.exists({ _id: customerId, mergedInto: null }))) throw new BadRequestException("That customer record was not found.");
    out.customerId = customerId;
    const requester = oid(b?.requesterUserId);
    if (requester && !(await this.s.userBrief(requester))) throw new BadRequestException("That Fockis account was not found.");
    out.requesterUserId = requester;
    // Assignment
    const mode = pick(b?.assignMode, ASSIGN_MODES, "unassigned");
    out.assignMode = mode;
    out.department = mode === "department" ? pick(b?.department, DEPARTMENTS, "customer_services") : str(b?.department, 40) && (DEPARTMENTS as readonly string[]).includes(b.department) ? b.department : "";
    out.specialistRequested = mode === "specialist" || bool(b?.specialistRequested);
    let assignee: Types.ObjectId | null = null;
    if (mode === "me") assignee = new Types.ObjectId(me);
    if (mode === "staff" || (mode === "specialist" && b?.assignedTo)) assignee = oid(b?.assignedTo);
    if ((mode === "staff" && !assignee) || (assignee && String(assignee) !== me && !(await this.s.staffWith(SS.VIEW)).includes(String(assignee)))) throw new BadRequestException("Choose a member of the support team.");
    out.assignedTo = assignee;
    out.assignedAt = assignee && final ? new Date() : null;
    // Follow-up
    const day = ymd(b?.followUpDate);
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b?.followUpTime ?? "")) ? String(b.followUpTime) : "09:00";
    const tz = str(b?.followUpTimeZone, 60);
    out.followUpAt = day ? zoned(day, time, tz) : null;
    const responsible = oid(b?.followUpResponsibleId);
    if (responsible && String(responsible) !== me && !(await this.s.staffWith(SS.VIEW)).includes(String(responsible))) throw new BadRequestException("Choose a member of the support team for the follow-up.");
    out.followUp = { timeZone: tz, method: pick(b?.followUpMethod, CONTACT_METHODS, "email"), responsibleId: responsible, reminder: bool(b?.followUpReminder, true), consultationRequired: bool(b?.consultationRequired) };
    // Notification choices
    const n = b?.notify ?? {};
    out.notify = { email: bool(n.email, true), inApp: bool(n.inApp, true), assignee: bool(n.assignee, true), team: bool(n.team, true), superAdmin: bool(n.superAdmin), display: bool(n.display, true) };
    out.source = pick(b?.source, ADMIN_SOURCES, "admin_registration");
    if (kind === "service_request") {
      out.customService = str(b?.customService, 500);
      const d = b?.details ?? {};
      out.details = {
        features: str(d.features, 3000),
        design: str(d.design, 2000),
        colors: str(d.colors, 200),
        existingWebsite: str(d.existingWebsite, 300),
        existingPage: str(d.existingPage, 300),
        instructions: str(d.instructions, 3000),
        deliveryDate: ymd(d.deliveryDate),
      };
    } else {
      out.internal = bool(b?.internal);
      const t = b?.technical ?? {};
      out.technical = { observations: redactSecrets(str(t.observations, 4000)), troubleshooting: redactSecrets(str(t.troubleshooting, 4000)), investigation: redactSecrets(str(t.investigation, 4000)) };
      const acc = await this.resolveAccount(b?.affected ?? {});
      out.affectedAccount = { type: pick(b?.accountType, ACCOUNT_TYPES, out.internal ? "platform" : "other"), refType: acc?.refType ?? "", refId: acc?.refId ?? null, name: acc?.name ?? "", ref: acc?.ref ?? "", resource: str(b?.affectedResource, 300) };
      // Organizations / businesses are kept as "affected entity" for reference only.
      if (acc && acc.refType !== "user") Object.assign(out, { affectedEntityType: acc.refType, affectedEntityId: acc.refId });
      if (acc?.refType === "user" && !out.requesterUserId && !out.internal) out.requesterUserId = acc.refId;
    }
    return out;
  }

  /** Ticket fields the base validator does not know (sanitized). */
  private ticketExtra(b: Lean): Lean {
    return {
      "ticket.module": pick(b?.module, TICKET_PLATFORMS, "other"),
      "ticket.affectedPage": str(b?.affectedPage, 200),
      "ticket.frequency": pick(b?.frequency, FREQUENCIES, "unknown"),
      "ticket.device": pick(b?.device, DEVICES, "other"),
      "ticket.os": str(b?.os, 80),
      "ticket.browser": str(b?.browser, 120),
      "ticket.appVersion": str(b?.appVersion, 40),
      "ticket.impact": pick(b?.impact, IMPACTS, "none"),
    };
  }

  /** A ticket about a selected account (or an internal one) may have no separate contact person. */
  private flags(kind: DeskKind, b: Lean) {
    return { internal: kind === "ticket" && bool(b?.internal), contactOptional: kind === "ticket" && Boolean(oid(b?.affected?.refId)) };
  }

  /** Base fields go through the same validator as every other form. */
  private async base(kind: DeskKind, b: Lean, me: string, draft: boolean) {
    const input: Lean = {
      ...b,
      ...this.flags(kind, b),
      status: draft ? "draft" : "submitted",
      consent: bool(b?.consent),
      expectedDate: b?.expectedDate,
      // A ticket's text is cleaned of secrets before it is stored.
      ...(kind === "ticket"
        ? {
            category: b?.category,
            description: redactSecrets(str(b?.description, 5000)),
            steps: redactSecrets(str(b?.steps, 3000)),
            expected: redactSecrets(str(b?.expected, 2000)),
            actual: redactSecrets(str(b?.actual, 2000)),
            errorMessage: redactSecrets(str(b?.errorMessage, 2000)),
            pageUrl: sanitizeUrl(b?.pageUrl),
            urgency: b?.priority,
          }
        : {}),
    };
    if (kind === "service_request" && !draft) {
      // "Other Services" alone needs its description; the title defaults to the services.
      const svc = (await this.s.services.find({ _id: { $in: (Array.isArray(b?.serviceIds) ? b.serviceIds : []).map(oid).filter(Boolean) } }).select("slug").lean().exec()) as Lean[];
      if (!svc.length) throw new BadRequestException("Choose at least one service.");
      if (svc.some((x) => x.slug === "other-services" || x.slug === "other") && str(b?.customService, 500).length < 5) throw new BadRequestException("Describe the custom service.");
    }
    return this.cases.build(kind, input, { userId: me, staff: true });
  }

  /* ================================================================ drafts */

  /** Saves (creates or updates) the administrator's draft. Drafts notify nobody and never escalate. */
  async saveDraft(actor: Actor, kind: string, id: string | null, b: Lean, files: UploadedSupportFile[]) {
    const me = this.need(actor, this.createPerm(kind));
    const k = kind as DeskKind;
    const doc = await this.base(k, b, me, true);
    const extra = await this.adminFields(k, b, me, false);
    const set: Lean = { ...doc, ...extra, ...(k === "ticket" ? this.ticketExtra(b) : {}), lastActivityAt: new Date() };
    delete set.kind;
    const draftNote = str(b?.privateNote, 3000);
    set.notes = draftNote ? [{ authorId: new Types.ObjectId(me), authorName: await this.name(me), body: k === "ticket" ? redactSecrets(draftNote) : draftNote, createdAt: new Date() }] : [];
    if (k === "ticket") {
      // build() sets the whole ticket sub-document; merge the extra fields into it.
      set.ticket = { ...doc.ticket, ...Object.fromEntries(Object.entries(this.ticketExtra(b)).map(([key, v]) => [key.replace("ticket.", ""), v])) };
      for (const key of Object.keys(set)) if (key.startsWith("ticket.")) delete set[key];
    }
    if (id) {
      const d = await this.ownDraft(actor, me, id, k);
      const list = await this.cases.upload(String(d._id), files.slice(0, 8), "staff", !bool(b?.filesPrivate));
      const keep = Array.isArray(b?.keepFiles) ? new Set(b.keepFiles.map(String)) : null;
      const removed = keep ? (d.attachments ?? []).filter((a: Lean) => !keep.has(a.key)) : [];
      const attachments = [...(d.attachments ?? []).filter((a: Lean) => !keep || keep.has(a.key)), ...list];
      const r = await this.s.cases.updateOne({ _id: d._id, status: "draft" }, { $set: { ...set, status: "draft", attachments } }).exec();
      if (!r.modifiedCount) throw new ConflictException("This draft was already submitted.");
      await this.cases.removeStored(removed);
      return this.draftOut(await this.must(String(d._id)));
    }
    const { c } = await this.cases.create(k, { ...b, ...this.flags(k, b), ...doc, consent: bool(b?.consent), status: "draft", serviceIds: (doc.serviceIds ?? []).map(String), subject: doc.title }, { userId: me, staff: true }, files.slice(0, 8), { ...set, dedupeKey: null, submittedAt: null });
    if (bool(b?.filesPrivate)) await this.s.cases.updateOne({ _id: c._id }, { $set: { "attachments.$[].visibleToCustomer": false } }).exec();
    await this.audit(me, "draft_create", c, kind);
    return this.draftOut(await this.must(String(c._id)));
  }

  private async ownDraft(actor: Actor, me: string, id: string, kind?: DeskKind) {
    const d = await this.must(id);
    if (d.status !== "draft") throw new ConflictException("This request was already submitted.");
    if (kind && d.kind !== kind) throw new BadRequestException("This draft belongs to the other form.");
    if (String(d.submittedById ?? "") !== me && !hasPermission(actor, SS.MANAGE)) throw new ForbiddenException("This draft belongs to another administrator.");
    return d;
  }

  /** Everything the form needs to resume the draft exactly where it was left. */
  private async draftOut(d: Lean) {
    const customer = d.customerId ? ((await this.s.customers.findById(d.customerId).select("contact entity").lean().exec()) as Lean | null) : null;
    return {
      id: String(d._id),
      kind: d.kind,
      reference: d.reference,
      status: d.status,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      draftStep: d.draftStep ?? 1,
      data: {
        serviceIds: (d.serviceIds ?? []).map(String),
        customService: d.customService ?? "",
        title: d.title,
        description: d.description,
        objectives: d.objectives,
        requirements: d.requirements,
        expectedDate: d.expectedDate,
        budget: d.budget,
        currency: d.currency ?? "USD",
        priority: d.priority,
        source: d.source,
        details: d.details ?? {},
        contact: d.contact,
        entity: d.entity,
        consent: Boolean(d.consent?.contact),
        customerId: d.customerId ? String(d.customerId) : null,
        customerName: customer ? fullName(customer.contact) || customer.entity?.name || "" : "",
        requesterUserId: d.requesterUserId ? String(d.requesterUserId) : null,
        assignMode: d.assignMode ?? "unassigned",
        assignedTo: d.assignedTo ? String(d.assignedTo) : null,
        department: d.department ?? "",
        specialistRequested: Boolean(d.specialistRequested),
        followUpAt: d.followUpAt,
        followUp: { ...(d.followUp ?? {}), responsibleId: d.followUp?.responsibleId ? String(d.followUp.responsibleId) : null },
        notify: d.notify ?? {},
        ticket: d.ticket ?? {},
        internal: Boolean(d.internal),
        technical: d.technical ?? {},
        affectedAccount: d.affectedAccount?.refId ? { ...d.affectedAccount, refId: String(d.affectedAccount.refId) } : d.affectedAccount ?? {},
        privateNote: (d.notes ?? [])[0]?.body ?? "",
      },
      files: (d.attachments ?? []).map((a: Lean) => ({ key: a.key, name: a.name, mimeType: a.mimeType, size: a.size, visibleToCustomer: a.visibleToCustomer !== false })),
    };
  }

  async getDraft(actor: Actor, id: string) {
    const me = this.need(actor, SS.CREATE_REQUEST, SS.CREATE_TICKET);
    return this.draftOut(await this.ownDraft(actor, me, id));
  }

  async drafts(actor: Actor, q: Lean) {
    const me = this.need(actor, SS.CREATE_REQUEST, SS.CREATE_TICKET);
    const all = q?.all === "1" && hasPermission(actor, SS.MANAGE);
    const rows = (await this.s.cases
      .find({ status: "draft", ...(all ? {} : { submittedById: new Types.ObjectId(me) }), ...(["service_request", "ticket"].includes(q?.kind) ? { kind: q.kind } : {}) })
      .sort({ updatedAt: -1 })
      .limit(100)
      .select("reference kind title contact entity serviceNames createdAt updatedAt submittedById draftStep")
      .lean()
      .exec()) as Lean[];
    const names = await this.s.names(rows.map((r) => r.submittedById));
    return {
      items: rows.map((r) => ({
        id: String(r._id),
        reference: r.reference,
        kind: r.kind,
        title: r.title || (r.serviceNames ?? []).join(", ") || "(untitled)",
        customer: fullName(r.contact) || r.entity?.name || "",
        step: r.draftStep ?? 1,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        by: names.get(String(r.submittedById)) ?? "",
        mine: String(r.submittedById ?? "") === me,
      })),
    };
  }

  /** Deletes the administrator's own draft (and its files). Submitted requests can never be deleted here. */
  async deleteDraft(actor: Actor, id: string) {
    const me = this.need(actor, SS.CREATE_REQUEST, SS.CREATE_TICKET);
    const d = await this.must(id);
    if (d.status !== "draft") throw new ConflictException("Submitted requests cannot be deleted.");
    if (String(d.submittedById ?? "") !== me) throw new ForbiddenException("You can only delete your own drafts.");
    const r = await this.s.cases.deleteOne({ _id: d._id, status: "draft" }).exec();
    if (!r.deletedCount) throw new ConflictException("This draft was already submitted.");
    await this.cases.removeStored(d.attachments ?? []);
    await this.audit(me, "draft_delete", d, d.kind);
    return { deleted: true };
  }

  /* ============================================================ submission */

  /**
   * Final submission. The same `submissionKey` always returns the same
   * request (double clicks, retries, two tabs): one record, one email,
   * one set of alerts.
   */
  async submit(actor: Actor, kind: string, b: Lean, files: UploadedSupportFile[]) {
    const me = this.need(actor, this.createPerm(kind));
    const k = kind as DeskKind;
    const key = String(b?.submissionKey ?? "");
    if (!KEY.test(key)) throw new BadRequestException("Reload the form and submit again.");
    const dedupeKey = `admin:${key}`;
    const existing = (await this.s.cases.findOne({ dedupeKey }).lean().exec()) as Lean | null;
    if (existing) return this.result(existing, true);
    const doc = await this.base(k, b, me, false);
    const extra = await this.adminFields(k, b, me, true);
    if (k === "ticket") {
      doc.ticket = { ...doc.ticket, ...Object.fromEntries(Object.entries(this.ticketExtra(b)).map(([x, v]) => [x.replace("ticket.", ""), v])) };
      if (!extra.internal && !extra.affectedAccount?.refId && !doc.contact.email && !doc.contact.phone && !extra.customerId) throw new BadRequestException("Identify the affected account or the customer, or mark the ticket as an internal platform problem.");
    }
    if (bool(b?.registerCustomer) && !extra.customerId) extra.customerId = await this.registerCustomer(actor, me, doc, b);
    const now = new Date();
    const status = INITIAL_STATUS[k];
    const myName = await this.name(me);
    const history: Lean[] = [{ from: "", to: status, byId: new Types.ObjectId(me), byName: myName, publicNote: "", privateReason: "", at: now }];
    if (extra.assignedTo) history.push({ from: status, to: "assigned", byId: new Types.ObjectId(me), byName: myName, publicNote: "", privateReason: "", at: now });
    const note = str(b?.privateNote, 3000);
    const notes = note ? [{ authorId: new Types.ObjectId(me), authorName: myName, body: k === "ticket" ? redactSecrets(note) : note, createdAt: now }] : [];
    const finalStatus = extra.assignedTo ? "assigned" : status;
    let c: Lean;
    const draftId = oid(b?.draftId);
    if (draftId) {
      const d = await this.ownDraft(actor, me, String(draftId), k);
      const list = await this.cases.upload(String(d._id), files.slice(0, 8), "staff", !bool(b?.filesPrivate));
      const keep = Array.isArray(b?.keepFiles) ? new Set(b.keepFiles.map(String)) : null;
      const attachments = [...(d.attachments ?? []).filter((a: Lean) => !keep || keep.has(a.key)), ...list];
      const set: Lean = { ...doc, ...extra, status: finalStatus, attachments, history, notes, submittedById: new Types.ObjectId(me), submittedAt: now, lastActivityAt: now, dedupeKey, staffUnread: true, ack: { at: null, byId: null, byName: "" }, escalation: { level: 0, lastAt: null, overdue: false } };
      delete set.kind;
      try {
        const r = await this.s.cases.updateOne({ _id: d._id, status: "draft" }, { $set: set }).exec();
        if (!r.modifiedCount) throw new ConflictException("This draft was already submitted.");
      } catch (e: any) {
        if (e?.code === 11000) return this.result((await this.s.cases.findOne({ dedupeKey }).lean().exec()) as Lean, true);
        throw e;
      }
      await this.cases.removeStored((d.attachments ?? []).filter((a: Lean) => keep && !keep.has(a.key)));
      c = await this.must(String(d._id));
    } else {
      const made = await this.cases.create(k, { ...b, ...this.flags(k, b), ...doc, consent: bool(b?.consent), serviceIds: (doc.serviceIds ?? []).map(String), subject: doc.title, status: "submitted" }, { userId: me, staff: true }, files.slice(0, 8), {
        ...extra,
        ...(k === "ticket" ? { ticket: doc.ticket } : {}),
        status: finalStatus,
        history,
        notes,
        dedupeKey,
        submittedAt: now,
        staffUnread: true,
        __skipAnnounce: true,
      });
      if (made.duplicate) return this.result(made.c, true);
      c = made.c;
      if (bool(b?.filesPrivate)) await this.s.cases.updateOne({ _id: c._id }, { $set: { "attachments.$[].visibleToCustomer": false } }).exec();
    }
    if (c.customerId) await this.s.customers.updateOne({ _id: c.customerId }, { $addToSet: { serviceIds: { $each: c.serviceIds ?? [] } } }).exec();
    const delivery = await this.afterSubmit(c, me);
    await this.audit(me, "submit", c, `${kind} via ${c.source}`);
    return this.result(c, false, delivery);
  }

  /** Customer information collected for future work. Never an account, a page or an entity. */
  private async registerCustomer(actor: Actor, me: string, doc: Lean, b: Lean): Promise<Types.ObjectId | null> {
    if (!hasPermission(actor, SS.CUSTOMERS)) throw new ForbiddenException("Registering customers needs the customer permission.");
    if (!fullName(doc.contact) && !doc.entity?.name) return null;
    const _id = new Types.ObjectId();
    const consent = bool(b?.consent);
    await this.s.customers.create({
      _id,
      contact: doc.contact,
      entity: doc.entity,
      source: pick(b?.source, ADMIN_SOURCES, "admin_registration"),
      consent: { contact: consent, at: consent ? new Date() : null },
      linkedUserId: oid(b?.requesterUserId),
      serviceIds: doc.serviceIds ?? [],
      needs: str(b?.description, 5000),
      createdBy: new Types.ObjectId(me),
    });
    await this.audit(me, "customer_create", null, "registered from a new request");
    return _id;
  }

  /** Customer email, in-app notification, representative, team, Super Admins, live queue. */
  private async afterSubmit(c: Lean, me: string) {
    const n = c.notify ?? {};
    let email: Lean | null = null;
    if (!c.internal && n.email && c.contact?.email && c.consent?.contact) email = await this.s.sendConfirmation(c);
    if (!c.internal && n.inApp && c.requesterUserId) {
      await this.s.notify([c.requesterUserId], {
        title: c.kind === "ticket" ? "Support ticket registered" : "Service request received",
        message: `The Fockis team registered ${c.reference} for you.`,
        link: `/support/my-requests/${String(c._id)}`,
        entityId: String(c._id),
      });
    }
    if (n.assignee && c.assignedTo && String(c.assignedTo) !== me) await this.s.notify([c.assignedTo], { title: `Assigned to you: ${c.reference}`, message: safeSubject(c.title), link: `/admin/services-support/cases/${String(c._id)}`, entityId: String(c._id) });
    const urgent = c.priority === "urgent" || (c.kind === "ticket" && SECURITY_CATEGORIES.has(c.ticket?.category));
    const what = c.kind === "ticket" ? "support ticket" : "service request";
    if (n.team) await this.s.alertTeam(c, { title: `${urgent ? "Urgent " : "New "}${what} ${c.reference}`, message: safeSubject(c.title), priority: urgent ? "critical" : c.priority === "high" ? "high" : "medium", type: `services_support.new_${c.kind}` });
    if (n.superAdmin || c.assignMode === "super_admin") await this.s.alertTeam(c, { title: `Super Admin attention: ${c.reference}`, message: safeSubject(c.title), priority: "high", users: await this.s.superAdmins() });
    if (c.specialistRequested) await this.s.alertTeam(c, { title: `Specialist assistance requested: ${c.reference}`, message: safeSubject(c.title), priority: "high", perms: [SS.ASSIGN], group: `fockis_service_case:${String(c._id)}:specialist` });
    await this.s.broadcast("new");
    return email ? { status: email.status, error: email.lastError || "" } : { status: c.internal ? "not_applicable" : !c.contact?.email ? "no_email" : !c.consent?.contact ? "no_consent" : !n.email ? "not_requested" : "not_sent", error: "" };
  }

  private async result(c: Lean, duplicate: boolean, delivery?: Lean) {
    return { id: String(c._id), reference: c.reference, status: c.status, duplicate, email: delivery ?? null };
  }

  /** The confirmation page (refresh-safe). */
  async confirmation(actor: Actor, id: string) {
    this.need(actor, SS.VIEW, SS.CREATE_REQUEST, SS.CREATE_TICKET);
    const c = await this.must(id);
    if (c.status === "draft") throw new BadRequestException("This request is still a draft.");
    const names = await this.s.names([c.assignedTo, c.submittedById]);
    const mail = (await this.s.emails.findOne({ caseId: c._id, template: { $in: ["service_request_received", "ticket_received"] } }).select("status lastError attempts sentAt").lean().exec()) as Lean | null;
    return {
      id: String(c._id),
      reference: c.reference,
      kind: c.kind,
      title: c.title,
      customer: c.internal ? "Internal platform problem" : fullName(c.contact) || c.entity?.name || c.affectedAccount?.name || "—",
      services: c.serviceNames ?? [],
      affectedAccount: c.affectedAccount?.name ? `${c.affectedAccount.name} (${label(c.affectedAccount.type)})` : c.internal ? "Entire Fockis platform" : "",
      hasAccount: Boolean(c.affectedAccount?.refId),
      priority: c.priority,
      status: c.status,
      statusLabel: STATUS_LABEL[c.status] ?? c.status,
      assigned: c.assignedTo ? names.get(String(c.assignedTo)) ?? "" : c.department ? `${label(c.department)} (department)` : "",
      submittedAt: c.submittedAt ?? c.createdAt,
      submittedBy: names.get(String(c.submittedById)) ?? "",
      followUpAt: c.followUpAt,
      acknowledged: c.ack?.at ? { at: c.ack.at, by: c.ack.byName } : null,
      email: mail ? { status: mail.status, error: mail.lastError, attempts: mail.attempts, sentAt: mail.sentAt } : { status: c.internal ? "not_applicable" : !c.contact?.email ? "no_email" : !c.consent?.contact ? "no_consent" : c.notify?.email === false ? "not_requested" : "not_sent" },
    };
  }

  /* ========================================================= collaboration */

  /** Acknowledgment is separate from the status; it stops the escalation reminders. */
  async acknowledge(actor: Actor, id: string) {
    const me = this.need(actor, SS.VIEW);
    const c = await this.must(id);
    if (c.status === "draft") throw new BadRequestException("Drafts are not in the queue.");
    const myName = await this.name(me);
    const r = await this.s.cases.updateOne({ _id: c._id, "ack.at": null }, { $set: { ack: { at: new Date(), byId: new Types.ObjectId(me), byName: myName } } }).exec();
    if (r.modifiedCount) {
      this.s.resolveAlerts(c, me);
      await this.audit(me, "acknowledge", c, "acknowledged");
      await this.s.broadcast("acknowledged");
    }
    const fresh = await this.must(id);
    return { acknowledged: { at: fresh.ack.at, by: fresh.ack.byName }, already: !r.modifiedCount };
  }

  /** Claims an unassigned request. Two people clicking at once: exactly one wins. */
  async claim(actor: Actor, id: string) {
    const me = this.need(actor, SS.VIEW);
    const c = await this.must(id);
    if (c.status === "draft" || FINAL_STATUSES.has(c.status)) throw new BadRequestException("This request cannot be claimed.");
    const myName = await this.name(me);
    const now = new Date();
    const toAssigned = ["new", "open"].includes(c.status);
    const r = await this.s.cases
      .updateOne(
        { _id: c._id, assignedTo: null, status: c.status },
        {
          $set: { assignedTo: new Types.ObjectId(me), assignedAt: now, lastActivityAt: now, assignMode: "me", ...(toAssigned ? { status: "assigned" } : {}), ...(c.ack?.at ? {} : { ack: { at: now, byId: new Types.ObjectId(me), byName: myName } }) },
          ...(toAssigned ? { $push: { history: { from: c.status, to: "assigned", byId: new Types.ObjectId(me), byName: myName, privateReason: "Claimed", at: now } } } : {}),
        },
      )
      .exec();
    if (!r.modifiedCount) {
      const now2 = await this.must(id);
      throw new ConflictException(now2.assignedTo ? `Already claimed by ${(await this.s.names([now2.assignedTo])).get(String(now2.assignedTo)) ?? "another administrator"}.` : "Someone changed this request. Reload and try again.");
    }
    this.s.resolveAlerts(c, me);
    await this.audit(me, "claim", c, "claimed");
    await this.s.broadcast("claimed");
    return { assignedTo: me, assignedName: myName };
  }

  async collaborators(actor: Actor, id: string, b: Lean) {
    const me = this.need(actor, SS.ASSIGN, SS.MANAGE);
    const c = await this.must(id);
    const who = oid(b?.userId);
    if (!who || !(await this.s.staffWith(SS.VIEW)).includes(String(who))) throw new BadRequestException("Choose a member of the support team.");
    if (b?.remove === true) await this.s.cases.updateOne({ _id: c._id }, { $pull: { collaborators: who } }).exec();
    else {
      await this.s.cases.updateOne({ _id: c._id }, { $addToSet: { collaborators: who } }).exec();
      if (String(who) !== me) await this.s.notify([who], { title: `You were added to ${c.reference}`, message: safeSubject(c.title), link: `/admin/services-support/cases/${id}`, entityId: id });
    }
    await this.audit(me, b?.remove ? "collaborator_remove" : "collaborator_add", c, String(who));
    return this.team(id);
  }

  async team(id: string) {
    const c = await this.must(id);
    const ids = [...(c.collaborators ?? []), ...(c.views ?? []).map((v: Lean) => v.byId), c.ack?.byId, c.assignedTo].filter(Boolean);
    const names = await this.s.names(ids);
    return {
      collaborators: (c.collaborators ?? []).map((x: unknown) => ({ id: String(x), name: names.get(String(x)) ?? "Staff" })),
      viewers: [...new Map((c.views ?? []).map((v: Lean) => [String(v.byId), { id: String(v.byId), name: names.get(String(v.byId)) ?? "Staff", at: v.at }])).values()],
      acknowledged: c.ack?.at ? { at: c.ack.at, by: c.ack.byName } : null,
      escalation: c.escalation ?? { level: 0 },
      assignedTo: c.assignedTo ? { id: String(c.assignedTo), name: names.get(String(c.assignedTo)) ?? "" } : null,
      department: c.department ? label(c.department) : "",
      specialistRequested: Boolean(c.specialistRequested),
    };
  }

  /** Records that a team member opened the request (viewing ≠ acknowledging). */
  async viewed(actor: Actor, id: string) {
    const me = actorId(actor);
    if (!Types.ObjectId.isValid(me) || !hasPermission(actor, SS.VIEW)) return;
    const c = (await this.s.cases.findById(oid(id)).select("views").lean().exec()) as Lean | null;
    if (!c) return;
    const last = (c.views ?? []).filter((v: Lean) => String(v.byId) === me).pop();
    if (last && Date.now() - new Date(last.at).getTime() < 10 * 60000) return;
    await this.s.cases.updateOne({ _id: c._id }, { $push: { views: { $each: [{ byId: new Types.ObjectId(me), at: new Date() }], $slice: -100 } } }).exec();
  }

  /** Alerts the team, a person, or asks for assistance. Never sends customer data. */
  async notifyTeam(actor: Actor, id: string, b: Lean) {
    const me = this.need(actor, SS.VIEW);
    const c = await this.must(id);
    if (c.status === "draft") throw new BadRequestException("Submit the draft first.");
    const message = str(b?.message, 300) || safeSubject(c.title);
    const myName = await this.name(me);
    const to = oid(b?.userId);
    if (to) {
      if (!(await this.s.staffWith(SS.VIEW)).includes(String(to))) throw new BadRequestException("Choose a member of the support team.");
      await this.s.notify([to], { title: `${myName}: ${c.reference}`, message, link: `/admin/services-support/cases/${id}`, entityId: id });
    } else {
      const assistance = b?.assistance === true;
      await this.s.alertTeam(c, { title: assistance ? `Assistance requested on ${c.reference}` : `${myName} flagged ${c.reference}`, message, priority: assistance ? "high" : "medium", group: `fockis_service_case:${id}:team:${Date.now()}` });
    }
    await this.audit(me, "notify_team", c, to ? "person" : "team");
    return { sent: true };
  }

  /** Raises the priority / status and tells the Super Admins. */
  async escalate(actor: Actor, id: string, b: Lean) {
    const me = this.need(actor, SS.ESCALATE);
    const c = await this.must(id);
    if (c.status === "draft" || FINAL_STATUSES.has(c.status)) throw new BadRequestException("This request cannot be escalated.");
    const reason = str(b?.reason, 1000);
    if (reason.length < 5) throw new BadRequestException("Say why the request is escalated.");
    const myName = await this.name(me);
    const set: Lean = { priority: c.priority === "low" || c.priority === "normal" ? "high" : c.priority, lastActivityAt: new Date(), "escalation.lastAt": new Date() };
    const push: Lean = {};
    if (c.kind === "ticket" && c.status !== "escalated") {
      set.status = "escalated";
      push.history = { from: c.status, to: "escalated", byId: new Types.ObjectId(me), byName: myName, privateReason: reason, at: new Date() };
    } else push.notes = { authorId: new Types.ObjectId(me), authorName: myName, body: `Escalated: ${reason}`, createdAt: new Date() };
    const r = await this.s.cases.updateOne({ _id: c._id, status: c.status }, { $set: set, $push: push }).exec();
    if (!r.modifiedCount) throw new ConflictException("Someone changed this request. Reload and try again.");
    await this.s.alertTeam(c, { title: `Escalated to Super Admin: ${c.reference}`, message: `${myName}: ${safeSubject(reason, 200)}`, priority: "critical", users: await this.s.superAdmins() });
    await this.audit(me, "escalate", c, reason);
    await this.s.broadcast("escalated");
    return { escalated: true };
  }

  /* ========================================================= live queue */

  /**
   * Safe operational summaries for the shared queue and the operations
   * display: reference, type, sanitized subject, priority, times,
   * acknowledgment and assignment status. No customer, contact, file or
   * access information — ever.
   */
  async live(actor: Actor, q: Lean) {
    this.need(actor, SS.VIEW);
    const display = q?.display === "1";
    const since = new Date(Date.now() - 24 * 3600000);
    const rows = (await this.s.cases
      .find({ submittedAt: { $ne: null }, status: { $nin: ["draft", ...FINAL_STATUSES] }, ...(display ? { "notify.display": { $ne: false } } : {}), $or: [{ "ack.at": null }, { submittedAt: { $gte: since } }] })
      .sort({ submittedAt: -1 })
      .limit(display ? 12 : 30)
      .select("reference kind title priority status submittedAt ack assignedTo escalation department")
      .lean()
      .exec()) as Lean[];
    const names = display ? new Map<string, string>() : await this.s.names(rows.map((r) => r.assignedTo));
    const items = rows.map((r) => ({
      id: String(r._id),
      reference: r.reference,
      kind: r.kind,
      type: r.kind === "ticket" ? "Ticket" : r.kind === "service_request" ? "Service" : r.kind === "consultation" ? "Consultation" : "Contact",
      subject: safeSubject(r.title, display ? 60 : 90),
      priority: r.priority,
      status: r.status,
      statusLabel: STATUS_LABEL[r.status] ?? r.status,
      submittedAt: r.submittedAt,
      acknowledged: Boolean(r.ack?.at),
      assigned: Boolean(r.assignedTo),
      assignedName: display ? undefined : r.assignedTo ? names.get(String(r.assignedTo)) ?? "" : "",
      overdue: Boolean(r.escalation?.overdue),
    }));
    const waiting = await this.s.cases.countDocuments({ submittedAt: { $ne: null }, "ack.at": null, status: { $nin: ["draft", ...FINAL_STATUSES] } });
    return { now: new Date(), items, waiting: Number(waiting), team: display ? undefined : await this.workload() };
  }

  /* ================================================ delegated specialist access */

  private async activeGrant(userId: string, caseId: unknown, perm?: string) {
    const G = this.s.grants;
    if (!G || !Types.ObjectId.isValid(userId)) return null;
    return (await G.findOne({ specialistId: new Types.ObjectId(userId), caseId, status: "active", expiresAt: { $gt: new Date() }, ...(perm ? { permissions: perm } : {}) }).lean().exec()) as Lean | null;
  }

  /**
   * Can this person do `perm` for this ticket right now? Used by the
   * services-support pages; other modules can call it before allowing a
   * specialist to act on the affected account.
   */
  async can(userId: string, caseId: string, perm: string) {
    return Boolean(await this.activeGrant(userId, oid(caseId), perm));
  }

  async grants(actor: Actor, caseId: string) {
    const me = this.need(actor, SS.VIEW);
    const c = await this.must(caseId);
    const rows = (await this.s.grants.find({ caseId: c._id }).sort({ createdAt: -1 }).lean().exec()) as Lean[];
    // Specialists see their own grants; the full list needs a grant/revoke permission.
    const all = hasPermission(actor, SS.ACCESS_GRANT) || hasPermission(actor, SS.ACCESS_REVOKE);
    const visible = all ? rows : rows.filter((g) => String(g.specialistId) === me);
    const names = await this.s.names(visible.flatMap((g) => [g.specialistId, g.grantedById, g.approvedById, g.revokedById]));
    return { items: visible.map((g) => this.grantOut(g, names)) };
  }

  private grantOut(g: Lean, names: Map<string, string>) {
    const expired = g.status === "active" && g.expiresAt && new Date(g.expiresAt).getTime() <= Date.now();
    return {
      id: String(g._id),
      reference: g.reference,
      specialist: { id: String(g.specialistId), name: names.get(String(g.specialistId)) ?? "Staff" },
      grantedBy: names.get(String(g.grantedById)) ?? "",
      approvedBy: g.approvedById ? names.get(String(g.approvedById)) ?? "" : "",
      target: { ...g.target, refId: g.target?.refId ? String(g.target.refId) : null },
      reason: g.reason,
      instructions: g.instructions,
      mode: g.mode,
      modeLabel: label(g.mode),
      permissions: (g.permissions ?? []).map((p: string) => ({ id: p, label: label(p) })),
      minutes: g.minutes,
      status: expired ? "expired" : g.status,
      createdAt: g.createdAt,
      startsAt: g.startsAt,
      expiresAt: g.expiresAt,
      revokedAt: g.revokedAt,
      revokedBy: g.revokedById ? names.get(String(g.revokedById)) ?? "" : "",
      revokeReason: g.revokeReason,
    };
  }

  /**
   * Temporary, problem-specific access for one specialist on one ticket.
   * Super Admin permission + password and two-factor confirmation. Never
   * full Super Admin rights; long or administrative access waits for a
   * second Super Admin. Recorded in the security audit log.
   */
  async grantAccess(actor: Actor, caseId: string, b: Lean, req: ReqInfo) {
    const me = this.need(actor, SS.ACCESS_GRANT);
    if (!req.reauthenticated) throw new ForbiddenException({ statusCode: 403, code: "REAUTH_REQUIRED", message: "Confirm your password and two-factor code to grant access." });
    const c = await this.must(caseId);
    if (c.kind !== "ticket") throw new BadRequestException("Problem-specific access is granted on support tickets.");
    if (c.status === "draft") throw new BadRequestException("Submit the ticket first. Drafts never activate access.");
    if (FINAL_STATUSES.has(c.status)) throw new BadRequestException("This ticket is closed.");
    if (!c.affectedAccount?.refId && c.affectedAccount?.type !== "platform") throw new BadRequestException("Identify the affected account on the ticket first.");
    const specialist = oid(b?.specialistId);
    if (!specialist || !(await this.s.staffWith(SS.VIEW)).includes(String(specialist))) throw new BadRequestException("Choose a member of the support team.");
    if (String(specialist) === me) throw new BadRequestException("Access is granted to another person, not to yourself.");
    const reason = str(b?.reason, 1000);
    if (reason.length < 10) throw new BadRequestException("Describe the reason for access (at least a sentence).");
    const mode = pick(b?.mode, ACCESS_MODES, "view_only");
    const perms = [...new Set((Array.isArray(b?.permissions) ? b.permissions : []).map(String))].filter((p) => (ACCESS_PERMISSIONS as readonly string[]).includes(p));
    if (!perms.length) throw new BadRequestException("Choose at least one permission.");
    if (mode === "view_only" && perms.some((p) => !VIEW_ONLY_PERMISSIONS.has(p))) throw new BadRequestException("View-only access cannot include repairs, tests or uploads.");
    const custom = b?.duration === "custom";
    const minutes = custom ? Math.round(Number(b?.customMinutes)) : Number(b?.duration);
    if (!custom && !(ACCESS_DURATIONS as readonly number[]).includes(minutes)) throw new BadRequestException("Choose an access duration.");
    if (custom && (!Number.isFinite(minutes) || minutes < 15 || minutes > ACCESS_MAX_MINUTES)) throw new BadRequestException(`Custom access lasts between 15 minutes and ${ACCESS_MAX_MINUTES / 60} hours.`);
    const sensitive = minutes > ACCESS_APPROVAL_MINUTES || mode === "module_admin" || custom;
    const justification = str(b?.justification, 1000);
    if (sensitive && justification.length < 20) throw new BadRequestException("Extended or administrative access needs a written justification.");
    const now = new Date();
    const row = (
      await this.s.grants.create({
        caseId: c._id,
        reference: c.reference,
        specialistId: specialist,
        grantedById: new Types.ObjectId(me),
        target: { type: c.affectedAccount?.type ?? "", refType: c.affectedAccount?.refType ?? "", refId: c.affectedAccount?.refId ?? null, name: c.affectedAccount?.name ?? "", module: c.ticket?.module ?? "", resource: str(b?.resource, 300) || c.affectedAccount?.resource || c.ticket?.affectedPage || "" },
        reason,
        instructions: str(b?.instructions, 2000),
        mode,
        permissions: perms,
        minutes,
        justification,
        status: sensitive ? "pending_approval" : "active",
        startsAt: sensitive ? null : now,
        expiresAt: sensitive ? null : new Date(now.getTime() + minutes * 60000),
      })
    ).toObject();
    await this.secEvent(sensitive ? "services_support.access_requested" : "services_support.access_granted", me, String(specialist), "user", req, { reference: c.reference, mode, permissions: perms.join(","), minutes, grantId: String(row._id) });
    if (sensitive) {
      const approvers = (await this.s.superAdmins()).filter((x) => x !== me);
      await this.s.notify(approvers, { title: `Approve specialist access: ${c.reference}`, message: `${label(mode)} for ${minutes} minutes needs a second Super Admin.`, link: `/admin/services-support/cases/${caseId}`, entityId: caseId });
    } else {
      await this.s.notify([specialist], { title: `Temporary access: ${c.reference}`, message: `${label(mode)} for ${minutes} minutes, limited to this problem.`, link: `/admin/services-support/cases/${caseId}`, entityId: caseId });
    }
    if (!c.assignedTo) await this.s.cases.updateOne({ _id: c._id, assignedTo: null }, { $set: { assignedTo: specialist, assignedAt: now, assignMode: "specialist" } }).exec();
    await this.s.cases.updateOne({ _id: c._id }, { $addToSet: { collaborators: specialist } }).exec();
    return this.grants(actor, caseId);
  }

  /** Second Super Admin approves (or declines) extended / administrative access. */
  async decideAccess(actor: Actor, grantId: string, b: Lean, req: ReqInfo) {
    const me = this.need(actor, SS.ACCESS_GRANT);
    if (!isSuperAdmin(actor)) throw new ForbiddenException("Only a Super Admin can approve extended access.");
    if (!req.reauthenticated) throw new ForbiddenException({ statusCode: 403, code: "REAUTH_REQUIRED", message: "Confirm your password and two-factor code." });
    const g = (await this.s.grants.findById(oid(grantId)).lean().exec()) as Lean | null;
    if (!g) throw new NotFoundException("Access grant not found.");
    if (String(g.grantedById) === me) throw new ForbiddenException("A different Super Admin must approve this access.");
    const approve = b?.approve === true;
    const now = new Date();
    const r = await this.s.grants
      .updateOne({ _id: g._id, status: "pending_approval" }, { $set: approve ? { status: "active", approvedById: new Types.ObjectId(me), startsAt: now, expiresAt: new Date(now.getTime() + g.minutes * 60000) } : { status: "declined", revokedById: new Types.ObjectId(me), revokedAt: now, revokeReason: str(b?.reason, 500) } })
      .exec();
    if (!r.modifiedCount) throw new ConflictException("This request was already decided.");
    await this.secEvent(approve ? "services_support.access_approved" : "services_support.access_declined", me, String(g.specialistId), "user", req, { reference: g.reference, grantId });
    await this.s.notify([g.specialistId, g.grantedById], { title: `${approve ? "Access approved" : "Access declined"}: ${g.reference}`, message: approve ? `${label(g.mode)} for ${g.minutes} minutes.` : "The extended access was declined.", link: `/admin/services-support/cases/${String(g.caseId)}`, entityId: String(g.caseId) });
    return this.grants(actor, String(g.caseId));
  }

  /** Immediate revocation. The record stays (it can never be erased). */
  async revokeAccess(actor: Actor, grantId: string, b: Lean, req: ReqInfo) {
    const me = this.need(actor, SS.ACCESS_REVOKE, SS.ACCESS_GRANT);
    const g = (await this.s.grants.findById(oid(grantId)).lean().exec()) as Lean | null;
    if (!g) throw new NotFoundException("Access grant not found.");
    const r = await this.s.grants.updateOne({ _id: g._id, status: { $in: ["active", "pending_approval"] } }, { $set: { status: "revoked", revokedAt: new Date(), revokedById: new Types.ObjectId(me), revokeReason: str(b?.reason, 500) } }).exec();
    if (!r.modifiedCount) throw new ConflictException("This access already ended.");
    await this.secEvent("services_support.access_revoked", me, String(g.specialistId), "user", req, { reference: g.reference, grantId, reason: str(b?.reason, 200) });
    await this.s.notify([g.specialistId], { title: `Access revoked: ${g.reference}`, message: "Your temporary access for this ticket was revoked.", link: `/admin/services-support/cases/${String(g.caseId)}`, entityId: String(g.caseId) });
    return this.grants(actor, String(g.caseId));
  }

  /** The specialist's own active and pending access. */
  async myAccess(actor: Actor) {
    const me = this.need(actor, SS.VIEW);
    const rows = (await this.s.grants.find({ specialistId: new Types.ObjectId(me), status: { $in: ["active", "pending_approval"] } }).sort({ createdAt: -1 }).limit(50).lean().exec()) as Lean[];
    const names = await this.s.names(rows.flatMap((g) => [g.specialistId, g.grantedById, g.approvedById]));
    return { items: rows.map((g) => ({ ...this.grantOut(g, names), caseId: String(g.caseId) })).filter((g) => g.status !== "expired") };
  }

  /* ================================================================ audit */

  private async audit(actorUserId: string, action: string, c: Lean | null, details: string) {
    const Audit = this.s.model("AuditLog");
    if (!Audit) return;
    try {
      await Audit.create({ userId: actorUserId, action: `services_support.${action}`, module: "services_support", targetId: c ? String(c._id) : undefined, metadata: { reference: c?.reference ?? null, details: details.slice(0, 300) } });
    } catch {
      /* never blocks the action */
    }
  }

  /** Privileged actions go to the restricted security audit log (no delete API). */
  private async secEvent(action: string, actorUserId: string, targetId: string, targetType: string, req: ReqInfo, metadata: Lean) {
    if (this.securityEvents) {
      await this.securityEvents.record({ action, outcome: "success", severity: action.endsWith("granted") || action.endsWith("approved") ? "high" : "medium", actorId: actorUserId, targetId, targetType, ip: req.ip ?? null, userAgent: req.userAgent ?? null, metadata });
      return;
    }
    await this.audit(actorUserId, action.replace("services_support.", ""), null, JSON.stringify(metadata));
  }
}

/** "2026-12-01" + "09:30" in an IANA time zone → the exact instant. */
export function zoned(day: string, time: string, tz: string): Date {
  const utc = new Date(`${day}T${time}:00Z`);
  if (!tz) return utc;
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(utc);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asTz = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
    return new Date(utc.getTime() - (asTz - utc.getTime()));
  } catch {
    return utc;
  }
}
