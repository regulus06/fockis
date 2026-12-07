/**
 * ws.store.ts — models and small shared helpers of the Personal Workspace.
 * Every owner filter is built here from the authenticated user id.
 */

import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Model, Types } from "mongoose";

import { NotificationsService } from "../notifications/notifications.service";
import { escapeHtml, validZone } from "./ws.template";
import { WS_MODELS, type Lean } from "./ws.schemas";
import { publicAppUrl } from "../config/public-url";

export const oid = (v: unknown): Types.ObjectId => {
  const s = String(v ?? "");
  if (!Types.ObjectId.isValid(s)) throw new BadRequestException("Invalid identifier.");
  return new Types.ObjectId(s);
};
export const oidOrNull = (v: unknown): Types.ObjectId | null => (v && Types.ObjectId.isValid(String(v)) ? new Types.ObjectId(String(v)) : null);
export const str = (v: unknown, max = 500) => String(v ?? "").replace(/[\0]/g, "").trim().slice(0, max);
export const bool = (v: unknown) => v === true || v === "true" || v === 1 || v === "1";
export const date = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
export const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface Sender {
  id: string;
  firstName: string;
  fullName: string;
  email: string;
  organization: string;
  signatureHtml: string;
  timezone: string;
  language: string;
}

@Injectable()
export class WsStore {
  readonly logger = new Logger("PersonalWorkspace");

  constructor(
    @InjectConnection() readonly connection: Connection,
    @InjectModel(WS_MODELS.contact) readonly contacts: Model<Lean>,
    @InjectModel(WS_MODELS.meeting) readonly meetings: Model<Lean>,
    @InjectModel(WS_MODELS.note) readonly notes: Model<Lean>,
    @InjectModel(WS_MODELS.task) readonly tasks: Model<Lean>,
    @InjectModel(WS_MODELS.template) readonly templates: Model<Lean>,
    @InjectModel(WS_MODELS.signature) readonly signatures: Model<Lean>,
    @InjectModel(WS_MODELS.email) readonly emails: Model<Lean>,
    @InjectModel(WS_MODELS.reminder) readonly reminders: Model<Lean>,
    @InjectModel(WS_MODELS.consent) readonly consents: Model<Lean>,
    @InjectModel(WS_MODELS.selection) readonly selections: Model<Lean>,
    @InjectModel(WS_MODELS.draft) readonly drafts: Model<Lean>,
    @InjectModel(WS_MODELS.activity) readonly activity: Model<Lean>,
    @InjectModel(WS_MODELS.prefs) readonly prefs: Model<Lean>,
    @InjectModel(WS_MODELS.audit) readonly audit: Model<Lean>,
    readonly notifications: NotificationsService,
  ) {}

  /** A model registered by another Fockis module (e.g. User), if loaded. */
  model(name: string): Model<Lean> | null {
    return (this.connection.models[name] as Model<Lean>) ?? null;
  }

  async getOwned(model: Model<Lean>, owner: string, id: string, what = "Record"): Promise<Lean> {
    const doc = (await model.findOne({ _id: oid(id), owner: oid(owner) }).lean().exec()) as Lean | null;
    if (!doc || doc.deletedAt) throw new NotFoundException(`${what} not found.`);
    return doc;
  }

  async prefsOf(owner: string): Promise<Lean> {
    const p = (await this.prefs.findOne({ owner: oid(owner) }).lean().exec()) as Lean | null;
    return p ?? { language: "en", emailLanguage: "en", timezone: "", dashboard: [], meetingDefaults: { durationMin: 60, method: "in_person", autoSaveContacts: true, reminderOffsets: [1440, 60], thankYouWhen: "now" }, notifications: { email: true, inApp: true } };
  }

  /** Sender details for templates: Fockis profile + default signature. */
  async sender(owner: string, signatureId?: string | null): Promise<Sender> {
    const User = this.model("User");
    const u = User ? ((await User.findById(oid(owner)).select("firstName lastName username email").lean().exec()) as Lean | null) : null;
    const prefs = await this.prefsOf(owner);
    // "none": the sender chose not to add a signature block (name only).
    const sig = signatureId === "none" ? null : ((await this.signatures
      .findOne(signatureId && Types.ObjectId.isValid(signatureId) ? { _id: oid(signatureId), owner: oid(owner) } : { owner: oid(owner), isDefault: true })
      .lean()
      .exec()) as Lean | null);
    const fullName = str(sig?.fullName) || [u?.firstName, u?.lastName].filter(Boolean).join(" ") || str(u?.username) || "Fockis user";
    return {
      id: owner,
      firstName: str(u?.firstName) || fullName.split(" ")[0],
      fullName,
      email: str(sig?.email) || str(u?.email),
      organization: str(sig?.organization),
      signatureHtml: signatureHtml(sig, fullName),
      timezone: validZone(prefs.timezone || "UTC"),
      language: prefs.emailLanguage || "en",
    };
  }

  async log(owner: string, entityType: string, entityId: unknown, action: string, detail = "", contactId: unknown = null) {
    try {
      await this.activity.create({ owner: oid(owner), entityType, entityId: oid(entityId), action, detail: detail.slice(0, 500), contactId: oidOrNull(contactId) });
    } catch (e) {
      this.logger.warn(`Activity not recorded: ${String(e).slice(0, 120)}`);
    }
  }

  async notify(owner: string, title: string, message: string, link: string, entityId?: string) {
    try {
      await this.notifications.create({ recipientId: owner, type: "WORKSPACE", title, message, link, entityId, entityType: "personal_workspace" } as never);
    } catch (e) {
      this.logger.warn(`Notification not sent: ${String(e).slice(0, 120)}`);
    }
  }

  /** Public application URL (https://fockis.com in production) — see config/public-url.ts. */
  frontendUrl(): string {
    return publicAppUrl();
  }
}

/** Signature block. The sender name is not repeated when the signature already has it. */
export function signatureHtml(sig: Lean | null, fullName: string): string {
  if (!sig) return `<b>${escapeHtml(fullName)}</b>`;
  if (str(sig.text)) return escapeHtml(sig.text).replace(/\n/g, "<br/>");
  const lines = [
    `<b>${escapeHtml(sig.fullName || fullName)}</b>`,
    [sig.title, sig.organization].filter(Boolean).map(escapeHtml).join(", "),
    [sig.email, sig.phone].filter(Boolean).map(escapeHtml).join(" · "),
    sig.website && /^https?:\/\//i.test(sig.website) ? `<a href="${escapeHtml(sig.website)}">${escapeHtml(sig.website.replace(/^https?:\/\//, ""))}</a>` : "",
  ].filter(Boolean);
  return lines.join("<br/>");
}
