import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { createHash, randomUUID } from "crypto";
import { Model, Schema, Types } from "mongoose";

import { actorId, hasPermission, isSuperAdmin, type Actor } from "../../reports/utils/actor";
import { CloudStorageService } from "../../uploads/cloud-storage.service";

/* ============================================================================
   FOCKIS DELIVERY — FACE PHOTOS FOR SECURITY
   A live photo of the customer when ordering and of the courier when
   accepting, picking up and delivering. Private storage only; staff open a
   photo through a 15-minute link with "map.delivery.identity.view", and every
   view is recorded. Photos are deleted automatically after the retention
   period that Fockis admins set (unless held for an investigation).
   Fockis does not compare faces automatically: staff compare by eye.
============================================================================ */

export const IDENTITY_VIEW = "map.delivery.identity.view";
const DELIVERY_VIEW = "map.delivery.view";
const DELIVERY_MANAGE = "map.delivery.manage";

export const FACE_STEPS = ["order", "accept", "pickup", "deliver"] as const;
export type FaceStep = (typeof FACE_STEPS)[number];
export const FACE_STEP_LABEL: Record<FaceStep, string> = { order: "Customer — placing the order", accept: "Courier — accepting the job", pickup: "Courier — picking up", deliver: "Courier — delivering" };
const COURIER_STEPS: FaceStep[] = ["accept", "pickup", "deliver"];

export const FACE_CONSENT_VERSION = "2026-12-01";
export const FACE_CONSENT_TEXT =
  "For the safety of customers and couriers, Fockis Delivery takes a photo of your face with your camera when you place an order (customers) and when you accept, pick up and deliver a package (couriers). " +
  "The photos are stored privately. They are never shown to the other person or published. Only authorised Fockis staff can open them, to investigate a problem, and every view is recorded. " +
  "Photos are deleted automatically after the retention period set by Fockis, unless they are needed for an open investigation. Fockis does not use them for automatic face recognition. " +
  "If you don't agree, you can't use Fockis Delivery.";

const MAX_BYTES = 8 * 1024 * 1024;
/** The in-app camera produces JPEG only. */
const TYPES: Record<string, string> = { "image/jpeg": ".jpg" };
/** The camera must be opened in the app (server challenge) no more than this long before the photo arrives. */
const CHALLENGE_MS = 2 * 60_000;
const MAX_CHALLENGES_PER_HOUR = 40;
/** A photo must be used within this time of being taken. */
const FRESH_MS = 15 * 60_000;
/** Unused photos are deleted after this time. */
const UNUSED_MS = 60 * 60_000;
export const RETENTION_MIN = 7;
export const RETENTION_MAX = 730;

export const DEFAULT_FACE_SETTINGS = { enabled: true, customerOnOrder: true, courierSteps: [...COURIER_STEPS] as FaceStep[], retentionDays: 90 };

type Lean = Record<string, any>;
type Upload = { buffer: Buffer; mimetype: string; size: number; originalname?: string };
const oid = (v: unknown) => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

function isJpeg(buf: Buffer) {
  return buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

/**
 * Photos saved by a phone's camera app carry EXIF data (camera, date taken).
 * The Fockis camera draws the live video on a canvas, which never writes EXIF,
 * so a JPEG with EXIF came from the gallery or another app.
 */
export function hasExif(buf: Buffer) {
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return false;
    const marker = buf[i + 1];
    if (marker === 0xd9 || marker === 0xda) return false; // end of image / start of picture data
    const len = buf.readUInt16BE(i + 2);
    if (marker === 0xe1 && buf.subarray(i + 4, i + 10).toString("latin1") === "Exif\0\0") return true;
    i += 2 + len;
  }
  return false;
}

export const IDENTITY_MODELS = { settings: "DeliverySettings", photo: "DeliveryFacePhoto", consent: "DeliveryFaceConsent", challenge: "DeliveryFaceChallenge" } as const;

const SettingsSchema = new Schema(
  {
    _id: { type: String },
    face: {
      enabled: { type: Boolean, default: true },
      customerOnOrder: { type: Boolean, default: true },
      courierSteps: { type: [String], default: COURIER_STEPS },
      retentionDays: { type: Number, default: 90 },
    },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
    history: { type: [{ by: Schema.Types.ObjectId, at: Date, note: String, _id: false }], default: [] },
  },
  { collection: "delivery_settings", timestamps: true },
);

const PhotoSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, enum: ["customer", "courier"], required: true },
    step: { type: String, enum: FACE_STEPS, required: true },
    file: { key: { type: String, default: null }, mimeType: String, size: Number },
    /** SHA-256 of the image: the same picture can't be sent twice. */
    hash: { type: String, default: null, index: true },
    takenAt: { type: Date, required: true, index: true },
    orderId: { type: Schema.Types.ObjectId, default: null, index: true },
    usedAt: { type: Date, default: null },
    hold: { on: { type: Boolean, default: false }, note: { type: String, default: "" }, by: { type: Schema.Types.ObjectId, default: null }, at: { type: Date, default: null } },
    views: { type: [{ by: Schema.Types.ObjectId, at: Date, _id: false }], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { collection: "delivery_face_photos" },
);

const ConsentSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    version: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
  },
  { collection: "delivery_face_consents" },
);
ConsentSchema.index({ userId: 1, version: 1 }, { unique: true });

const ChallengeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    step: { type: String, enum: FACE_STEPS, required: true },
    createdAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { collection: "delivery_face_challenges" },
);
// Old camera sessions disappear on their own after a day.
ChallengeSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 });

export const IDENTITY_SCHEMAS = [
  { name: IDENTITY_MODELS.settings, schema: SettingsSchema },
  { name: IDENTITY_MODELS.photo, schema: PhotoSchema },
  { name: IDENTITY_MODELS.consent, schema: ConsentSchema },
  { name: IDENTITY_MODELS.challenge, schema: ChallengeSchema },
];

@Injectable()
export class DeliveryIdentityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryIdentityService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectModel(IDENTITY_MODELS.settings) readonly settingsModel: Model<any>,
    @InjectModel(IDENTITY_MODELS.photo) readonly photos: Model<any>,
    @InjectModel(IDENTITY_MODELS.consent) readonly consents: Model<any>,
    @InjectModel(IDENTITY_MODELS.challenge) readonly challenges: Model<any>,
    @Optional() private readonly storage?: CloudStorageService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.cleanup().catch((e) => this.logger.warn(`Face photo cleanup failed: ${String(e)}`)), 60 * 60_000);
    this.timer.unref?.();
    setTimeout(() => void this.cleanup().catch(() => undefined), 30_000).unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private can(a: Actor | null, ...perms: string[]) {
    return Boolean(a) && (isSuperAdmin(a!) || perms.some((p) => hasPermission(a!, p)));
  }
  private need(a: Actor | null, ...perms: string[]) {
    if (!this.can(a, ...perms)) throw new ForbiddenException("You don't have access to this.");
    return actorId(a!);
  }

  /* ============================================================ settings */

  async settings() {
    const doc = (await this.settingsModel.findOne({ _id: "face" }).lean().exec()) as Lean | null;
    const f = doc?.face ?? {};
    return {
      enabled: f.enabled ?? DEFAULT_FACE_SETTINGS.enabled,
      customerOnOrder: f.customerOnOrder ?? DEFAULT_FACE_SETTINGS.customerOnOrder,
      courierSteps: ((f.courierSteps ?? DEFAULT_FACE_SETTINGS.courierSteps) as string[]).filter((s): s is FaceStep => COURIER_STEPS.includes(s as FaceStep)),
      retentionDays: Number(f.retentionDays ?? DEFAULT_FACE_SETTINGS.retentionDays),
      updatedAt: iso(doc?.updatedAt),
    };
  }

  async required(step: FaceStep) {
    const s = await this.settings();
    if (!s.enabled) return false;
    return step === "order" ? s.customerOnOrder : s.courierSteps.includes(step);
  }

  async adminSettings(a: Actor | null) {
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE, IDENTITY_VIEW);
    const [s, stored, held] = await Promise.all([
      this.settings(),
      this.photos.countDocuments({ deletedAt: null, usedAt: { $ne: null } }),
      this.photos.countDocuments({ deletedAt: null, "hold.on": true }),
    ]);
    return {
      ...s,
      limits: { min: RETENTION_MIN, max: RETENTION_MAX },
      steps: FACE_STEPS.map((k) => ({ value: k, label: FACE_STEP_LABEL[k] })),
      stored: Number(stored),
      held: Number(held),
      consentVersion: FACE_CONSENT_VERSION,
      consentText: FACE_CONSENT_TEXT,
      canManage: this.can(a, DELIVERY_MANAGE),
    };
  }

  /** Fockis admins (map.delivery.manage) set the rules and the retention period. */
  async saveSettings(a: Actor | null, body: Lean) {
    const me = this.need(a, DELIVERY_MANAGE);
    const days = Number(body?.retentionDays);
    if (!Number.isInteger(days) || days < RETENTION_MIN || days > RETENTION_MAX) throw new BadRequestException(`Keep photos between ${RETENTION_MIN} and ${RETENTION_MAX} days.`);
    const steps = (Array.isArray(body?.courierSteps) ? body.courierSteps : []).filter((s: string) => COURIER_STEPS.includes(s as FaceStep));
    const face = { enabled: body?.enabled === true, customerOnOrder: body?.customerOnOrder === true, courierSteps: [...new Set(steps)], retentionDays: days };
    const note = `enabled=${face.enabled} customer=${face.customerOnOrder} courier=${face.courierSteps.join("/") || "none"} days=${days}`;
    await this.settingsModel
      .findOneAndUpdate({ _id: "face" }, { $set: { face, updatedBy: oid(me) }, $push: { history: { by: oid(me), at: new Date(), note } } }, { upsert: true, new: true })
      .exec();
    return this.adminSettings(a);
  }

  /* ============================================================== people */

  async status(userId: string) {
    const uid = oid(userId);
    const s = await this.settings();
    const consented = uid ? Boolean(await this.consents.countDocuments({ userId: uid, version: FACE_CONSENT_VERSION })) : false;
    return {
      enabled: s.enabled,
      required: { order: s.enabled && s.customerOnOrder, accept: s.enabled && s.courierSteps.includes("accept"), pickup: s.enabled && s.courierSteps.includes("pickup"), deliver: s.enabled && s.courierSteps.includes("deliver") },
      retentionDays: s.retentionDays,
      consented,
      consentVersion: FACE_CONSENT_VERSION,
      consentText: FACE_CONSENT_TEXT,
    };
  }

  async consent(userId: string, version: string) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    if (version !== FACE_CONSENT_VERSION) throw new BadRequestException("This notice was updated. Read it again.");
    if (!(await this.consents.countDocuments({ userId: uid, version }))) {
      await this.consents.create({ userId: uid, version, acceptedAt: new Date() }).catch((e: any) => {
        if (e?.code !== 11000) throw e; // accepted twice at the same moment
      });
    }
    return this.status(userId);
  }

  /** The app opened the camera: the photo must follow within 2 minutes. */
  async start(userId: string, step: string, now = new Date()) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    if (!(FACE_STEPS as readonly string[]).includes(step)) throw new BadRequestException("Unknown step.");
    if (!(await this.consents.countDocuments({ userId: uid, version: FACE_CONSENT_VERSION }))) throw new ForbiddenException("Accept the photo notice first.");
    const recent = await this.challenges.countDocuments({ userId: uid, createdAt: { $gte: new Date(now.getTime() - 60 * 60_000) } });
    if (Number(recent) >= MAX_CHALLENGES_PER_HOUR) throw new BadRequestException("Too many attempts. Try again in a while.");
    const doc = await this.challenges.create({ userId: uid, step, createdAt: now });
    return { challengeId: String(doc._id), expiresAt: iso(new Date(now.getTime() + CHALLENGE_MS)) };
  }

  /**
   * Stores a live photo for one step. Refuses gallery pictures and old
   * photos: JPEG from the in-app camera only, no EXIF, taken within 2 minutes
   * of opening the camera, never sent before. It has to be used within 15 minutes.
   */
  async capture(userId: string, step: string, challengeId: unknown, file: Upload | undefined, now = new Date()) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    if (!(FACE_STEPS as readonly string[]).includes(step)) throw new BadRequestException("Unknown step.");
    if (!(await this.consents.countDocuments({ userId: uid, version: FACE_CONSENT_VERSION }))) throw new ForbiddenException("Accept the photo notice first.");
    if (!file?.buffer?.length || !TYPES[file.mimetype] || !isJpeg(file.buffer)) throw new BadRequestException("Take the photo with the camera in Fockis. Photos from the gallery aren't accepted.");
    if (file.size > MAX_BYTES) throw new BadRequestException("The photo is too large (8 MB maximum).");
    if (hasExif(file.buffer)) throw new BadRequestException("This photo comes from the gallery or another app. Take a new photo with the camera in Fockis.");
    const hash = createHash("sha256").update(file.buffer).digest("hex");
    if (await this.photos.countDocuments({ hash })) throw new BadRequestException("This photo was already used. Take a new one.");
    const c = await this.challenges
      .updateOne({ _id: oid(challengeId), userId: uid, step, usedAt: null, createdAt: { $gte: new Date(now.getTime() - CHALLENGE_MS) } }, { $set: { usedAt: now } })
      .exec();
    if (!c.modifiedCount) throw new BadRequestException("The camera was opened too long ago. Open it again and take a new photo.");
    if (!this.storage) throw new BadRequestException("Photo storage isn't available right now.");
    const key = `delivery/faces/${String(uid)}/${randomUUID()}${TYPES[file.mimetype]}`;
    await this.storage.uploadBuffer(file.buffer, key, file.mimetype);
    const doc = await this.photos.create({ userId: uid, role: step === "order" ? "customer" : "courier", step, file: { key, mimeType: file.mimetype, size: file.size }, hash, takenAt: now });
    return { photoId: String(doc._id), step, expiresAt: iso(new Date(now.getTime() + FRESH_MS)) };
  }

  /**
   * Claims the person's fresh, unused photo for a step. Throws when a photo
   * is required and missing. Returns null when the step needs no photo.
   */
  async claim(userId: string, step: FaceStep, photoId: unknown, now = new Date()): Promise<string | null> {
    if (!(await this.required(step))) return null;
    const uid = oid(userId);
    const _id = oid(photoId);
    if (!uid || !_id) throw new BadRequestException("Take a photo of your face to continue.");
    const r = await this.photos
      .updateOne({ _id, userId: uid, step, usedAt: null, deletedAt: null, takenAt: { $gte: new Date(now.getTime() - FRESH_MS) } }, { $set: { usedAt: now } })
      .exec();
    if (!r.modifiedCount) throw new BadRequestException("Your face photo expired or was already used. Take a new one.");
    return String(_id);
  }

  async link(photoId: string | null, orderId: unknown) {
    if (!photoId) return;
    await this.photos.updateOne({ _id: oid(photoId) }, { $set: { orderId: oid(orderId) } }).exec();
  }

  /** The action failed after the photo was claimed: the person can use it again. */
  async release(photoId: string | null) {
    if (!photoId) return;
    await this.photos.updateOne({ _id: oid(photoId), orderId: null }, { $set: { usedAt: null } }).exec();
  }

  /* =============================================================== staff */

  async forOrder(a: Actor | null, orderId: string) {
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE, IDENTITY_VIEW);
    const s = await this.settings();
    const rows = (await this.photos.find({ orderId: oid(orderId) }).sort({ takenAt: 1 }).lean().exec()) as Lean[];
    return {
      canView: this.can(a, IDENTITY_VIEW),
      retentionDays: s.retentionDays,
      items: rows.map((p) => ({
        id: String(p._id),
        role: p.role,
        step: p.step,
        stepLabel: FACE_STEP_LABEL[p.step as FaceStep] ?? p.step,
        takenAt: iso(p.takenAt),
        deleted: Boolean(p.deletedAt),
        deletedAt: iso(p.deletedAt),
        deletesAt: p.deletedAt || p.hold?.on ? null : iso(new Date(new Date(p.takenAt).getTime() + s.retentionDays * 86_400_000)),
        held: Boolean(p.hold?.on),
        holdNote: p.hold?.on ? p.hold.note : "",
        views: (p.views ?? []).length,
      })),
    };
  }

  /** 15-minute private link; the view is recorded. */
  async open(a: Actor | null, orderId: string, photoId: string, now = new Date()) {
    const me = this.need(a, IDENTITY_VIEW);
    const p = (await this.photos.findOne({ _id: oid(photoId), orderId: oid(orderId) }).lean().exec()) as Lean | null;
    if (!p || p.deletedAt || !p.file?.key) throw new NotFoundException("This photo was deleted or doesn't exist.");
    if (!this.storage) throw new NotFoundException("Photo storage isn't available right now.");
    await this.photos.updateOne({ _id: p._id }, { $push: { views: { by: oid(me), at: now } } }).exec();
    const url = await this.storage.getSignedUrl(p.file.key, { expiresInSeconds: 15 * 60, responseDisposition: `inline; filename="face${TYPES[p.file.mimeType] ?? ".jpg"}"` });
    return { url };
  }

  /** Keep a photo past the retention period for an investigation, or release it. */
  async hold(a: Actor | null, orderId: string, photoId: string, body: Lean) {
    const me = this.need(a, IDENTITY_VIEW);
    const on = body?.hold === true;
    const note = clean(body?.note, 300);
    if (on && note.length < 3) throw new BadRequestException("Say why this photo must be kept.");
    const r = await this.photos
      .updateOne({ _id: oid(photoId), orderId: oid(orderId), deletedAt: null }, { $set: { hold: { on, note: on ? note : "", by: oid(me), at: new Date() } } })
      .exec();
    if (!r.matchedCount) throw new NotFoundException("This photo was deleted or doesn't exist.");
    return this.forOrder(a, orderId);
  }

  /* ============================================================ retention */

  /** Deletes photos past the retention period (unless held) and photos never used. */
  async cleanup(now = new Date()) {
    const s = await this.settings();
    const old = new Date(now.getTime() - s.retentionDays * 86_400_000);
    const unused = new Date(now.getTime() - UNUSED_MS);
    const rows = (await this.photos
      .find({ deletedAt: null, "hold.on": { $ne: true }, $or: [{ takenAt: { $lt: old } }, { usedAt: null, takenAt: { $lt: unused } }] })
      .limit(500)
      .lean()
      .exec()) as Lean[];
    let deleted = 0;
    for (const p of rows) {
      if (p.file?.key && this.storage) await this.storage.deleteObject(p.file.key);
      const r = await this.photos.updateOne({ _id: p._id, deletedAt: null, "hold.on": { $ne: true } }, { $set: { deletedAt: now, "file.key": null } }).exec();
      deleted += Number(r.modifiedCount);
    }
    if (deleted) this.logger.log(`Deleted ${deleted} delivery face photo(s).`);
    return { deleted };
  }
}
