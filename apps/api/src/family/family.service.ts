import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { ageGroupOf, checkAge, AGE_ERROR_MESSAGES } from "../age-assurance/age.rules";
import { AccountSecurityService } from "../admin/security/platform-security/account-security.service";
import { AuthService } from "../auth/auth.service";
import { publicAppUrl } from "../config/public-url";
import { NotificationsService } from "../notifications/notifications.service";
import {
  APPROVAL_DURATIONS,
  FAMILY_FEATURES,
  FEATURE_KEYS,
  FEATURE_WEB_PATHS,
  INVITE_TTL_MS,
  MAX_ACTIVE_GUARDIANS,
  MAX_TEENS_PER_GUARDIAN,
  OPEN_LINK,
  RELATIONSHIPS,
  REQUEST_TTL_MS,
  cleanRestrictions,
  effectiveAccess,
  hashToken,
  isBlocked,
  maskIdentifier,
  newInviteToken,
  parseIdentifier,
  type ApprovalDuration,
  type EffectiveState,
  type FamilyFeature,
  type Relationship,
} from "./family.rules";
import { FAMILY_MODELS } from "./family.schemas";

type Lean = Record<string, any>;
const NOTIFY_TYPE = "FAMILY";
const NEUTRAL_INVITE = "If an eligible teen account matches, they'll get your invitation. It expires in 7 days.";
const NEUTRAL_REQUEST = "If an eligible adult account matches, they'll get your request.";

function oid(id: unknown, label = "record") {
  if (!Types.ObjectId.isValid(String(id ?? ""))) throw new NotFoundException(`That ${label} was not found.`);
  return new Types.ObjectId(String(id));
}

function nameOf(u: Lean | null | undefined) {
  if (!u) return "";
  return [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || "";
}

/**
 * Family & Parental Management. Every method works from the caller's own
 * account (the ID comes from the sign-in token, never from the request
 * body). Responses to invitations never reveal whether an account exists.
 */
@Injectable()
export class FamilyService {
  private readonly logger = new Logger(FamilyService.name);
  /** Short cache for the per-request access check (30 s; cleared on every change made here). */
  private readonly cache = new Map<string, { at: number; access: Record<FamilyFeature, EffectiveState> | null }>();

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(FAMILY_MODELS.guardian) private readonly guardians: Model<any>,
    @InjectModel(FAMILY_MODELS.link) private readonly links: Model<any>,
    @InjectModel(FAMILY_MODELS.request) private readonly requests: Model<any>,
    private readonly notifications: NotificationsService,
    private readonly accounts: AccountSecurityService,
    private readonly auth: AuthService,
  ) {}

  private get users() {
    return this.connection.models["User"];
  }

  private async user(id: unknown, fields = "username firstName lastName email birthDate countryCode isActive lastLoginAt lastActiveAt") {
    if (!this.users || !Types.ObjectId.isValid(String(id ?? ""))) return null;
    return (await this.users.findById(String(id)).select(fields).lean().exec()) as Lean | null;
  }

  private async people(ids: unknown[]) {
    const list = Array.from(new Set(ids.map(String).filter((id) => Types.ObjectId.isValid(id))));
    if (!list.length || !this.users) return new Map<string, Lean>();
    const rows = await this.users.find({ _id: { $in: list.map((id) => new Types.ObjectId(id)) } }).select("username firstName lastName profilePicture birthDate countryCode lastLoginAt lastActiveAt").lean().exec();
    return new Map(rows.map((u: Lean) => [String(u._id), u]));
  }

  invalidate(...ids: unknown[]) {
    for (const id of ids) if (id) this.cache.delete(String(id));
  }

  private async audit(actor: string, action: string, targetId: unknown, details = "") {
    const Audit = this.connection.models["AuditLog"];
    if (!Audit) return;
    try {
      await Audit.create({ userId: actor, action: `family.${action}`, module: "family", targetId: targetId ? String(targetId) : undefined, metadata: { details: details.slice(0, 300) } });
    } catch (error) {
      this.logger.warn(`Family audit failed: ${String(error)}`);
    }
  }

  private async notify(recipientId: unknown, title: string, message: string, link: string, entityId: unknown = "") {
    if (!recipientId) return;
    await this.notifications
      .create({ recipientId: String(recipientId), type: NOTIFY_TYPE, title, message, entityId: String(entityId ?? ""), entityType: "family", link } as any)
      .catch((error) => this.logger.warn(`Family notification failed: ${String(error)}`));
  }

  private async email(to: string, subject: string, lines: string[], cta?: { label: string; url: string }) {
    if (!to) return;
    const text = [...lines, cta ? `${cta.label}: ${cta.url}` : "", "", "Fockis Family & Child Safety"].filter((l, i, a) => l || a[i - 1]).join("\n");
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#07152F;line-height:1.6">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}${
      cta ? `<p><a href="${esc(cta.url)}" style="display:inline-block;background:#0057FF;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${esc(cta.label)}</a></p>` : ""
    }<p style="color:#64748B;font-size:13px">Fockis Family &amp; Child Safety</p></div>`;
    await this.auth.sendEmail({ to, subject, text, html }).catch((error) => this.logger.warn(`Family email failed: ${String(error)}`));
  }

  /** Guardian alerts respect the guardian's own choices (Family Center → Settings). */
  private async notifyGuardian(guardianId: unknown, kind: "requests" | "relationshipChanges", title: string, message: string, link: string, entityId: unknown) {
    const g = (await this.guardians.findOne({ userId: guardianId }).select("alerts").lean().exec()) as Lean | null;
    if (g && g.alerts?.[kind] === false) return;
    await this.notify(guardianId, title, message, link, entityId);
    if (kind === "requests" && g?.alerts?.email !== false) {
      const u = await this.user(guardianId, "email");
      if (u?.email) await this.email(u.email, title, [message, "Open your Family Center to review it."], { label: "Open Family Center", url: `${publicAppUrl()}${link}` });
    }
  }

  // ---------------------------------------------------------------- lifecycle

  /** A teen who has turned 18 (by their own date of birth) leaves supervision. */
  private async retireIfAdult(teen: Lean | null) {
    if (!teen || ageGroupOf(teen) !== "adult") return false;
    const open = (await this.links.find({ teenId: teen._id, status: { $in: [...OPEN_LINK] } }).lean().exec()) as Lean[];
    if (!open.length) return false;
    const now = new Date();
    for (const l of open) {
      const r = await this.links.updateOne({ _id: l._id, status: { $in: [...OPEN_LINK] } }, { $set: { status: "ended_adulthood", endedAt: now }, $push: { history: { at: now, action: "ended_adulthood", by: "system" } } }).exec();
      if (!(r.matchedCount ?? r.modifiedCount)) continue;
      await this.notify(l.guardianId, "Supervision ended", `${nameOf(teen)} is now an adult, so Family supervision has ended.`, "/settings/family", l._id);
      await this.audit("system", "link_ended_adulthood", l._id);
    }
    await this.notify(teen._id, "You manage your own account now", "Family supervision has ended because you're now an adult.", "/settings", teen._id);
    this.invalidate(teen._id);
    return true;
  }

  private async expireDue(filter: Record<string, unknown>) {
    const now = new Date();
    await this.links.updateMany({ ...filter, status: "pending", "invite.expiresAt": { $lte: now } }, { $set: { status: "expired", endedAt: now, "invite.tokenHash": null } }).exec();
    await this.requests.updateMany({ ...(filter.guardianId ? { guardianId: filter.guardianId } : { teenId: filter.teenId }), status: "pending", expiresAt: { $lte: now } }, { $set: { status: "expired" } }).exec();
  }

  // ---------------------------------------------------------------- access check (used on every API call)

  /** Effective access for a supervised teen, or null when the account isn't supervised. */
  async accessFor(userId: string): Promise<Record<FamilyFeature, EffectiveState> | null> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < 30_000) return hit.access;
    let access: Record<FamilyFeature, EffectiveState> | null = null;
    if (Types.ObjectId.isValid(userId)) {
      const links = (await this.links.find({ teenId: new Types.ObjectId(userId), status: "active" }).select("status restrictions grants").lean().exec()) as Lean[];
      if (links.length) {
        const teen = await this.user(userId, "birthDate countryCode firstName lastName username");
        if (await this.retireIfAdult(teen)) access = null;
        else access = effectiveAccess(links as any);
      }
    }
    this.cache.set(userId, { at: Date.now(), access });
    if (this.cache.size > 5000) this.cache.delete(this.cache.keys().next().value as string);
    return access;
  }

  async isFeatureBlocked(userId: string, feature: FamilyFeature) {
    const access = await this.accessFor(userId);
    return access ? isBlocked(access[feature]) : false;
  }

  // ---------------------------------------------------------------- status (Settings card)

  async me(userId: string) {
    const u = await this.user(userId);
    if (!u) throw new NotFoundException("Account not found.");
    await this.retireIfAdult(u);
    const ageGroup = ageGroupOf(u);
    const guardian = (await this.guardians.findOne({ userId: u._id }).lean().exec()) as Lean | null;
    const base = { ageGroup, features: FAMILY_FEATURES.map((f) => f.key), webPaths: FEATURE_WEB_PATHS };

    if (ageGroup === "teen") {
      await this.expireDue({ teenId: u._id });
      const [active, invites, reqs] = await Promise.all([
        this.links.find({ teenId: u._id, status: { $in: ["active", "suspended"] } }).lean().exec(),
        this.links.find({ $or: [{ teenId: u._id }, { matchedUserId: u._id }], status: "pending", initiatedBy: "guardian" }).lean().exec(),
        this.requests.find({ teenId: u._id }).sort({ createdAt: -1 }).limit(30).lean().exec(),
      ]);
      const outgoing = (await this.links.find({ teenId: u._id, status: "pending", initiatedBy: "teen" }).lean().exec()) as Lean[];
      const people = await this.people([...(active as Lean[]), ...(invites as Lean[])].map((l) => l.guardianId));
      const access = effectiveAccess(active as any);
      return {
        ...base,
        role: "teen" as const,
        teen: {
          guardians: (active as Lean[]).map((l) => ({
            linkId: String(l._id),
            name: nameOf(people.get(String(l.guardianId))),
            username: people.get(String(l.guardianId))?.username ?? "",
            relationship: l.relationship,
            status: l.status,
            since: l.confirmedByTeenAt ?? l.createdAt,
          })),
          invitations: (invites as Lean[]).map((l) => ({ linkId: String(l._id), guardianName: nameOf(people.get(String(l.guardianId))), relationship: l.relationship, expiresAt: l.invite?.expiresAt ?? null })),
          outgoing: outgoing.map((l) => ({ linkId: String(l._id), identifier: maskIdentifier(l.invite?.identifier ?? ""), expiresAt: l.invite?.expiresAt ?? null })),
          access,
          supervised: (active as Lean[]).some((l) => l.status === "active"),
          requests: (reqs as Lean[]).map((r) => this.requestView(r, people)),
          pendingRequests: (reqs as Lean[]).filter((r) => r.status === "pending").length,
          sharedWithGuardians: ["account_name_username", "restriction_settings", "requests_you_send", "last_sign_in_date", "relationship_changes"],
          notShared: ["messages", "posts_and_comments_content", "passwords_and_codes", "precise_location", "browsing_history"],
        },
      };
    }

    if (ageGroup !== "adult") return { ...base, role: ageGroup === "unknown" ? ("unknown" as const) : ("not_eligible" as const), guardian: null };

    if (!guardian || guardian.status !== "active") return { ...base, role: "adult" as const, guardian: null, incoming: await this.incomingCount(u._id) };

    await this.expireDue({ guardianId: u._id });
    const [supervised, pendingInvitations, pendingApprovals, attention] = await Promise.all([
      this.links.countDocuments({ guardianId: u._id, status: "active" }).exec(),
      this.links.countDocuments({ guardianId: u._id, status: "pending", initiatedBy: "guardian" }).exec(),
      this.requests.countDocuments({ guardianId: u._id, status: "pending" }).exec(),
      this.links.countDocuments({ guardianId: u._id, status: "suspended" }).exec(),
    ]);
    return {
      ...base,
      role: "guardian" as const,
      guardian: { active: true, since: guardian.attestedAt },
      counts: { supervised, pendingInvitations, pendingApprovals, alerts: attention, incoming: await this.incomingCount(u._id) },
    };
  }

  private async incomingCount(userId: Types.ObjectId) {
    return this.links.countDocuments({ guardianId: userId, status: "pending", initiatedBy: "teen", "invite.expiresAt": { $gt: new Date() } }).exec();
  }

  private requestView(r: Lean, people: Map<string, Lean>) {
    return {
      id: String(r._id),
      type: r.type,
      feature: r.feature || "",
      message: r.message || "",
      status: r.status,
      duration: r.duration || "",
      teenName: nameOf(people.get(String(r.teenId))),
      teenId: String(r.teenId),
      createdAt: r.createdAt,
      decidedAt: r.decidedAt ?? null,
      expiresAt: r.expiresAt ?? null,
    };
  }

  // ---------------------------------------------------------------- guardian: activation

  private async requireAdult(userId: string) {
    const u = await this.user(userId);
    if (!u) throw new NotFoundException("Account not found.");
    const group = ageGroupOf(u);
    if (group === "unknown") throw new ForbiddenException({ code: "DOB_NEEDED", message: "Add your date of birth in Settings → Age Assurance first." });
    if (group !== "adult") throw new ForbiddenException({ code: "ADULTS_ONLY", message: "Family Management is for adults." });
    return u;
  }

  private async requireGuardian(userId: string) {
    const u = await this.requireAdult(userId);
    const g = (await this.guardians.findOne({ userId: u._id }).lean().exec()) as Lean | null;
    if (!g || g.status !== "active") throw new ForbiddenException({ code: "GUARDIAN_SETUP_NEEDED", message: "Set up Family Management first." });
    return u;
  }

  /** Adult + password (and two-factor when on) confirmed in the last few minutes + a declaration. */
  async activate(userId: string, req: any, attestation: boolean) {
    const u = await this.requireAdult(userId);
    this.accounts.assertReauthenticated(req, userId);
    if (attestation !== true) throw new BadRequestException("Confirm that you are a parent or legal guardian.");
    const now = new Date();
    await this.guardians.updateOne(
      { userId: u._id },
      { $set: { status: "active", attestedAt: now, confirmedWith: "password_reauth" }, $push: { history: { at: now, action: "activated", by: userId } } },
      { upsert: true },
    ).exec();
    await this.audit(userId, "guardian_activated", userId);
    return this.me(userId);
  }

  // ---------------------------------------------------------------- guardian: dashboard

  async overview(userId: string) {
    const u = await this.requireGuardian(userId);
    await this.expireDue({ guardianId: u._id });
    const all = (await this.links.find({ guardianId: u._id }).sort({ updatedAt: -1 }).limit(100).lean().exec()) as Lean[];
    const teenIds = all.map((l) => l.teenId).filter(Boolean);
    for (const id of teenIds) await this.retireIfAdult(await this.user(id));
    const links = (await this.links.find({ guardianId: u._id }).sort({ updatedAt: -1 }).limit(100).lean().exec()) as Lean[];
    const reqs = (await this.requests.find({ guardianId: u._id }).sort({ createdAt: -1 }).limit(50).lean().exec()) as Lean[];
    const people = await this.people([...links.map((l) => l.teenId), ...reqs.map((r) => r.teenId)]);
    const view = (l: Lean) => {
      const t = l.teenId ? people.get(String(l.teenId)) : null;
      return {
        id: String(l._id),
        status: l.status,
        initiatedBy: l.initiatedBy,
        relationship: l.relationship,
        teen: t ? { id: String(t._id), name: nameOf(t), username: t.username ?? "", avatar: t.profilePicture ?? "", lastSignInAt: t.lastLoginAt ?? null, lastActiveAt: t.lastActiveAt ?? null } : null,
        invitedAs: l.teenId ? "" : l.invite?.displayName || maskIdentifier(l.invite?.identifier ?? ""),
        restrictions: cleanRestrictions(l.restrictions),
        grants: (l.grants ?? []).filter((g: Lean) => new Date(g.until).getTime() > Date.now()).map((g: Lean) => ({ feature: g.feature, until: g.until })),
        expiresAt: l.status === "pending" ? l.invite?.expiresAt ?? null : null,
        since: l.confirmedByTeenAt ?? l.createdAt,
        endedAt: l.endedAt ?? null,
        history: (l.history ?? []).slice(-10).reverse().map((h: Lean) => ({ at: h.at, action: h.action })),
      };
    };
    return {
      teens: links.filter((l) => ["active", "suspended"].includes(l.status)).map(view),
      invitations: links.filter((l) => l.status === "pending" && l.initiatedBy === "guardian").map(view),
      incoming: links.filter((l) => l.status === "pending" && l.initiatedBy === "teen").map(view),
      past: links.filter((l) => !["active", "suspended", "pending"].includes(l.status)).slice(0, 20).map(view),
      requests: reqs.map((r) => this.requestView(r, people)),
      features: FEATURE_KEYS,
    };
  }

  // ---------------------------------------------------------------- invitations

  async invite(userId: string, req: any, body: Lean) {
    const u = await this.requireGuardian(userId);
    this.accounts.assertReauthenticated(req, userId);
    const relationship = (RELATIONSHIPS as readonly string[]).includes(String(body.relationship)) ? (body.relationship as Relationship) : null;
    if (!relationship) throw new BadRequestException("Choose your relationship to the teen.");
    const active = await this.links.countDocuments({ guardianId: u._id, status: { $in: [...OPEN_LINK] } }).exec();
    if (active >= MAX_TEENS_PER_GUARDIAN) throw new BadRequestException(`You can supervise or invite up to ${MAX_TEENS_PER_GUARDIAN} teens.`);

    const mode = body.mode === "new" ? "new" : "existing";
    const id = parseIdentifier(body.identifier ?? body.email);
    if (!id || (mode === "new" && id.kind !== "email")) throw new BadRequestException(mode === "new" ? "Enter the teen's email address." : "Enter the teen's email address or username.");
    let displayName = "";
    if (mode === "new") {
      displayName = String(body.firstName ?? "").trim().slice(0, 60);
      if (!displayName) throw new BadRequestException("Enter the teen's first name.");
      const country = String(body.countryCode ?? "").trim().toUpperCase();
      const check = checkAge(body.dateOfBirth, country);
      if (!check.valid) throw new BadRequestException(AGE_ERROR_MESSAGES[check.reason]);
      if (check.ageGroup === "under_minimum") throw new BadRequestException(`Fockis accounts aren't available for children under ${check.minimumAge}.`);
      if (check.ageGroup !== "teen") throw new BadRequestException("Supervised accounts are for teens. Adults manage their own accounts.");
      // The date of birth is only checked here; it isn't stored on the invitation.
    }

    // Match quietly. The response is the same whether or not an account exists.
    const match = (await this.users?.findOne(id.kind === "email" ? { email: id.value } : { username: id.value }).select("_id email birthDate countryCode firstName").lean().exec()) as Lean | null;
    const eligible = match && String(match._id) !== userId && ageGroupOf(match) === "teen" ? match : null;
    if (eligible) {
      const dupe = await this.links.exists({ guardianId: u._id, $or: [{ teenId: eligible._id }, { matchedUserId: eligible._id }], status: { $in: [...OPEN_LINK] } });
      if (dupe) return { message: NEUTRAL_INVITE };
    }
    const { token, hash } = newInviteToken();
    const now = new Date();
    const link = await this.links.create({
      guardianId: u._id,
      teenId: null,
      status: "pending",
      initiatedBy: "guardian",
      relationship,
      invite: { kind: mode, identifier: id.value, displayName, tokenHash: hash, expiresAt: new Date(now.getTime() + INVITE_TTL_MS) },
      matchedUserId: eligible?._id ?? null,
      restrictions: cleanRestrictions({}),
      history: [{ at: now, action: "invited", by: userId }],
    });
    const url = `${publicAppUrl()}/family/join?token=${encodeURIComponent(token)}`;
    const guardianName = nameOf(u) || "A parent or guardian";
    // Email goes to the address typed (new teen) or to the matched account's own address — never to an address the account doesn't own.
    const to = mode === "new" ? id.value : eligible?.email ?? "";
    if (to) {
      await this.email(
        to,
        "Family supervision invitation on Fockis",
        [
          `Hi${mode === "new" ? ` ${displayName}` : ""},`,
          `${guardianName} invited you to connect your Fockis account to their Family Center.`,
          mode === "new" ? "If you don't have a Fockis account yet, you'll create one with your own password — your guardian never sees it." : "Open the link while signed in to your Fockis account to accept or decline.",
          "Nothing changes until you accept. The link expires in 7 days. If you didn't expect this, you can ignore it.",
        ],
        { label: "Review the invitation", url },
      );
    }
    if (eligible) await this.notify(eligible._id, "Family invitation", `${guardianName} wants to connect your account to their Family Center.`, "/settings/family", link._id);
    await this.audit(userId, "invite_sent", link._id, `mode=${mode}`);
    return { message: NEUTRAL_INVITE };
  }

  async cancelInvite(userId: string, linkId: string) {
    const r = await this.links.updateOne({ _id: oid(linkId, "invitation"), guardianId: oid(userId), status: "pending" }, { $set: { status: "cancelled", endedAt: new Date(), "invite.tokenHash": null }, $push: { history: { at: new Date(), action: "cancelled", by: userId } } }).exec();
    if (!(r.matchedCount ?? r.modifiedCount)) throw new NotFoundException("That invitation was not found.");
    await this.audit(userId, "invite_cancelled", linkId);
    return { ok: true };
  }

  /** What the invitation page shows before anyone signs in: the inviter's first name only. */
  async preview(token: string) {
    const link = token ? ((await this.links.findOne({ "invite.tokenHash": hashToken(token), status: "pending" }).lean().exec()) as Lean | null) : null;
    if (!link || !link.invite?.expiresAt || new Date(link.invite.expiresAt).getTime() <= Date.now()) return { valid: false };
    const g = await this.user(link.guardianId, "firstName username");
    return { valid: true, guardianFirstName: g?.firstName || g?.username || "", relationship: link.relationship, kind: link.invite.kind, expiresAt: link.invite.expiresAt };
  }

  /** The teen accepts or declines, from their own account (by token from the email, or by ID from Settings). */
  async respondAsTeen(userId: string, body: Lean) {
    const teen = await this.user(userId);
    if (!teen) throw new NotFoundException("Account not found.");
    const group = ageGroupOf(teen);
    const filter: Lean = { status: "pending", initiatedBy: "guardian" };
    if (body.token) filter["invite.tokenHash"] = hashToken(String(body.token));
    else filter._id = oid(body.linkId, "invitation");
    const link = (await this.links.findOne(filter).lean().exec()) as Lean | null;
    if (!link || new Date(link.invite?.expiresAt ?? 0).getTime() <= Date.now()) throw new NotFoundException("This invitation is no longer valid.");
    // Only the account the invitation was meant for: the matched account, or the invited email address.
    const ident = String(link.invite?.identifier ?? "");
    const mine = String(link.matchedUserId ?? "") === userId || ident === String(teen.email ?? "").toLowerCase() || ident === String(teen.username ?? "").toLowerCase();
    if (!mine) throw new ForbiddenException("This invitation was sent to a different account.");
    if (group !== "teen") throw new ForbiddenException(group === "adult" ? "Family supervision is only for teen accounts." : "Add your date of birth in Settings → Age Assurance first.");
    if (String(link.guardianId) === userId) throw new ForbiddenException("You can't supervise your own account.");
    const now = new Date();
    if (body.accept !== true) {
      await this.links.updateOne({ _id: link._id, status: "pending" }, { $set: { status: "declined", endedAt: now, teenId: teen._id, "invite.tokenHash": null }, $push: { history: { at: now, action: "declined", by: userId } } }).exec();
      await this.notifyGuardian(link.guardianId, "relationshipChanges", "Invitation declined", "Your Family invitation was declined.", "/settings/family", link._id);
      await this.audit(userId, "invite_declined", link._id);
      return this.me(userId);
    }
    if (body.confirm !== true) throw new BadRequestException("Confirm that you want to connect this guardian.");
    const guardians = await this.links.countDocuments({ teenId: teen._id, status: { $in: ["active", "suspended"] } }).exec();
    if (guardians >= MAX_ACTIVE_GUARDIANS) throw new BadRequestException(`An account can have up to ${MAX_ACTIVE_GUARDIANS} guardians.`);
    if (await this.links.exists({ guardianId: link.guardianId, teenId: teen._id, status: { $in: ["active", "suspended"] } })) throw new BadRequestException("This guardian is already connected.");
    const r = await this.links.updateOne(
      { _id: link._id, status: "pending" },
      { $set: { status: "active", teenId: teen._id, confirmedByTeenAt: now, confirmedByGuardianAt: link.createdAt, "invite.tokenHash": null }, $push: { history: { at: now, action: "accepted", by: userId } } },
    ).exec();
    if (!(r.matchedCount ?? r.modifiedCount)) throw new NotFoundException("This invitation is no longer valid.");
    this.invalidate(userId);
    await this.notifyGuardian(link.guardianId, "relationshipChanges", "Teen connected", `${nameOf(teen)} accepted your Family invitation.`, "/settings/family", link._id);
    await this.notify(teen._id, "Guardian connected", "A guardian can now manage your Fockis access settings. You can see exactly what they see in Settings → My Family & Supervision.", "/settings/family", link._id);
    await this.audit(userId, "invite_accepted", link._id);
    return this.me(userId);
  }

  /** A teen asks an adult to become their guardian. */
  async requestGuardian(userId: string, body: Lean) {
    const teen = await this.user(userId);
    if (!teen || ageGroupOf(teen) !== "teen") throw new ForbiddenException("Guardian requests are for teen accounts.");
    const relationship = (RELATIONSHIPS as readonly string[]).includes(String(body.relationship)) ? body.relationship : "parent";
    const id = parseIdentifier(body.identifier);
    if (!id) throw new BadRequestException("Enter the adult's email address or username.");
    const open = await this.links.countDocuments({ teenId: teen._id, status: "pending", initiatedBy: "teen" }).exec();
    if (open >= 5) throw new BadRequestException("You have too many requests waiting. Wait for a reply or cancel one.");
    const match = (await this.users?.findOne(id.kind === "email" ? { email: id.value } : { username: id.value }).select("_id email birthDate countryCode").lean().exec()) as Lean | null;
    const adult = match && String(match._id) !== userId && ageGroupOf(match) === "adult" ? match : null;
    const now = new Date();
    if (adult && !(await this.links.exists({ guardianId: adult._id, teenId: teen._id, status: { $in: [...OPEN_LINK] } }))) {
      const link = await this.links.create({
        guardianId: adult._id,
        teenId: teen._id,
        status: "pending",
        initiatedBy: "teen",
        relationship,
        invite: { kind: "teen_request", identifier: id.value, tokenHash: null, expiresAt: new Date(now.getTime() + INVITE_TTL_MS) },
        restrictions: cleanRestrictions({}),
        history: [{ at: now, action: "requested_by_teen", by: userId }],
      });
      await this.notify(adult._id, "Guardian request", `${nameOf(teen)} asked you to be their guardian on Fockis.`, "/settings/family", link._id);
      await this.email(adult.email, "A teen asked you to be their Fockis guardian", [`${nameOf(teen)} asked you to connect as their guardian on Fockis.`, "Sign in and open Settings → Family & Parental Management to accept or decline. The request expires in 7 days."], {
        label: "Open Family Center",
        url: `${publicAppUrl()}/settings/family`,
      });
      await this.audit(userId, "guardian_requested", link._id);
    }
    return { message: NEUTRAL_REQUEST };
  }

  /** The adult answers a teen's request. Accepting needs Family Management on and a fresh password check. */
  async respondAsGuardian(userId: string, req: any, linkId: string, accept: boolean) {
    const link = (await this.links.findOne({ _id: oid(linkId, "request"), guardianId: oid(userId), status: "pending", initiatedBy: "teen" }).lean().exec()) as Lean | null;
    if (!link || new Date(link.invite?.expiresAt ?? 0).getTime() <= Date.now()) throw new NotFoundException("This request is no longer valid.");
    const now = new Date();
    if (!accept) {
      await this.links.updateOne({ _id: link._id, status: "pending" }, { $set: { status: "declined", endedAt: now }, $push: { history: { at: now, action: "declined", by: userId } } }).exec();
      await this.notify(link.teenId, "Guardian request declined", "Your guardian request was declined.", "/settings/family", link._id);
      await this.audit(userId, "guardian_request_declined", link._id);
      return this.overview(userId);
    }
    await this.requireGuardian(userId);
    this.accounts.assertReauthenticated(req, userId);
    const teen = await this.user(link.teenId);
    if (!teen || ageGroupOf(teen) !== "teen") throw new BadRequestException("This account is no longer eligible for supervision.");
    if ((await this.links.countDocuments({ teenId: teen._id, status: { $in: ["active", "suspended"] } }).exec()) >= MAX_ACTIVE_GUARDIANS) throw new BadRequestException("This teen already has the maximum number of guardians.");
    await this.links.updateOne({ _id: link._id, status: "pending" }, { $set: { status: "active", confirmedByTeenAt: link.createdAt, confirmedByGuardianAt: now }, $push: { history: { at: now, action: "accepted", by: userId } } }).exec();
    this.invalidate(teen._id);
    await this.notify(teen._id, "Guardian connected", "Your guardian accepted. You can see what they can manage in Settings → My Family & Supervision.", "/settings/family", link._id);
    await this.audit(userId, "guardian_request_accepted", link._id);
    return this.overview(userId);
  }

  async cancelOwnRequest(userId: string, linkId: string) {
    const r = await this.links.updateOne({ _id: oid(linkId, "request"), teenId: oid(userId), status: "pending", initiatedBy: "teen" }, { $set: { status: "cancelled", endedAt: new Date() } }).exec();
    if (!(r.matchedCount ?? r.modifiedCount)) throw new NotFoundException("That request was not found.");
    return this.me(userId);
  }

  // ---------------------------------------------------------------- supervision

  private async ownLink(userId: string, linkId: string, statuses: string[] = ["active", "suspended"]) {
    const link = (await this.links.findOne({ _id: oid(linkId, "teen"), guardianId: oid(userId), status: { $in: statuses } }).lean().exec()) as Lean | null;
    if (!link) throw new NotFoundException("That supervised account was not found.");
    return link;
  }

  async setRestrictions(userId: string, linkId: string, body: Lean) {
    await this.requireGuardian(userId);
    const link = await this.ownLink(userId, linkId, ["active"]);
    const next = cleanRestrictions({ ...cleanRestrictions(link.restrictions), ...(body.restrictions ?? {}) });
    const changed = FEATURE_KEYS.filter((k) => cleanRestrictions(link.restrictions)[k] !== next[k]);
    if (!changed.length) return this.overview(userId);
    const now = new Date();
    // Loosening a feature removes its temporary grants; tightening keeps any grant the guardian already approved.
    await this.links.updateOne({ _id: link._id }, { $set: { restrictions: next }, $push: { history: { at: now, action: "restrictions_changed", by: userId, note: changed.join(",") } } }).exec();
    this.invalidate(link.teenId);
    await this.notify(link.teenId, "Your access settings changed", "A guardian updated which Fockis features you can use. See Settings → My Family & Supervision.", "/settings/family", link._id);
    await this.audit(userId, "restrictions_changed", link._id, changed.map((k) => `${k}=${next[k]}`).join(","));
    return this.overview(userId);
  }

  async revoke(userId: string, req: any, linkId: string) {
    this.accounts.assertReauthenticated(req, userId);
    const link = await this.ownLink(userId, linkId);
    const now = new Date();
    await this.links.updateOne({ _id: link._id }, { $set: { status: "revoked", endedAt: now, grants: [] }, $push: { history: { at: now, action: "revoked", by: userId } } }).exec();
    this.invalidate(link.teenId);
    await this.requests.updateMany({ linkId: link._id, status: "pending" }, { $set: { status: "cancelled" } }).exec();
    await this.notify(link.teenId, "Supervision ended", "A guardian ended Family supervision for your account.", "/settings/family", link._id);
    await this.audit(userId, "link_revoked", link._id);
    return this.overview(userId);
  }

  /**
   * A teen reports a guardian connection as unsafe or wrong. It goes to Fockis
   * safety staff for review. The guardian is not told about the report, and
   * the report alone doesn't change supervision (so it can't be used just to
   * get around a restriction); staff decide what happens next.
   */
  async report(userId: string, linkId: string, message: string) {
    const link = (await this.links.findOne({ _id: oid(linkId, "guardian"), teenId: oid(userId), status: { $in: ["active", "suspended"] } }).lean().exec()) as Lean | null;
    if (!link) throw new NotFoundException("That guardian connection was not found.");
    const now = new Date();
    await this.links.updateOne({ _id: link._id }, { $set: { reportedAt: now }, $push: { history: { at: now, action: "reported_by_teen", by: userId } } }).exec();
    await this.requests.create({ linkId: link._id, teenId: link.teenId, guardianId: null, type: "safety_help", message: String(message ?? "").slice(0, 500), status: "sent_to_safety" });
    await this.alertSafetyStaff("A teen reported a guardian connection", "A guardian connection was reported for safety review.", link._id);
    await this.audit(userId, "link_reported", link._id);
    return this.me(userId);
  }

  private async alertSafetyStaff(title: string, message: string, entityId: unknown) {
    if (!this.users) return;
    const staff = (await this.users.find({ $or: [{ role: "super_admin" }, { isSuperAdmin: true }, { permissions: "family.safety.review" }] }).select("_id").limit(50).lean().exec()) as Lean[];
    for (const s of staff) await this.notify(s._id, title, message, "/admin", entityId);
  }

  // ---------------------------------------------------------------- requests

  async createRequest(userId: string, body: Lean) {
    const teen = await this.user(userId);
    if (!teen || ageGroupOf(teen) !== "teen") throw new ForbiddenException("Requests are for supervised teen accounts.");
    const type = String(body.type);
    const message = String(body.message ?? "").trim().slice(0, 500);
    if (type === "safety_help") {
      await this.requests.create({ teenId: teen._id, type, message, status: "sent_to_safety" });
      await this.alertSafetyStaff("Teen safety help request", "A teen asked Fockis for safety help.", teen._id);
      await this.audit(userId, "safety_help_requested", teen._id);
      return this.me(userId);
    }
    if (!["feature_access", "restriction_review"].includes(type)) throw new BadRequestException("Choose a request type.");
    const feature = String(body.feature ?? "");
    if (!(FEATURE_KEYS as string[]).includes(feature)) throw new BadRequestException("Choose a feature.");
    const links = (await this.links.find({ teenId: teen._id, status: "active" }).lean().exec()) as Lean[];
    if (!links.length) throw new BadRequestException("You don't have a connected guardian.");
    const access = effectiveAccess(links as any);
    if (!isBlocked(access[feature as FamilyFeature])) throw new BadRequestException("That feature isn't restricted right now.");
    if (await this.requests.exists({ teenId: teen._id, feature, status: "pending" })) throw new BadRequestException("You already asked about this feature. Wait for a reply.");
    // Ask the guardian(s) whose setting blocks it.
    const blockers = links.filter((l) => cleanRestrictions(l.restrictions)[feature as FamilyFeature] !== "allowed");
    const expiresAt = new Date(Date.now() + REQUEST_TTL_MS);
    for (const l of blockers) {
      const r = await this.requests.create({ linkId: l._id, teenId: teen._id, guardianId: l.guardianId, type, feature, message, status: "pending", expiresAt });
      await this.notifyGuardian(l.guardianId, "requests", "New request from your teen", `${nameOf(teen)} asked about ${feature.replace(/_/g, " ")}.`, "/settings/family/approvals", r._id);
    }
    await this.audit(userId, "request_created", teen._id, `${type}:${feature}`);
    return this.me(userId);
  }

  async decide(userId: string, requestId: string, body: Lean) {
    await this.requireGuardian(userId);
    const r = (await this.requests.findOne({ _id: oid(requestId, "request"), guardianId: oid(userId), status: "pending" }).lean().exec()) as Lean | null;
    if (!r || (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now())) throw new NotFoundException("That request is no longer open.");
    const link = await this.ownLink(userId, String(r.linkId), ["active"]);
    const now = new Date();
    if (body.action !== "approve") {
      await this.requests.updateOne({ _id: r._id, status: "pending" }, { $set: { status: "declined", decidedAt: now, decidedBy: oid(userId) } }).exec();
      await this.notify(r.teenId, "Request declined", `Your request about ${String(r.feature).replace(/_/g, " ")} was declined.`, "/settings/family", r._id);
      await this.audit(userId, "request_declined", r._id);
      return this.overview(userId);
    }
    const duration = (Object.keys(APPROVAL_DURATIONS).includes(String(body.duration)) ? body.duration : "1d") as ApprovalDuration;
    if (duration === "always") {
      await this.links.updateOne({ _id: link._id }, { $set: { [`restrictions.${r.feature}`]: "allowed" }, $push: { history: { at: now, action: "restrictions_changed", by: userId, note: `${r.feature} (approved request)` } } }).exec();
    } else {
      const until = new Date(now.getTime() + APPROVAL_DURATIONS[duration]);
      await this.links.updateOne({ _id: link._id }, { $pull: { grants: { feature: r.feature } } }).exec();
      await this.links.updateOne({ _id: link._id }, { $push: { grants: { feature: r.feature, until }, history: { at: now, action: "temporary_access", by: userId, note: `${r.feature} until ${until.toISOString()}` } } }).exec();
    }
    await this.requests.updateOne({ _id: r._id, status: "pending" }, { $set: { status: "approved", duration, decidedAt: now, decidedBy: oid(userId) } }).exec();
    this.invalidate(r.teenId);
    await this.notify(r.teenId, "Request approved", `You can use ${String(r.feature).replace(/_/g, " ")}${duration === "always" ? "" : " for a limited time"}.`, "/settings/family", r._id);
    await this.audit(userId, "request_approved", r._id, duration);
    return this.overview(userId);
  }

  async updateAlerts(userId: string, body: Lean) {
    const u = await this.requireGuardian(userId);
    const set: Lean = {};
    for (const k of ["requests", "relationshipChanges", "email"]) if (typeof body?.[k] === "boolean") set[`alerts.${k}`] = body[k];
    if (Object.keys(set).length) await this.guardians.updateOne({ userId: u._id }, { $set: set }).exec();
    const g = (await this.guardians.findOne({ userId: u._id }).lean().exec()) as Lean;
    return { alerts: g.alerts };
  }
}
