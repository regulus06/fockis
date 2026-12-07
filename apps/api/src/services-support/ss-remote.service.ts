import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Types, type Model } from "mongoose";

import { ageGroupOf } from "../age-assurance/age.rules";
import { SS } from "./ss.constants";
import { SS_MODELS, oid } from "./ss.schemas";
import { SsStore } from "./ss.store";

type Lean = Record<string, any>;

/* ============================================================== constants */

/** Permissions a technician can ask for; each one is approved separately. */
export const REMOTE_PERMISSIONS = ["screen_view", "remote_control", "diagnostics", "file_transfer", "clipboard", "app_troubleshooting", "recording"] as const;
export type RemotePermission = (typeof REMOTE_PERMISSIONS)[number];
export const REMOTE_PERMISSION_LABEL: Record<RemotePermission, string> = {
  screen_view: "View your screen",
  remote_control: "Use keyboard and mouse",
  diagnostics: "Run device diagnostics",
  file_transfer: "Transfer files (you approve each file)",
  clipboard: "Share the clipboard",
  app_troubleshooting: "Troubleshoot applications",
  recording: "Record the session",
};
/** Never offered: camera, microphone, passwords, unrestricted files, admin rights, unattended access. */

export const DEVICE_TYPES = ["desktop", "laptop", "tablet", "phone"] as const;
export const DEVICE_OS = ["windows", "macos", "linux", "chromeos", "android", "ios", "ipados", "other"] as const;
export const OS_LABEL: Record<string, string> = { windows: "Windows", macos: "macOS", linux: "Linux", chromeos: "ChromeOS", android: "Android", ios: "iPhone (iOS)", ipados: "iPad (iPadOS)", other: "Other" };
export const ASSIST_TYPES = ["screen_sharing", "remote_troubleshooting", "computer_security", "software_configuration", "network_troubleshooting", "other"] as const;
export const ASSIST_TYPE_LABEL: Record<string, string> = {
  screen_sharing: "Screen-sharing assistance",
  remote_troubleshooting: "Remote troubleshooting",
  computer_security: "Computer security assistance",
  software_configuration: "Software configuration",
  network_troubleshooting: "Network troubleshooting",
  other: "Other technical assistance",
};
export const COMM_METHODS = ["email", "phone", "fockis_messages", "video_meeting"] as const;
export const ACCOUNT_TYPES = ["individual", "business", "organization"] as const;
export const URGENCY = ["low", "normal", "high", "urgent"] as const;

/** Remote Assist app releases. None is published yet, so no download is offered anywhere. */
export const REMOTE_ASSIST_RELEASES: { os: string; version: string; releasedAt: string; sizeBytes: number; url: string; publisher: string; notes: string }[] = [];

/**
 * What each platform is planned to support once the app exists. Nothing is
 * available today; the website shows this as "Coming soon".
 */
export const PLATFORM_PLAN: { os: string; phase: number; planned: RemotePermission[]; note: string }[] = [
  { os: "windows", phase: 1, planned: ["screen_view", "remote_control", "diagnostics", "file_transfer", "clipboard", "app_troubleshooting"], note: "Windows 11 and supported Windows 10." },
  { os: "macos", phase: 2, planned: ["screen_view", "remote_control", "diagnostics", "clipboard", "app_troubleshooting"], note: "Needs Screen Recording and Accessibility permission from you." },
  { os: "linux", phase: 3, planned: ["screen_view", "remote_control", "diagnostics"], note: "Selected distributions; Wayland may limit control." },
  { os: "android", phase: 4, planned: ["screen_view", "app_troubleshooting"], note: "Screen sharing with your consent each time." },
  { os: "ios", phase: 5, planned: ["screen_view"], note: "Guided assistance and screen sharing only. Apple does not allow remote control." },
  { os: "ipados", phase: 5, planned: ["screen_view"], note: "Guided assistance and screen sharing only. Apple does not allow remote control." },
];

const MAX_DEVICES = 10;
const OPEN = ["pending", "info_requested"];

/** Customer-facing groups for Settings → Access Requests. */
export const ACCESS_GROUP: Record<string, string> = {
  pending: "pending",
  info_requested: "pending",
  approved: "approved",
  active: "active",
  completed: "completed",
  declined: "declined",
  reported: "declined",
  expired: "expired",
  revoked: "revoked",
};

const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly string[]).includes(String(v)) ? (String(v) as T) : fallback);

/* ============================================================== eligibility */

export type Eligibility = { eligible: boolean; reason: "" | "sign_in" | "adults_only" | "date_of_birth_needed" };

/** Remote assistance is for adult accounts for now (teen rules are not in place yet). */
export function remoteEligibility(user: Lean | null): Eligibility {
  if (!user) return { eligible: false, reason: "sign_in" };
  const group = ageGroupOf(user);
  if (group === "adult") return { eligible: true, reason: "" };
  if (group === "unknown") return { eligible: false, reason: "date_of_birth_needed" };
  return { eligible: false, reason: "adults_only" };
}

/**
 * Validates the remote-assistance part of a service request. The request
 * records the customer's acknowledgment; it never grants access.
 */
export function cleanRemoteAssist(b: Lean, device: Lean | null): Lean {
  const types = (Array.isArray(b?.assistTypes) ? b.assistTypes : String(b?.assistTypes ?? "").split(",")).map(String).filter((t: string) => (ASSIST_TYPES as readonly string[]).includes(t));
  if (!types.length) throw new BadRequestException("Choose the kind of help you need.");
  const ack = b?.authorizationAck === true || b?.authorizationAck === "true";
  if (!ack) throw new BadRequestException("Please confirm that you understand how remote access is authorized.");
  const deviceName = device ? device.name : str(b?.deviceName, 80);
  const deviceType = device ? device.type : pick(b?.deviceType, DEVICE_TYPES, "laptop");
  const os = device ? device.os : pick(b?.os, DEVICE_OS, "other");
  if (!deviceName) throw new BadRequestException("Enter a name for the device that needs help.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.preferredDate ?? "")) ? String(b.preferredDate) : "";
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b?.preferredTime ?? "")) ? String(b.preferredTime) : "";
  return {
    assistTypes: [...new Set(types)].slice(0, 6),
    accountType: pick(b?.accountType, ACCOUNT_TYPES, "individual"),
    deviceId: device ? device._id : null,
    deviceName,
    deviceType,
    os,
    osVersion: device ? device.osVersion ?? "" : str(b?.osVersion, 40),
    urgency: pick(b?.urgency, URGENCY, "normal"),
    preferredDate: date,
    preferredTime: time,
    timeZone: str(b?.timeZone, 60),
    communication: pick(b?.communication, COMM_METHODS, "email"),
    authorizationAck: true,
    acknowledgedAt: new Date(),
    // Access is only ever given later, by approving a specific request.
    accessGranted: false,
  };
}

/* ============================================================== service */

/**
 * Customer side of Fockis Remote Assist: devices and access requests. Every
 * method works on the caller's own records only.
 */
@Injectable()
export class SsRemoteService {
  constructor(private readonly s: SsStore) {}

  private get devicesModel(): Model<any> {
    const m = this.s.model(SS_MODELS.remoteDevice);
    if (!m) throw new NotFoundException("Remote Assist is not available.");
    return m;
  }

  private get accessModel(): Model<any> {
    const m = this.s.model(SS_MODELS.remoteAccess);
    if (!m) throw new NotFoundException("Remote Assist is not available.");
    return m;
  }

  private uid(userId: string | null) {
    const id = oid(userId);
    if (!id) throw new ForbiddenException("Sign in to continue.");
    return id;
  }

  async user(userId: string | null): Promise<Lean | null> {
    const User = this.s.model("User");
    const id = oid(userId);
    if (!User || !id) return null;
    return (await User.findById(id).select("birthDate countryCode firstName lastName email").lean().exec()) as Lean | null;
  }

  /** What the Help & Support page and the Remote Assist card need. */
  async info(userId: string | null) {
    const user = await this.user(userId);
    const eligibility = remoteEligibility(user);
    let counts = { devices: 0, pendingRequests: 0, activeSessions: 0 };
    if (user) {
      const uid = user._id;
      const [devices, pending, active] = await Promise.all([
        this.devicesModel.countDocuments({ userId: uid, removedAt: null }),
        this.accessModel.countDocuments({ customerId: uid, status: { $in: OPEN }, expiresAt: { $gt: new Date() } }),
        this.accessModel.countDocuments({ customerId: uid, status: "active" }),
      ]);
      counts = { devices: Number(devices), pendingRequests: Number(pending), activeSessions: Number(active) };
    }
    return {
      appReleased: REMOTE_ASSIST_RELEASES.length > 0,
      releases: REMOTE_ASSIST_RELEASES,
      platforms: PLATFORM_PLAN.map((p) => ({ os: p.os, label: OS_LABEL[p.os], phase: p.phase, status: REMOTE_ASSIST_RELEASES.some((r) => r.os === p.os) ? "available" : "coming_soon", planned: p.planned, note: p.note })),
      eligibility,
      counts,
      options: {
        deviceTypes: DEVICE_TYPES,
        os: DEVICE_OS.map((v) => ({ value: v, label: OS_LABEL[v] })),
        assistTypes: ASSIST_TYPES.map((v) => ({ value: v, label: ASSIST_TYPE_LABEL[v] })),
        communication: COMM_METHODS,
        permissions: REMOTE_PERMISSIONS.map((v) => ({ value: v, label: REMOTE_PERMISSION_LABEL[v] })),
      },
    };
  }

  /* --------------------------------------------------------------- devices */

  private deviceView(d: Lean, active: Set<string>) {
    return {
      id: String(d._id),
      name: d.name,
      type: d.type,
      os: d.os,
      osLabel: OS_LABEL[d.os] ?? d.os,
      osVersion: d.osVersion ?? "",
      appVersion: d.appVersion || "",
      registeredAt: d.createdAt,
      lastConnectedAt: d.lastConnectedAt ?? null,
      // Only the Remote Assist app can make a device reachable; it isn't released.
      connection: d.appVersion ? (d.lastConnectedAt ? "offline" : "never_connected") : "app_not_installed",
      activeSession: active.has(String(d._id)),
    };
  }

  async devices(userId: string | null) {
    const uid = this.uid(userId);
    const rows = (await this.devicesModel.find({ userId: uid, removedAt: null }).sort({ createdAt: -1 }).limit(MAX_DEVICES).lean().exec()) as Lean[];
    const active = (await this.accessModel.find({ customerId: uid, status: "active" }).select("deviceId").lean().exec()) as Lean[];
    const set = new Set(active.map((a) => String(a.deviceId)));
    return { items: rows.map((d) => this.deviceView(d, set)), max: MAX_DEVICES };
  }

  private cleanDevice(b: Lean) {
    const name = str(b?.name, 60);
    if (name.length < 2) throw new BadRequestException("Give the device a name (for example \"Office laptop\").");
    return {
      name,
      type: pick(b?.type, DEVICE_TYPES, "laptop"),
      os: pick(b?.os, DEVICE_OS, "other"),
      osVersion: str(b?.osVersion, 40),
    };
  }

  async registerDevice(userId: string | null, b: Lean) {
    const uid = this.uid(userId);
    const clean = this.cleanDevice(b);
    const count = Number(await this.devicesModel.countDocuments({ userId: uid, removedAt: null }));
    if (count >= MAX_DEVICES) throw new ConflictException(`You can register up to ${MAX_DEVICES} devices. Remove one first.`);
    await this.devicesModel.create({ userId: uid, ...clean, appVersion: "", lastConnectedAt: null, removedAt: null });
    await this.audit(String(uid), "remote.device_registered", null, `${clean.type}/${clean.os}`);
    return this.devices(userId);
  }

  private async ownDevice(uid: Types.ObjectId, id: string) {
    const d = (await this.devicesModel.findOne({ _id: oid(id), userId: uid, removedAt: null }).lean().exec()) as Lean | null;
    if (!d) throw new NotFoundException("That device was not found.");
    return d;
  }

  async renameDevice(userId: string | null, id: string, b: Lean) {
    const uid = this.uid(userId);
    await this.ownDevice(uid, id);
    const name = this.cleanDevice({ ...b, name: b?.name }).name;
    await this.devicesModel.updateOne({ _id: oid(id), userId: uid }, { $set: { name } }).exec();
    return this.devices(userId);
  }

  /** Removing a device also revokes every open or approved request for it. */
  async removeDevice(userId: string | null, id: string) {
    const uid = this.uid(userId);
    const d = await this.ownDevice(uid, id);
    const now = new Date();
    await this.devicesModel.updateOne({ _id: d._id, userId: uid }, { $set: { removedAt: now } }).exec();
    const open = (await this.accessModel.find({ customerId: uid, deviceId: d._id, status: { $in: [...OPEN, "approved", "active"] } }).select("_id").lean().exec()) as Lean[];
    for (const r of open) {
      await this.accessModel.updateOne({ _id: r._id }, { $set: { status: "revoked", decidedAt: now }, $push: { history: { at: now, by: "customer", action: "revoked", note: "Device removed" } } }).exec();
    }
    await this.audit(String(uid), "remote.device_removed", null, `${open.length} request(s) revoked`);
    return this.devices(userId);
  }

  /* ------------------------------------------------------- access requests */

  async accessRequests(userId: string | null) {
    const uid = this.uid(userId);
    await this.expireDue(uid);
    const rows = (await this.accessModel.find({ customerId: uid }).sort({ createdAt: -1 }).limit(100).lean().exec()) as Lean[];
    const techIds = [...new Set(rows.map((r) => String(r.technicianId)))];
    const deviceIds = [...new Set(rows.map((r) => String(r.deviceId)))];
    const User = this.s.model("User");
    const techs = User && techIds.length ? ((await User.find({ _id: { $in: techIds.map((x) => new Types.ObjectId(x)) } }).select("firstName lastName username role isActive mfaEnabled").lean().exec()) as Lean[]) : [];
    const devices = deviceIds.length ? ((await this.devicesModel.find({ _id: { $in: deviceIds.map((x) => new Types.ObjectId(x)) } }).select("name os removedAt").lean().exec()) as Lean[]) : [];
    const staff = new Set(await this.s.staffWith(SS.VIEW));
    const tById = new Map(techs.map((t) => [String(t._id), t]));
    const dById = new Map(devices.map((d) => [String(d._id), d]));
    const items = rows.map((r) => {
      const t = tById.get(String(r.technicianId));
      const d = dById.get(String(r.deviceId));
      return {
        id: String(r._id),
        reference: r.reference,
        group: ACCESS_GROUP[r.status] ?? "pending",
        status: r.status,
        technician: {
          name: t ? [t.firstName, t.lastName].filter(Boolean).join(" ") || t.username || "Fockis technician" : "Fockis technician",
          role: t?.role ? String(t.role).replace(/_/g, " ") : "Support team",
          // Verified = an active Fockis support-team member with two-factor sign-in on.
          verified: Boolean(t && t.isActive !== false && staff.has(String(t._id)) && t.mfaEnabled),
        },
        caseId: String(r.caseId),
        caseReference: r.caseReference,
        device: d ? { id: String(d._id), name: d.name, osLabel: OS_LABEL[d.os] ?? d.os, removed: Boolean(d.removedAt) } : null,
        serviceCategory: r.serviceCategory ?? "",
        reason: r.reason,
        permissions: (r.permissions ?? []).map((p: string) => ({ value: p, label: REMOTE_PERMISSION_LABEL[p as RemotePermission] ?? p })),
        approvedPermissions: r.approvedPermissions ?? [],
        durationMinutes: r.durationMinutes,
        expiresAt: r.expiresAt,
        agreementVersion: r.agreementVersion ?? "",
        decidedAt: r.decidedAt ?? null,
        createdAt: r.createdAt,
      };
    });
    const counts: Record<string, number> = { pending: 0, approved: 0, active: 0, completed: 0, declined: 0, expired: 0, revoked: 0 };
    for (const i of items) counts[i.group] = (counts[i.group] ?? 0) + 1;
    return { items, counts };
  }

  /** Requests past their expiry can never be approved or used. */
  async expireDue(customerId?: Types.ObjectId, now = new Date()) {
    const filter: Lean = { status: { $in: [...OPEN, "approved"] }, expiresAt: { $lte: now } };
    if (customerId) filter.customerId = customerId;
    const due = (await this.accessModel.find(filter).select("_id").limit(200).lean().exec()) as Lean[];
    for (const r of due) {
      await this.accessModel.updateOne({ _id: r._id, status: { $in: [...OPEN, "approved"] } }, { $set: { status: "expired" }, $push: { history: { at: now, by: "system", action: "expired" } } }).exec();
    }
    return due.length;
  }

  /**
   * The customer's decision on one request. Approval covers only the listed
   * request, only the permissions ticked (always including screen viewing)
   * and only until it expires.
   */
  async decide(userId: string | null, id: string, action: string, b: Lean) {
    const uid = this.uid(userId);
    await this.expireDue(uid);
    const r = (await this.accessModel.findOne({ _id: oid(id), customerId: uid }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("That request was not found.");
    const now = new Date();
    const note = str(b?.message, 1000);
    const push = (act: string, extra: Lean = {}) => ({ at: now, by: "customer", action: act, ...extra });

    if (action === "revoke") {
      if (!["approved", "active"].includes(r.status)) throw new ConflictException("Only an approved request can be revoked.");
      await this.accessModel.updateOne({ _id: r._id, status: r.status }, { $set: { status: "revoked", decidedAt: now }, $push: { history: push("revoked") } }).exec();
      await this.afterDecision(r, "revoked", note);
      return this.accessRequests(userId);
    }

    if (!OPEN.includes(r.status)) throw new ConflictException(r.status === "expired" ? "This request has expired." : "This request has already been answered.");

    if (action === "approve") {
      const user = await this.user(String(uid));
      const elig = remoteEligibility(user);
      if (!elig.eligible) throw new ForbiddenException("Remote assistance is only available for adult accounts right now.");
      const device = (await this.devicesModel.findOne({ _id: r.deviceId, userId: uid, removedAt: null }).lean().exec()) as Lean | null;
      if (!device) throw new ConflictException("The device for this request was removed.");
      const asked = new Set<string>(r.permissions ?? []);
      const chosen = (Array.isArray(b?.permissions) ? b.permissions : []).map(String).filter((p: string) => asked.has(p));
      if (!chosen.includes("screen_view")) throw new BadRequestException("Screen viewing must be allowed for remote assistance.");
      const approved = [...new Set(chosen)];
      const res = await this.accessModel
        .updateOne({ _id: r._id, status: { $in: OPEN }, expiresAt: { $gt: now } }, { $set: { status: "approved", approvedPermissions: approved, decidedAt: now, customerMessage: note }, $push: { history: push("approved", { permissions: approved }) } })
        .exec();
      if (!(res.matchedCount ?? res.modifiedCount)) throw new ConflictException("This request can no longer be approved.");
      await this.afterDecision(r, "approved", note);
    } else if (action === "decline" || action === "report") {
      const status = action === "decline" ? "declined" : "reported";
      await this.accessModel.updateOne({ _id: r._id, status: { $in: OPEN } }, { $set: { status, decidedAt: now, customerMessage: note }, $push: { history: push(status) } }).exec();
      await this.afterDecision(r, status, note);
    } else if (action === "request_info") {
      if (note.length < 5) throw new BadRequestException("Write what you would like to know.");
      await this.accessModel.updateOne({ _id: r._id, status: { $in: OPEN } }, { $set: { status: "info_requested", customerMessage: note }, $push: { history: push("info_requested", { note }) } }).exec();
      await this.afterDecision(r, "info_requested", note);
    } else {
      throw new BadRequestException("Unknown action.");
    }
    return this.accessRequests(userId);
  }

  private async afterDecision(r: Lean, outcome: string, note: string) {
    const titles: Record<string, string> = {
      approved: "Remote access approved",
      declined: "Remote access declined",
      reported: "Remote access request reported",
      info_requested: "Customer asked for more information",
      revoked: "Remote access revoked",
    };
    const to = [String(r.technicianId)];
    if (outcome === "reported") to.push(...(await this.s.superAdmins()));
    await this.s.notify(to, { title: `${titles[outcome] ?? outcome}: ${r.reference}`, message: note ? note.slice(0, 200) : `Request ${r.caseReference}`, link: `/admin/services-support/cases/${String(r.caseId)}`, entityId: String(r.caseId) });
    await this.audit(String(r.customerId), `remote.access_${outcome}`, r, note ? "with message" : "");
  }

  private async audit(actor: string, action: string, r: Lean | null, details: string) {
    const Audit = this.s.model("AuditLog");
    if (!Audit) return;
    try {
      await Audit.create({ userId: actor, action: `services_support.${action}`, module: "services_support", targetId: r ? String(r._id) : undefined, metadata: { reference: r?.reference ?? null, caseReference: r?.caseReference ?? null, details: details.slice(0, 300) } });
    } catch {
      /* never blocks the action */
    }
  }
}
