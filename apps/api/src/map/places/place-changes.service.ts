import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Schema, Types } from "mongoose";

import { NotificationsService } from "../../notifications/notifications.service";
import { actorId, type Actor } from "../../reports/utils/actor";
import { MapCounter } from "./place.schemas";
import { PUBLIC_PLACE_CATEGORIES, PublicPlace, PublicPlaceDocument } from "./public-place.schema";
import { cleanWebsite, PublicPlacesService } from "./public-places.service";

/* ============================================================================
   CHANGE REQUESTS FOR APPROVED PLACES
   Once a place is on the map, the person who added it can't change it (or
   move it) directly. They send a change request; map staff mark it received,
   work on it, then apply or decline it. The person follows each step in
   "Places I added" and gets a notification at every step.
   Staff (map.addresses.verify) can also correct an approved place directly;
   every change is recorded with the old and new values.
============================================================================ */

export const CHANGE_STATUSES = ["submitted", "received", "in_progress", "applied", "declined", "cancelled"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export const CHANGE_STATUS_LABEL: Record<ChangeStatus, string> = {
  submitted: "Sent",
  received: "Received by Fockis",
  in_progress: "In progress",
  applied: "Done — the map was updated",
  declined: "Declined",
  cancelled: "Cancelled",
};
const OPEN: ChangeStatus[] = ["submitted", "received", "in_progress"];
const FIELDS = ["name", "category", "description", "phone", "website", "openingHours", "addressText", "department", "commune", "neighborhood", "latitude", "longitude"] as const;
type Field = (typeof FIELDS)[number];
export const FIELD_LABEL: Record<Field, string> = {
  name: "Name",
  category: "Category",
  description: "Description",
  phone: "Phone",
  website: "Website",
  openingHours: "Opening hours",
  addressText: "Address",
  department: "Department / state",
  commune: "Commune / city",
  neighborhood: "Neighbourhood",
  latitude: "Location",
  longitude: "Location",
};
const MAX: Partial<Record<Field, number>> = { name: 100, description: 600, phone: 40, website: 200, openingHours: 200, addressText: 200, department: 80, commune: 80, neighborhood: 80 };
const MAX_OPEN_PER_USER = 10;
const VERIFY = "map.addresses.verify";

type Lean = Record<string, any>;
const oid = (v: unknown) => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

export const CHANGE_REQUEST_MODEL = "MapPlaceChangeRequest";
export const ChangeRequestSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    placeId: { type: Schema.Types.ObjectId, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    kind: { type: String, enum: ["change", "remove"], default: "change" },
    changes: { type: Schema.Types.Mixed, default: {} },
    message: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: CHANGE_STATUSES, default: "submitted", index: true },
    staffNote: { type: String, default: "", maxlength: 500 },
    applied: { type: Schema.Types.Mixed, default: null },
    history: { type: [{ status: String, by: Schema.Types.ObjectId, role: String, note: String, at: Date, _id: false }], default: [] },
  },
  { collection: "map_place_change_requests", timestamps: true },
);

/** Validates a set of proposed values; returns only fields that are allowed and well formed. */
export function cleanChanges(input: Lean): Partial<Record<Field, unknown>> {
  const out: Partial<Record<Field, unknown>> = {};
  for (const f of FIELDS) {
    if (input?.[f] === undefined) continue;
    if (f === "latitude" || f === "longitude") {
      const n = Number(input[f]);
      if (!Number.isFinite(n) || Math.abs(n) > (f === "latitude" ? 90 : 180)) throw new BadRequestException("The new location isn't valid.");
      out[f] = Number(n.toFixed(7));
    } else if (f === "category") {
      if (!(PUBLIC_PLACE_CATEGORIES as readonly string[]).includes(input[f])) throw new BadRequestException("Choose a valid category.");
      out[f] = input[f];
    } else if (f === "website") {
      out[f] = cleanWebsite(input[f]);
    } else {
      out[f] = clean(input[f], MAX[f] ?? 200);
    }
  }
  if (out.name !== undefined && String(out.name).length < 2) throw new BadRequestException("The name is too short.");
  if ((out.latitude === undefined) !== (out.longitude === undefined)) throw new BadRequestException("Send both latitude and longitude for a new location.");
  return out;
}

function current(p: Lean): Record<Field, unknown> {
  const [lon, lat] = p.location?.coordinates ?? [0, 0];
  return { name: p.name, category: p.category, description: p.description ?? "", phone: p.phone ?? "", website: p.website ?? "", openingHours: p.openingHours ?? "", addressText: p.addressText ?? "", department: p.department ?? "", commune: p.commune ?? "", neighborhood: p.neighborhood ?? "", latitude: lat, longitude: lon };
}

/** Only the fields whose value actually changes. */
function diff(place: Lean, changes: Partial<Record<Field, unknown>>) {
  const now = current(place);
  const out: Partial<Record<Field, unknown>> = {};
  for (const [k, v] of Object.entries(changes) as [Field, unknown][]) if (String(now[k] ?? "") !== String(v ?? "")) out[k] = v;
  // A location is one change: keep both coordinates together.
  if (out.latitude !== undefined || out.longitude !== undefined) {
    out.latitude = changes.latitude ?? now.latitude;
    out.longitude = changes.longitude ?? now.longitude;
  }
  return out;
}

function toSet(changes: Partial<Record<Field, unknown>>): Lean {
  const set: Lean = {};
  for (const [k, v] of Object.entries(changes)) if (k !== "latitude" && k !== "longitude") set[k] = v;
  if (changes.latitude !== undefined) set.location = { type: "Point", coordinates: [changes.longitude, changes.latitude] };
  return set;
}

const fieldsText = (changes: Lean) => [...new Set(Object.keys(changes).map((k) => FIELD_LABEL[k as Field] ?? k))].join(", ");

@Injectable()
export class PlaceChangesService {
  constructor(
    @InjectModel(CHANGE_REQUEST_MODEL) readonly requests: Model<any>,
    @InjectModel(PublicPlace.name) private readonly places: Model<PublicPlaceDocument>,
    @InjectModel(MapCounter.name) private readonly counters: Model<any>,
    @Optional() private readonly publicPlaces?: PublicPlacesService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async notify(userId: unknown, title: string, message: string, entityId: string) {
    if (!this.notifications) return;
    await this.notifications
      .create({ recipientId: String(userId), type: "SYSTEM", title, message, link: "/map?contributions=1", entityId, entityType: "map_place_change" } as any)
      .catch(() => undefined);
  }

  private async notifyStaff(title: string, message: string, id: string) {
    const ids = (await this.publicPlaces?.reviewerIds().catch(() => [] as string[])) ?? [];
    for (const r of ids) {
      await this.notifications?.create({ recipientId: r, type: "SYSTEM", title, message, link: `/admin/map/places/changes/${id}`, entityId: id, entityType: "map_place_change" } as any).catch(() => undefined);
    }
  }

  view(r: Lean, place?: Lean | null) {
    return {
      id: String(r._id),
      reference: r.reference,
      placeId: String(r.placeId),
      placeName: place?.name ?? "",
      kind: r.kind,
      changes: r.changes ?? {},
      fields: fieldsText(r.changes ?? {}),
      message: r.message ?? "",
      status: r.status as ChangeStatus,
      statusLabel: CHANGE_STATUS_LABEL[r.status as ChangeStatus],
      staffNote: r.staffNote ?? "",
      open: OPEN.includes(r.status),
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
      history: (r.history ?? []).map((h: Lean) => ({ status: h.status, label: CHANGE_STATUS_LABEL[h.status as ChangeStatus] ?? h.status, note: h.note ?? "", at: iso(h.at) })),
    };
  }

  /* ============================================================ the person */

  async request(userId: string, placeId: string, body: Lean, now = new Date()) {
    const uid = oid(userId);
    const place = (await this.places.findOne({ _id: oid(placeId) }).lean().exec()) as Lean | null;
    if (!uid || !place || String(place.createdBy) !== userId) throw new NotFoundException("Place not found.");
    if (place.status !== "approved") throw new BadRequestException("This place isn't on the map yet: edit it directly.");
    const kind = body?.kind === "remove" ? "remove" : "change";
    const message = clean(body?.message, 1000);
    if (message.length < 5) throw new BadRequestException("Explain what is wrong and why it should change.");
    const changes = kind === "remove" ? {} : diff(place, cleanChanges(body?.changes ?? {}));
    if (kind === "change" && !Object.keys(changes).length) throw new BadRequestException("Nothing was changed.");
    if (await this.requests.countDocuments({ placeId: place._id, status: { $in: OPEN } })) throw new ConflictException("There is already a change request open for this place. Wait for Fockis to answer it.");
    if (Number(await this.requests.countDocuments({ userId: uid, status: { $in: OPEN } })) >= MAX_OPEN_PER_USER) throw new BadRequestException("You have too many change requests waiting.");
    const seq = ((await this.counters.findOneAndUpdate({ _id: "PCR" }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean().exec()) as Lean).seq;
    const doc = await this.requests.create({
      reference: `PCR-${String(seq).padStart(6, "0")}`,
      placeId: place._id,
      userId: uid,
      kind,
      changes,
      message,
      status: "submitted",
      history: [{ status: "submitted", by: uid, role: "user", note: "", at: now }],
    });
    void this.notifyStaff(`Change request ${doc.reference}: ${place.name}`, kind === "remove" ? "The person asks to remove this place." : `Changes asked: ${fieldsText(changes)}.`, String(doc._id));
    return this.view(doc.toObject(), place);
  }

  async mine(userId: string) {
    const uid = oid(userId);
    if (!uid) return { items: [] };
    const rows = (await this.requests.find({ userId: uid }).sort({ createdAt: -1 }).limit(100).lean().exec()) as Lean[];
    const places = new Map(((await this.places.find({ _id: { $in: rows.map((r) => r.placeId) } }).select("name").lean().exec()) as Lean[]).map((p) => [String(p._id), p]));
    return { items: rows.map((r) => this.view(r, places.get(String(r.placeId)))) };
  }

  async cancel(userId: string, id: string, now = new Date()) {
    const uid = oid(userId);
    const r = await this.requests
      .findOneAndUpdate({ _id: oid(id), userId: uid, status: { $in: ["submitted", "received"] } }, { $set: { status: "cancelled" }, $push: { history: { status: "cancelled", by: uid, role: "user", note: "", at: now } } }, { new: true })
      .lean()
      .exec();
    if (!r) throw new BadRequestException("This request can't be cancelled any more.");
    return this.view(r as Lean);
  }

  /* ============================================================== staff */

  async adminList(q: Lean) {
    const f: Lean = {};
    if (q?.status === "open" || !q?.status) f.status = { $in: OPEN };
    else if ((CHANGE_STATUSES as readonly string[]).includes(q.status)) f.status = q.status;
    const rows = (await this.requests.find(f).sort({ createdAt: 1 }).limit(200).lean().exec()) as Lean[];
    const places = new Map(((await this.places.find({ _id: { $in: rows.map((r) => r.placeId) } }).select("name").lean().exec()) as Lean[]).map((p) => [String(p._id), p]));
    const counts: Record<string, number> = {};
    for (const s of CHANGE_STATUSES) counts[s] = Number(await this.requests.countDocuments({ status: s }));
    return { items: rows.map((r) => this.view(r, places.get(String(r.placeId)))), counts: { ...counts, open: OPEN.reduce((n, s) => n + counts[s], 0) } };
  }

  async adminDetail(id: string) {
    const r = (await this.requests.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("Change request not found.");
    const place = (await this.places.findOne({ _id: r.placeId }).lean().exec()) as Lean | null;
    return { ...this.view(r, place), current: place ? current(place) : null, placeStatus: place?.status ?? "removed" };
  }

  /**
   * receive / start / apply / decline. "apply" writes the requested values
   * (staff may adjust them first) to the place, which stays approved.
   */
  async act(actor: Actor, id: string, body: Lean, now = new Date()) {
    const me = oid(actorId(actor));
    const r = (await this.requests.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("Change request not found.");
    const action = String(body?.action ?? "");
    const note = clean(body?.note, 500);
    const to: Record<string, [ChangeStatus[], ChangeStatus]> = {
      receive: [["submitted"], "received"],
      start: [["submitted", "received"], "in_progress"],
      apply: [OPEN, "applied"],
      decline: [OPEN, "declined"],
    };
    const rule = to[action];
    if (!rule) throw new BadRequestException("Unknown action.");
    if (!rule[0].includes(r.status)) throw new BadRequestException(`Not possible: the request is “${CHANGE_STATUS_LABEL[r.status as ChangeStatus]}”.`);
    if (action === "decline" && note.length < 3) throw new BadRequestException("Tell the person why the change was declined.");
    const place = (await this.places.findOne({ _id: r.placeId }).exec()) as PublicPlaceDocument | null;
    let applied: Lean | null = null;
    if (action === "apply") {
      if (!place) throw new NotFoundException("The place no longer exists.");
      if (r.kind === "remove") {
        place.status = "removed";
        place.reviewNote = note;
        place.history.push({ action: "removed", by: me, at: now, note: `Change request ${r.reference}${note ? `: ${note}` : ""}` } as any);
        applied = { removed: true };
      } else {
        const changes = diff(place.toObject(), cleanChanges(body?.changes ?? r.changes ?? {}));
        applied = { before: Object.fromEntries(Object.keys(changes).map((k) => [k, current(place.toObject())[k as Field]])), after: changes };
        Object.assign(place, toSet(changes));
        place.history.push({ action: "edited", by: me, at: now, note: `Fockis applied change request ${r.reference}: ${fieldsText(changes) || "no change"}` } as any);
      }
      await place.save();
    }
    const res = await this.requests
      .updateOne({ _id: r._id, status: r.status }, { $set: { status: rule[1], staffNote: note || r.staffNote, ...(applied ? { applied } : {}) }, $push: { history: { status: rule[1], by: me, role: "staff", note, at: now } } })
      .exec();
    if (!res.modifiedCount) throw new ConflictException("The request just changed. Refresh and try again.");
    const label = CHANGE_STATUS_LABEL[rule[1]];
    void this.notify(r.userId, `${r.reference} · ${place?.name ?? "Your place"}: ${label}`, note || (rule[1] === "applied" ? "The change is now on the map." : ""), String(r._id));
    return this.adminDetail(id);
  }

  /** Staff correct an approved place directly. The person who added it is told what changed. */
  async staffEdit(actor: Actor, placeId: string, body: Lean, now = new Date()) {
    const me = oid(actorId(actor));
    const place = (await this.places.findOne({ _id: oid(placeId) }).exec()) as PublicPlaceDocument | null;
    if (!place) throw new NotFoundException("Place not found.");
    if (place.status === "removed") throw new BadRequestException("This place was removed.");
    const note = clean(body?.note, 500);
    if (note.length < 3) throw new BadRequestException("Say why you are changing this place (the person who added it will see it).");
    const changes = diff(place.toObject(), cleanChanges(body?.changes ?? {}));
    if (!Object.keys(changes).length) throw new BadRequestException("Nothing was changed.");
    Object.assign(place, toSet(changes));
    place.history.push({ action: "edited", by: me, at: now, note: `Fockis corrected ${fieldsText(changes)}: ${note}` } as any);
    await place.save();
    void this.notify(place.createdBy, `Fockis updated “${place.name}”`, `Changed: ${fieldsText(changes)}. ${note}`, String(place._id));
    return { changed: Object.keys(changes), place: this.publicPlaces ? this.publicPlaces.view(place.toObject()) : null };
  }

  static readonly VERIFY = VERIFY;
}
