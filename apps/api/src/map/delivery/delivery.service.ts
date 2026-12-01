import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { createHash, randomBytes, randomInt } from "crypto";
import { Connection, Model, Types } from "mongoose";

import { NotificationsService } from "../../notifications/notifications.service";
import { actorId, hasPermission, isSuperAdmin, type Actor } from "../../reports/utils/actor";
import { SupportAttachmentsService, type UploadedSupportFile } from "../../support/services/support-attachments.service";
import { GeoService } from "../geo/geo.service";
import { haversineMeters } from "../geo/geo-utils";
import { MapAvailabilityService } from "../ops/availability.service";
import { MapCounter } from "../places/place.schemas";
import {
  CANCELLABLE,
  COURIER_ACTIVE,
  COURIER_NEXT,
  COURIER_STATUS_LABEL,
  CURRENCIES,
  DOCUMENT_KINDS,
  DOCUMENT_LABEL,
  OPEN,
  PACKAGE_CATEGORIES,
  PACKAGE_LABEL,
  PAYOUT_METHODS,
  PROHIBITED,
  PROHIBITED_LABEL,
  SERVICE_LABEL,
  SERVICES,
  STATUS_LABEL,
  VEHICLE_LABEL,
  VEHICLE_MAX_KG,
  VEHICLE_ROUTING,
  VEHICLES,
  ZONE_RANK,
  inZone,
  price,
  zoneOpenAt,
  type Area,
  type CourierStatus,
  type OrderStatus,
  type Vehicle,
  type Zone,
} from "./delivery.rules";
import { DELIVERY_MODELS } from "./delivery.schemas";
import { DeliveryIdentityService, IDENTITY_VIEW } from "./delivery-identity.service";

export const DELIVERY_VIEW = "map.delivery.view";
export const DELIVERY_MANAGE = "map.delivery.manage";
export const COURIERS_REVIEW = "map.couriers.review";

type Lean = Record<string, any>;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const oid = (v: unknown) => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max);
const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const PHONE = /^\+?[0-9 ()-]{7,20}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Fockis Delivery: zones and pricing, customer requests and tracking,
 * courier applications, assignments and proof of delivery. Payments are cash
 * on delivery only until an online provider is approved and connected.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);
  private etaCache = new Map<string, { at: number; minutes: number | null }>();

  constructor(
    @InjectModel(DELIVERY_MODELS.zone) readonly zones: Model<any>,
    @InjectModel(DELIVERY_MODELS.courier) readonly couriers: Model<any>,
    @InjectModel(DELIVERY_MODELS.order) readonly orders: Model<any>,
    @InjectModel(MapCounter.name) private readonly counters: Model<any>,
    private readonly availability: MapAvailabilityService,
    @Optional() private readonly geo?: GeoService,
    @Optional() private readonly files?: SupportAttachmentsService,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() readonly identity?: DeliveryIdentityService,
  ) {}

  /** Runs an action with the person's face photo for that step (when Fockis requires one). */
  private async withFace<T>(userId: string, step: "order" | "accept" | "pickup" | "deliver", photoId: unknown, run: () => Promise<T>, orderOf: (r: T) => unknown, now = new Date()): Promise<T> {
    const claimed = this.identity ? await this.identity.claim(userId, step, photoId, now) : null;
    try {
      const out = await run();
      const orderId = orderOf(out);
      if (orderId) await this.identity?.link(claimed, orderId);
      else await this.identity?.release(claimed);
      return out;
    } catch (e) {
      await this.identity?.release(claimed);
      throw e;
    }
  }

  /* =============================================================== shared */

  options() {
    return {
      services: SERVICES.map((v) => ({ value: v, label: SERVICE_LABEL[v] })),
      vehicles: VEHICLES.map((v) => ({ value: v, label: VEHICLE_LABEL[v], maxKg: VEHICLE_MAX_KG[v] })),
      categories: PACKAGE_CATEGORIES.map((v) => ({ value: v, label: PACKAGE_LABEL[v] })),
      prohibited: PROHIBITED.map((v) => ({ value: v, label: PROHIBITED_LABEL[v] })),
      payments: [{ value: "cash", label: "Cash on delivery" }],
      documents: DOCUMENT_KINDS.map((v) => ({ value: v, label: DOCUMENT_LABEL[v] })),
      payoutMethods: PAYOUT_METHODS,
    };
  }

  private async area(p: { lat: number; lon: number }): Promise<Area> {
    const a: Area = { lat: p.lat, lon: p.lon };
    if (!this.geo) return a;
    try {
      const r = await this.geo.reverse(p.lat, p.lon);
      a.countryCode = String(r.countryCode ?? "").toUpperCase();
      a.department = r.department ?? "";
      a.commune = r.commune ?? "";
    } catch {
      /* zones by radius / polygon still work */
    }
    return a;
  }

  private stop(raw: Lean, label: string) {
    const lat = Number(raw?.lat);
    const lon = Number(raw?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) throw new BadRequestException(`Choose the ${label} on the map.`);
    const phone = clean(raw?.phone, 30);
    if (phone && !PHONE.test(phone)) throw new BadRequestException(`The ${label} phone number isn't valid.`);
    return {
      lat,
      lon,
      address: clean(raw?.address, 200),
      fockisId: clean(raw?.fockisId, 40).toUpperCase(),
      landmark: clean(raw?.landmark, 160),
      instructions: clean(raw?.instructions, 400),
      name: clean(raw?.name, 100),
      phone,
    };
  }

  /* ================================================================ quote */

  private async zoneFor(pickup: Area, dropoff: Area): Promise<Zone & Lean> {
    const cc = pickup.countryCode || dropoff.countryCode;
    const filter: Lean = { active: true };
    if (cc) filter.countryCode = cc;
    const list = ((await this.zones.find(filter).lean().exec()) as (Zone & Lean)[]).sort((a, b) => ZONE_RANK[a.kind] - ZONE_RANK[b.kind]);
    const z = list.find((x) => inZone(x, pickup) && inZone(x, dropoff));
    if (!z) throw new BadRequestException("Fockis Delivery doesn't serve these places yet. Both pickup and delivery must be inside the same active delivery zone.");
    return z;
  }

  async quote(userId: string, viewer: Actor | null, body: Lean, now = new Date()) {
    if (!oid(userId)) throw new ForbiddenException("Sign in to request a delivery.");
    const pickup = this.stop(body?.pickup, "pickup location");
    const dropoff = this.stop(body?.dropoff, "delivery destination");
    if (haversineMeters(pickup, dropoff) < 30) throw new BadRequestException("Pickup and delivery are at the same place.");
    const service = String(body?.service ?? "package");
    if (!(SERVICES as readonly string[]).includes(service)) throw new BadRequestException("Choose a delivery service.");
    const vehicle = String(body?.vehicle ?? "motorcycle") as Vehicle;
    if (!(VEHICLES as readonly string[]).includes(vehicle)) throw new BadRequestException("Choose a vehicle.");
    const category = String(body?.package?.category ?? "");
    if (!(PACKAGE_CATEGORIES as readonly string[]).includes(category)) throw new BadRequestException("Choose what you're sending.");
    if (body?.prohibitedConfirmed !== true) throw new BadRequestException("Confirm the package contains none of the prohibited items.");
    const weight = num(body?.package?.weightKg);
    if (weight !== null && (!Number.isFinite(weight) || weight <= 0 || weight > 500)) throw new BadRequestException("Enter a valid weight.");
    if (weight !== null && weight > VEHICLE_MAX_KG[vehicle]) throw new BadRequestException(`A ${VEHICLE_LABEL[vehicle].toLowerCase()} carries up to ${VEHICLE_MAX_KG[vehicle]} kg. Choose a bigger vehicle.`);
    const dims = ["lengthCm", "widthCm", "heightCm"].map((k) => num(body?.package?.[k]));
    if (dims.some((d) => d !== null && (!Number.isFinite(d) || d <= 0 || d > 300))) throw new BadRequestException("Package dimensions must be between 1 and 300 cm.");
    const scheduledFor = body?.scheduledFor ? new Date(body.scheduledFor) : null;
    if (scheduledFor && (Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() < now.getTime() - 60_000 || scheduledFor.getTime() > now.getTime() + 14 * 86_400_000)) {
      throw new BadRequestException("Schedule the delivery within the next 14 days.");
    }

    const [pa, da] = await Promise.all([this.area(pickup), this.area(dropoff)]);
    await this.availability.assertAvailable("delivery", pa.countryCode || "HT", { department: pa.department, commune: pa.commune }, viewer);
    const zone = await this.zoneFor(pa, da);
    if (!zone.services.includes(service)) throw new BadRequestException(`${SERVICE_LABEL[service as keyof typeof SERVICE_LABEL]} isn't offered in ${zone.name}.`);
    if (!zone.vehicles.includes(vehicle)) throw new BadRequestException(`${VEHICLE_LABEL[vehicle]} delivery isn't offered in ${zone.name}.`);
    if (!zoneOpenAt(zone, scheduledFor ?? now)) {
      throw new BadRequestException(zone.closure?.closed ? zone.closure.message || `${zone.name} is temporarily closed.` : `Deliveries in ${zone.name} aren't running at that time. Choose a time within delivery hours.`);
    }
    // Real road distance; without it there is no price (never a guess).
    if (!this.geo) throw new BadRequestException("The distance can't be calculated right now.");
    let distanceKm: number;
    let durationMin: number;
    try {
      const r = await this.geo.route(pickup, dropoff, VEHICLE_ROUTING[vehicle], { alternatives: false });
      distanceKm = r.routes[0].distanceM / 1000;
      durationMin = Math.round(r.routes[0].durationS / 60);
    } catch (e: any) {
      throw new BadRequestException(`The road distance can't be calculated, so no price can be given. ${e?.message ?? ""}`.trim());
    }
    if (distanceKm > zone.pricing.maxDistanceKm) throw new BadRequestException(`That's ${distanceKm.toFixed(1)} km by road. ${zone.name} delivers up to ${zone.pricing.maxDistanceKm} km.`);
    return {
      zone: { id: String(zone._id), name: zone.name, autoConfirm: zone.autoConfirm, restrictions: zone.restrictions ?? "" },
      service,
      vehicle,
      price: price(zone, vehicle, distanceKm),
      durationMin,
      scheduledFor: iso(scheduledFor),
      payment: "cash",
      inputs: { pickup, dropoff, category, weight, dims, scheduledFor },
    };
  }

  /* =============================================================== orders */

  async create(userId: string, viewer: Actor | null, body: Lean, now = new Date()) {
    if (!oid(userId)) throw new ForbiddenException("Sign in to request a delivery.");
    const key = clean(body?.idempotencyKey, 64);
    // A repeated request returns the first order without needing a new photo.
    if (key.length >= 8) {
      const existing = (await this.orders.findOne({ customerId: oid(userId), idempotencyKey: key }).lean().exec()) as Lean | null;
      if (existing) return { duplicate: true, order: this.customerView(existing), trackToken: null as string | null };
    }
    return this.withFace(userId, "order", body?.facePhotoId, () => this.createOrder(userId, viewer, body, now), (r) => (r.duplicate ? null : r.order.id), now);
  }

  private async createOrder(userId: string, viewer: Actor | null, body: Lean, now: Date) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in to request a delivery.");
    const key = clean(body?.idempotencyKey, 64);
    if (key.length < 8) throw new BadRequestException("Missing request key. Refresh and try again.");
    const existing = (await this.orders.findOne({ customerId: uid, idempotencyKey: key }).lean().exec()) as Lean | null;
    if (existing) return { duplicate: true, order: this.customerView(existing), trackToken: null as string | null };
    const sender = { name: clean(body?.sender?.name, 100), phone: clean(body?.sender?.phone, 30) };
    const recipient = { name: clean(body?.recipient?.name, 100), phone: clean(body?.recipient?.phone, 30) };
    if (!sender.name || !PHONE.test(sender.phone)) throw new BadRequestException("Enter the sender's name and phone number.");
    if (!recipient.name || !PHONE.test(recipient.phone)) throw new BadRequestException("Enter the recipient's name and phone number.");
    if (body?.payment && body.payment !== "cash") throw new BadRequestException("Only cash on delivery is available for now.");
    const q = await this.quote(userId, viewer, body, now);
    // The customer confirmed a total; if anything changed, show the new price first.
    if (Number(body?.expectedTotal) !== q.price.total) throw new ConflictException(`The price is now ${q.price.total} ${q.price.currency}. Check it and confirm again.`);
    const cc = (await this.zones.findOne({ _id: oid(q.zone.id) }).lean().exec() as Lean)?.countryCode ?? "HT";
    const seq = ((await this.counters.findOneAndUpdate({ _id: `FD-${cc}` }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean().exec()) as Lean).seq;
    const reference = `FD-${cc}-${String(seq).padStart(6, "0")}`;
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const token = randomBytes(24).toString("base64url");
    const status: OrderStatus = q.zone.autoConfirm ? "confirmed" : "awaiting_confirmation";
    let doc: Lean;
    try {
      doc = await this.orders.create({
        reference,
        customerId: uid,
        idempotencyKey: key,
        zoneId: oid(q.zone.id),
        service: q.service,
        vehicle: q.vehicle,
        pickup: { ...q.inputs.pickup, name: sender.name, phone: sender.phone },
        dropoff: { ...q.inputs.dropoff, name: recipient.name, phone: recipient.phone },
        package: { category: q.inputs.category, description: clean(body?.package?.description, 300), weightKg: q.inputs.weight, lengthCm: q.inputs.dims[0], widthCm: q.inputs.dims[1], heightCm: q.inputs.dims[2] },
        scheduledFor: q.inputs.scheduledFor,
        payment: { method: "cash", status: "unpaid" },
        price: q.price,
        status,
        code,
        codeHash: sha(`${reference}:${code}`),
        trackHash: sha(`track:${token}`),
        trackExpiresAt: new Date(now.getTime() + 7 * 86_400_000),
        history: [
          { action: "requested", by: uid, role: "customer", at: now },
          { action: status, by: null, role: "system", note: status === "confirmed" ? "Confirmed automatically" : "Waiting for a dispatcher", at: now },
        ],
      });
    } catch (e: any) {
      if (e?.code === 11000) {
        const again = (await this.orders.findOne({ customerId: uid, idempotencyKey: key }).lean().exec()) as Lean | null;
        if (again) return { duplicate: true, order: this.customerView(again), trackToken: null as string | null };
      }
      throw e;
    }
    const saved = (await this.orders.findOne({ _id: doc._id }).lean().exec()) as Lean;
    void this.notify(userId, `Delivery ${reference} ${status === "confirmed" ? "confirmed" : "received"}`, status === "confirmed" ? "We're finding a courier." : "A dispatcher will confirm it shortly.", saved);
    if (status === "confirmed") void this.tellCouriers(saved);
    return { duplicate: false, order: this.customerView(saved), trackToken: token as string | null };
  }

  customerView(o: Lean) {
    return {
      id: String(o._id),
      reference: o.reference,
      status: o.status,
      statusLabel: STATUS_LABEL[o.status as OrderStatus],
      service: o.service,
      serviceLabel: SERVICE_LABEL[o.service as keyof typeof SERVICE_LABEL] ?? o.service,
      vehicle: o.vehicle,
      pickup: o.pickup,
      dropoff: o.dropoff,
      package: { ...o.package, label: PACKAGE_LABEL[o.package?.category as keyof typeof PACKAGE_LABEL] ?? o.package?.category },
      scheduledFor: iso(o.scheduledFor),
      price: o.price,
      payment: o.payment,
      /** Give this code to the recipient; the courier needs it to complete the delivery. */
      code: o.code ?? null,
      canCancel: CANCELLABLE.includes(o.status),
      courierLocation: COURIER_ACTIVE.includes(o.status) && o.courierLocation?.at ? { lat: o.courierLocation.lat, lon: o.courierLocation.lon, at: iso(o.courierLocation.at) } : null,
      proof: o.status === "delivered" ? { at: iso(o.proof?.at), codeVerified: Boolean(o.proof?.codeVerified), signatureName: o.proof?.signatureName ?? "", photo: Boolean(o.proof?.photo?.key) } : null,
      failureReason: o.failureReason ?? "",
      cancelReason: o.cancelReason ?? "",
      createdAt: iso(o.createdAt),
      history: (o.history ?? []).filter((h: Lean) => (STATUS_LABEL as Record<string, string>)[h.action]).map((h: Lean) => ({ status: h.action, label: STATUS_LABEL[h.action as OrderStatus], at: iso(h.at), note: h.role === "staff" || h.role === "system" ? h.note : "" })),
    };
  }

  async mine(userId: string) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    const rows = (await this.orders.find({ customerId: uid }).sort({ createdAt: -1 }).limit(50).lean().exec()) as Lean[];
    return { items: rows.map((o) => this.customerView(o)) };
  }

  private async own(userId: string, id: string) {
    const uid = oid(userId);
    const _id = oid(id);
    const o = uid && _id ? ((await this.orders.findOne({ _id, customerId: uid }).lean().exec()) as Lean | null) : null;
    if (!o) throw new NotFoundException("Delivery not found.");
    return o;
  }

  async getMine(userId: string, id: string) {
    const o = await this.own(userId, id);
    return { ...this.customerView(o), etaMin: await this.eta(o) };
  }

  /** A new tracking link for the customer (the old one stops working). */
  async newTrackingLink(userId: string, id: string, now = new Date()) {
    const o = await this.own(userId, id);
    const token = randomBytes(24).toString("base64url");
    const until = OPEN.includes(o.status) ? new Date(now.getTime() + 7 * 86_400_000) : new Date(now.getTime() + 86_400_000);
    await this.orders.updateOne({ _id: o._id }, { $set: { trackHash: sha(`track:${token}`), trackExpiresAt: until } }).exec();
    return { token, expiresAt: iso(until) };
  }

  async cancel(userId: string, id: string, body: Lean, now = new Date()) {
    const o = await this.own(userId, id);
    if (!CANCELLABLE.includes(o.status)) throw new BadRequestException("This delivery can't be cancelled anymore — the courier already has the package.");
    const reason = clean(body?.reason, 300) || "Cancelled by the customer";
    const r = await this.orders.updateOne({ _id: o._id, status: o.status }, { $set: { status: "cancelled", cancelReason: reason, courierLocation: null }, $push: { history: { action: "cancelled", by: o.customerId, role: "customer", note: reason, at: now } } }).exec();
    if (!r.modifiedCount) throw new ConflictException("The delivery just changed. Refresh and try again.");
    if (o.courierId) void this.notifyCourier(o.courierId, `Delivery ${o.reference} was cancelled`, "The customer cancelled it.", o);
    return this.customerView((await this.orders.findOne({ _id: o._id }).lean().exec()) as Lean);
  }

  /** Public tracking link: limited, time-limited view (no phone numbers, no code). */
  async track(token: string, now = new Date()) {
    if (typeof token !== "string" || token.length < 20 || token.length > 80) throw new NotFoundException("This tracking link isn't valid.");
    const o = (await this.orders.findOne({ trackHash: sha(`track:${token}`) }).lean().exec()) as Lean | null;
    if (!o || !o.trackExpiresAt || new Date(o.trackExpiresAt).getTime() <= now.getTime()) throw new NotFoundException("This tracking link has expired or isn't valid.");
    const courier = o.courierId ? ((await this.couriers.findOne({ _id: o.courierId }).lean().exec()) as Lean | null) : null;
    const v = this.customerView(o);
    return {
      reference: v.reference,
      status: v.status,
      statusLabel: v.statusLabel,
      serviceLabel: v.serviceLabel,
      dropoff: { lat: o.dropoff.lat, lon: o.dropoff.lon, address: o.dropoff.address, landmark: o.dropoff.landmark },
      pickupArea: o.pickup.address || "",
      courier: courier ? { firstName: courier.firstName, vehicle: VEHICLE_LABEL[courier.vehicle?.type as Vehicle] ?? "" } : null,
      courierLocation: v.courierLocation,
      etaMin: await this.eta(o),
      history: v.history.map((h) => ({ label: h.label, at: h.at })),
      expiresAt: iso(o.trackExpiresAt),
    };
  }

  /** Minutes until the courier reaches the next stop, from the routing engine (null when unknown). */
  private async eta(o: Lean): Promise<number | null> {
    if (!COURIER_ACTIVE.includes(o.status) || !o.courierLocation?.at || !this.geo) return null;
    if (Date.now() - new Date(o.courierLocation.at).getTime() > 10 * 60_000) return null;
    const key = `${o._id}:${o.status}:${o.courierLocation.lat.toFixed(4)},${o.courierLocation.lon.toFixed(4)}`;
    const hit = this.etaCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.minutes;
    const target = ["courier_assigned", "approaching_pickup"].includes(o.status) ? o.pickup : o.dropoff;
    let minutes: number | null = null;
    try {
      const r = await this.geo.route(o.courierLocation, target, VEHICLE_ROUTING[o.vehicle as Vehicle] ?? "driving", { alternatives: false });
      minutes = Math.max(1, Math.round(r.routes[0].durationS / 60));
    } catch {
      minutes = null;
    }
    this.etaCache.set(key, { at: Date.now(), minutes });
    return minutes;
  }

  /* ============================================================= couriers */

  private async courierOf(userId: string) {
    const uid = oid(userId);
    if (!uid) throw new ForbiddenException("Sign in first.");
    return { uid, c: (await this.couriers.findOne({ userId: uid }).lean().exec()) as Lean | null };
  }

  courierView(c: Lean, zoneNames = new Map<string, string>()) {
    return {
      id: String(c._id),
      status: c.status as CourierStatus,
      statusLabel: COURIER_STATUS_LABEL[c.status as CourierStatus],
      firstName: c.firstName,
      lastName: c.lastName,
      phone: c.phone,
      email: c.email,
      countryCode: c.countryCode,
      department: c.department,
      commune: c.commune,
      vehicle: c.vehicle ?? {},
      documents: (c.documents ?? []).map((d: Lean) => ({ kind: d.kind, label: DOCUMENT_LABEL[d.kind as keyof typeof DOCUMENT_LABEL] ?? d.kind, name: d.name, key: d.key, at: iso(d.at) })),
      emergencyContact: c.emergencyContact ?? { name: "", phone: "" },
      availability: c.availability,
      payoutMethod: c.payoutMethod,
      zones: (c.zoneIds ?? []).map((z: unknown) => ({ id: String(z), name: zoneNames.get(String(z)) ?? "Zone" })),
      online: Boolean(c.online),
      reviewNote: c.reviewNote ?? "",
      submittedAt: iso(c.submittedAt),
      editable: ["draft", "needs_info"].includes(c.status),
    };
  }

  private async zoneNames(ids: unknown[]) {
    const list = ids.map(oid).filter(Boolean);
    const rows = list.length ? ((await this.zones.find({ _id: { $in: list } }).select("name").lean().exec()) as Lean[]) : [];
    return new Map(rows.map((z) => [String(z._id), z.name as string]));
  }

  async myCourier(userId: string) {
    const { c } = await this.courierOf(userId);
    if (!c) return { courier: null };
    const view = this.courierView(c, await this.zoneNames(c.zoneIds ?? []));
    return { courier: { ...view, documents: view.documents.map(({ key: _k, ...d }) => d) } };
  }

  async saveApplication(userId: string, viewer: Actor | null, body: Lean) {
    const { uid, c } = await this.courierOf(userId);
    if (c && !["draft", "needs_info"].includes(c.status)) throw new BadRequestException("Your application can't be edited now.");
    const countryCode = clean(body?.countryCode || "HT", 2).toUpperCase();
    const department = clean(body?.department, 80);
    const commune = clean(body?.commune, 80);
    await this.availability.assertAvailable("courier_registration", countryCode, { department, commune }, viewer);
    const vehicleType = String(body?.vehicle?.type ?? "motorcycle");
    if (!(VEHICLES as readonly string[]).includes(vehicleType)) throw new BadRequestException("Choose a vehicle type.");
    const phone = clean(body?.phone, 30);
    if (phone && !PHONE.test(phone)) throw new BadRequestException("Enter a valid phone number.");
    const payout = String(body?.payoutMethod ?? "cash");
    const set = {
      firstName: clean(body?.firstName, 60),
      lastName: clean(body?.lastName, 60),
      phone,
      email: clean(body?.email, 120),
      countryCode,
      department,
      commune,
      vehicle: { type: vehicleType, make: clean(body?.vehicle?.make, 40), model: clean(body?.vehicle?.model, 40), color: clean(body?.vehicle?.color, 30), plate: clean(body?.vehicle?.plate, 20).toUpperCase() },
      emergencyContact: { name: clean(body?.emergencyContact?.name, 100), phone: clean(body?.emergencyContact?.phone, 30) },
      availability: clean(body?.availability, 300),
      payoutMethod: (PAYOUT_METHODS as readonly string[]).includes(payout) ? payout : "cash",
    };
    if (!c) await this.couriers.create({ userId: uid, status: "draft", ...set, history: [{ action: "draft", by: uid, role: "courier", at: new Date() }] });
    else await this.couriers.updateOne({ _id: c._id }, { $set: set }).exec();
    return this.myCourier(userId);
  }

  async uploadDocument(userId: string, kind: string, file: UploadedSupportFile | undefined) {
    const { c } = await this.courierOf(userId);
    if (!c || !["draft", "needs_info"].includes(c.status)) throw new BadRequestException("Save your application first.");
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) throw new BadRequestException("Choose the document type.");
    if (!file || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.mimetype)) throw new BadRequestException("Upload a photo (JPG, PNG, WebP) or a PDF.");
    if (file.size > 10 * 1024 * 1024) throw new BadRequestException("Documents can be up to 10 MB.");
    if (!this.files) throw new BadRequestException("File storage isn't available right now.");
    // Private storage; only reviewers get short-lived signed links.
    const stored = await this.files.upload(`courier-${String(c._id)}`, file, true);
    const docs = [...(c.documents ?? []).filter((d: Lean) => d.kind !== kind), { kind, ...stored, at: new Date() }];
    await this.couriers.updateOne({ _id: c._id }, { $set: { documents: docs } }).exec();
    return this.myCourier(userId);
  }

  async submitApplication(userId: string, viewer: Actor | null) {
    const { c } = await this.courierOf(userId);
    if (!c || !["draft", "needs_info"].includes(c.status)) throw new BadRequestException("There's no application to submit.");
    await this.availability.assertAvailable("courier_registration", c.countryCode, { department: c.department, commune: c.commune }, viewer);
    const missing: string[] = [];
    if (!c.firstName || !c.lastName) missing.push("your name");
    if (!c.phone) missing.push("your phone number");
    if (!c.commune && !c.department) missing.push("your service area");
    if (!c.emergencyContact?.name || !c.emergencyContact?.phone) missing.push("an emergency contact");
    const kinds = new Set((c.documents ?? []).map((d: Lean) => d.kind));
    const needed = c.vehicle?.type === "bicycle" ? ["id", "photo"] : ["id", "photo", "license", "vehicle_registration"];
    for (const k of needed) if (!kinds.has(k)) missing.push(DOCUMENT_LABEL[k as keyof typeof DOCUMENT_LABEL].toLowerCase());
    if (c.vehicle?.type !== "bicycle" && !c.vehicle?.plate) missing.push("the plate number");
    if (missing.length) throw new BadRequestException(`Add ${missing.join(", ")} before submitting.`);
    const now = new Date();
    await this.couriers.updateOne({ _id: c._id }, { $set: { status: "submitted", submittedAt: now }, $push: { history: { action: "submitted", by: c.userId, role: "courier", at: now } } }).exec();
    void this.notifyStaff([COURIERS_REVIEW], "New courier application", `${c.firstName} ${c.lastName} · ${c.commune || c.department}`, `/admin/map/delivery/couriers/${String(c._id)}`);
    return this.myCourier(userId);
  }

  private async approvedCourier(userId: string) {
    const { c } = await this.courierOf(userId);
    if (!c || c.status !== "approved") throw new ForbiddenException("Only approved, active couriers can do this.");
    return c;
  }

  async setOnline(userId: string, online: boolean) {
    const c = await this.approvedCourier(userId);
    await this.couriers.updateOne({ _id: c._id }, { $set: { online, onlineAt: online ? new Date() : c.onlineAt } }).exec();
    return { online };
  }

  /** Jobs this courier may accept (no phone numbers until accepted). */
  async available(userId: string) {
    const c = await this.approvedCourier(userId);
    if (!c.online) return { online: false, items: [] };
    const rows = (await this.orders
      .find({ status: "confirmed", courierId: null, zoneId: { $in: c.zoneIds ?? [] }, vehicle: c.vehicle?.type ?? "motorcycle", declinedBy: { $ne: c._id } })
      .sort({ createdAt: 1 })
      .limit(30)
      .lean()
      .exec()) as Lean[];
    return {
      online: true,
      items: rows.map((o) => ({
        id: String(o._id),
        reference: o.reference,
        serviceLabel: SERVICE_LABEL[o.service as keyof typeof SERVICE_LABEL],
        pickup: { lat: o.pickup.lat, lon: o.pickup.lon, address: o.pickup.address, landmark: o.pickup.landmark },
        dropoff: { lat: o.dropoff.lat, lon: o.dropoff.lon, address: o.dropoff.address, landmark: o.dropoff.landmark },
        package: { label: PACKAGE_LABEL[o.package?.category as keyof typeof PACKAGE_LABEL], weightKg: o.package?.weightKg ?? null },
        distanceKm: o.price?.distanceKm,
        earnings: o.price?.courierEarnings,
        cashToCollect: o.payment?.method === "cash" ? o.price?.total : 0,
        currency: o.price?.currency,
        scheduledFor: iso(o.scheduledFor),
      })),
    };
  }

  /** Only one courier gets an exclusive job: the update matches only while nobody has it. */
  async accept(userId: string, id: string, body: Lean = {}, now = new Date()) {
    await this.approvedCourier(userId);
    return this.withFace(userId, "accept", body?.facePhotoId, () => this.acceptJob(userId, id, now), (r) => r.id, now);
  }

  private async acceptJob(userId: string, id: string, now: Date) {
    const c = await this.approvedCourier(userId);
    if (!c.online) throw new BadRequestException("Go online first.");
    const busy = await this.orders.countDocuments({ courierId: c._id, status: { $in: COURIER_ACTIVE } });
    if (Number(busy) > 0) throw new BadRequestException("Finish your current delivery before accepting another.");
    const _id = oid(id);
    const o = _id ? ((await this.orders.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!o || !(c.zoneIds ?? []).some((z: unknown) => String(z) === String(o.zoneId)) || o.vehicle !== c.vehicle?.type) throw new NotFoundException("This job isn't available to you.");
    const r = await this.orders
      .updateOne({ _id, status: "confirmed", courierId: null }, { $set: { status: "courier_assigned", courierId: c._id, assignedAt: now }, $push: { history: { action: "courier_assigned", by: c.userId, role: "courier", at: now } } })
      .exec();
    if (!r.modifiedCount) throw new ConflictException("Another courier already accepted this job.");
    const fresh = (await this.orders.findOne({ _id }).lean().exec()) as Lean;
    void this.notify(String(o.customerId), `Courier assigned to ${o.reference}`, `${c.firstName} is handling your delivery.`, fresh);
    return this.courierJob(fresh);
  }

  async decline(userId: string, id: string) {
    const c = await this.approvedCourier(userId);
    await this.orders.updateOne({ _id: oid(id), status: "confirmed", courierId: null }, { $addToSet: { declinedBy: c._id } }).exec();
    return { declined: true };
  }

  /** What the assigned courier sees: contact details of sender and recipient, never the code. */
  courierJob(o: Lean) {
    return {
      id: String(o._id),
      reference: o.reference,
      status: o.status,
      statusLabel: STATUS_LABEL[o.status as OrderStatus],
      next: COURIER_NEXT[o.status as OrderStatus] ?? [],
      pickup: o.pickup,
      dropoff: o.dropoff,
      package: { ...o.package, label: PACKAGE_LABEL[o.package?.category as keyof typeof PACKAGE_LABEL] },
      earnings: o.price?.courierEarnings,
      cashToCollect: o.payment?.method === "cash" && o.payment?.status === "unpaid" ? o.price?.total : 0,
      currency: o.price?.currency,
      scheduledFor: iso(o.scheduledFor),
    };
  }

  async activeJobs(userId: string) {
    const c = await this.approvedCourier(userId);
    const rows = (await this.orders.find({ courierId: c._id, status: { $in: [...COURIER_ACTIVE, "failed"] } }).sort({ assignedAt: 1 }).lean().exec()) as Lean[];
    return { online: Boolean(c.online), items: rows.map((o) => this.courierJob(o)) };
  }

  async advance(userId: string, id: string, body: Lean, now = new Date()) {
    const to = String(body?.status ?? "");
    const step = to === "picked_up" ? "pickup" : to === "delivered" ? "deliver" : null;
    if (!step) return this.advanceJob(userId, id, body, now);
    await this.approvedCourier(userId);
    return this.withFace(userId, step, body?.facePhotoId, () => this.advanceJob(userId, id, body, now), (r) => r.id, now);
  }

  private async advanceJob(userId: string, id: string, body: Lean, now: Date) {
    const c = await this.approvedCourier(userId);
    const _id = oid(id);
    const o = _id ? ((await this.orders.findOne({ _id, courierId: c._id }).lean().exec()) as Lean | null) : null;
    if (!o) throw new NotFoundException("Delivery not found.");
    const to = String(body?.status ?? "") as OrderStatus;
    if (!(COURIER_NEXT[o.status as OrderStatus] ?? []).includes(to)) throw new BadRequestException(`You can't go from “${STATUS_LABEL[o.status as OrderStatus]}” to “${STATUS_LABEL[to] ?? to}”.`);
    const set: Lean = { status: to };
    let note = "";
    if (to === "delivered") {
      const attempts = (o.history ?? []).filter((h: Lean) => h.action === "code_failed").length;
      if (attempts >= 5) throw new ForbiddenException("Too many wrong codes. Contact Fockis support to complete this delivery.");
      const code = String(body?.code ?? "").replace(/\D/g, "");
      if (sha(`${o.reference}:${code}`) !== o.codeHash) {
        await this.orders.updateOne({ _id }, { $push: { history: { action: "code_failed", by: c.userId, role: "courier", at: now } } }).exec();
        throw new BadRequestException("That code isn't right. Ask the recipient for the 6-digit delivery code.");
      }
      set["proof.codeVerified"] = true;
      set["proof.at"] = now;
      set["proof.signatureName"] = clean(body?.signatureName, 100);
      if (Number.isFinite(Number(body?.lat)) && Number.isFinite(Number(body?.lon))) {
        set["proof.lat"] = Number(body.lat);
        set["proof.lon"] = Number(body.lon);
      }
      if (o.payment?.method === "cash") {
        set["payment.status"] = "collected";
        set["payment.collectedAt"] = now;
      }
      set.courierLocation = null;
      set.trackExpiresAt = new Date(now.getTime() + 86_400_000);
    } else if (to === "failed") {
      note = clean(body?.reason, 300);
      if (note.length < 3) throw new BadRequestException("Say why the delivery failed.");
      set.failureReason = note;
    } else if (to === "returned") {
      set.courierLocation = null;
      set.trackExpiresAt = new Date(now.getTime() + 86_400_000);
    }
    const r = await this.orders.updateOne({ _id, status: o.status, courierId: c._id }, { $set: set, $push: { history: { action: to, by: c.userId, role: "courier", note, at: now } } }).exec();
    if (!r.modifiedCount) throw new ConflictException("This delivery just changed. Refresh and try again.");
    const fresh = (await this.orders.findOne({ _id }).lean().exec()) as Lean;
    const msg: Partial<Record<OrderStatus, string>> = {
      approaching_pickup: "The courier is on the way to the pickup.",
      picked_up: "The courier picked up the package.",
      in_transit: "Your package is on its way.",
      approaching_destination: "The courier is arriving soon.",
      delivered: "Your package was delivered.",
      failed: `The delivery couldn't be completed: ${note}`,
      returned: "The package was returned to the sender.",
    };
    void this.notify(String(o.customerId), `${o.reference}: ${STATUS_LABEL[to]}`, msg[to] ?? "", fresh);
    if (to === "failed") void this.notifyStaff([DELIVERY_MANAGE], `Delivery failed: ${o.reference}`, note, `/admin/map/delivery/orders/${String(o._id)}`);
    return this.courierJob(fresh);
  }

  async proofPhoto(userId: string, id: string, file: UploadedSupportFile | undefined) {
    const c = await this.approvedCourier(userId);
    const o = (await this.orders.findOne({ _id: oid(id), courierId: c._id }).lean().exec()) as Lean | null;
    if (!o || !["picked_up", "in_transit", "approaching_destination", "delivered"].includes(o.status)) throw new NotFoundException("Delivery not found.");
    if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) throw new BadRequestException("Upload a photo (JPG, PNG or WebP).");
    if (!this.files) throw new BadRequestException("File storage isn't available right now.");
    const stored = await this.files.upload(`delivery-${String(o._id)}`, file, true);
    await this.orders.updateOne({ _id: o._id }, { $set: { "proof.photo": { kind: "proof", ...stored, at: new Date() } } }).exec();
    return { saved: true };
  }

  /** Courier position, kept only on deliveries the courier is carrying. */
  async location(userId: string, body: Lean, now = new Date()) {
    const c = await this.approvedCourier(userId);
    const lat = Number(body?.lat);
    const lon = Number(body?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new BadRequestException("Invalid position.");
    const acc = Number(body?.accuracyM);
    const r = await this.orders.updateMany({ courierId: c._id, status: { $in: COURIER_ACTIVE } }, { $set: { courierLocation: { lat, lon, accuracyM: Number.isFinite(acc) ? Math.round(acc) : null, at: now } } }).exec();
    return { updated: Number(r.modifiedCount ?? 0) };
  }

  async earnings(userId: string) {
    const c = await this.approvedCourier(userId);
    const rows = (await this.orders.find({ courierId: c._id, status: { $in: ["delivered", "failed", "returned", "cancelled"] } }).sort({ updatedAt: -1 }).limit(200).lean().exec()) as Lean[];
    const totals: Record<string, { earnings: number; cashCollected: number; deliveries: number }> = {};
    for (const o of rows.filter((x) => x.status === "delivered")) {
      const t = (totals[o.price.currency] ??= { earnings: 0, cashCollected: 0, deliveries: 0 });
      t.earnings += o.price.courierEarnings ?? 0;
      t.cashCollected += o.payment?.status === "collected" ? o.price.total : 0;
      t.deliveries++;
    }
    return {
      totals,
      history: rows.map((o) => ({ id: String(o._id), reference: o.reference, status: o.status, statusLabel: STATUS_LABEL[o.status as OrderStatus], earnings: o.status === "delivered" ? o.price.courierEarnings : 0, currency: o.price.currency, at: iso(o.proof?.at ?? o.updatedAt) })),
      payouts: "Payouts are settled by Fockis outside the app for now (no online payout provider is connected).",
    };
  }

  /* ================================================================ admin */

  private can(a: Actor | null, perm: string) {
    return Boolean(a && (isSuperAdmin(a) || hasPermission(a, perm)));
  }
  private need(a: Actor | null, ...perms: string[]) {
    if (!perms.some((p) => this.can(a, p))) throw new ForbiddenException("You don't have access to this part of Fockis Delivery.");
    return actorId(a!);
  }

  private zoneInput(b: Lean): Lean {
    const kind = String(b?.kind ?? "");
    if (!["country", "department", "commune", "radius", "polygon"].includes(kind)) throw new BadRequestException("Choose how the zone is defined.");
    const name = clean(b?.name, 120);
    if (name.length < 2) throw new BadRequestException("Name the zone.");
    const countryCode = clean(b?.countryCode || "HT", 2).toUpperCase();
    const out: Lean = { name, kind, countryCode, department: clean(b?.department, 80), commune: clean(b?.commune, 80), center: null, radiusKm: null, polygon: [] };
    if (kind === "department" && !out.department) throw new BadRequestException("Choose the department.");
    if (kind === "commune" && !out.commune) throw new BadRequestException("Enter the commune.");
    if (kind === "radius") {
      const lat = Number(b?.center?.lat);
      const lon = Number(b?.center?.lon);
      const r = Number(b?.radiusKm);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new BadRequestException("Set the zone's center.");
      if (!Number.isFinite(r) || r < 0.2 || r > 200) throw new BadRequestException("The radius must be between 0.2 and 200 km.");
      out.center = { lat, lon };
      out.radiusKm = r;
    }
    if (kind === "polygon") {
      const ring = Array.isArray(b?.polygon) ? b.polygon : [];
      if (ring.length < 3 || ring.length > 500 || ring.some((p: unknown) => !Array.isArray(p) || p.length < 2 || !p.slice(0, 2).every((x) => Number.isFinite(Number(x))))) throw new BadRequestException("A polygon needs 3 to 500 [longitude, latitude] points.");
      out.polygon = ring.map((p: unknown[]) => [Number(p[0]), Number(p[1])]);
    }
    const services = (Array.isArray(b?.services) ? b.services : []).filter((s: string) => (SERVICES as readonly string[]).includes(s));
    const vehicles = (Array.isArray(b?.vehicles) ? b.vehicles : []).filter((s: string) => (VEHICLES as readonly string[]).includes(s));
    if (!services.length) throw new BadRequestException("Choose at least one delivery service.");
    if (!vehicles.length) throw new BadRequestException("Choose at least one vehicle.");
    out.services = [...new Set(services)];
    out.vehicles = [...new Set(vehicles)];
    out.currency = (CURRENCIES as readonly string[]).includes(b?.currency) ? b.currency : "HTG";
    const p = b?.pricing ?? {};
    const money = (v: unknown, label: string, max = 1_000_000) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(`${label} isn't valid.`);
      return n;
    };
    out.pricing = {
      baseFee: money(p.baseFee, "The base fee"),
      perKm: money(p.perKm, "The price per km"),
      minFee: money(p.minFee, "The minimum fee"),
      maxDistanceKm: money(p.maxDistanceKm, "The maximum distance", 500),
      serviceFeePct: money(p.serviceFeePct ?? 0, "The service fee", 50),
      commissionPct: money(p.commissionPct ?? 0, "The platform commission", 90),
      taxPct: money(p.taxPct ?? 0, "The tax", 50),
      vehicleMultiplier: Object.fromEntries(VEHICLES.map((v) => [v, money(p.vehicleMultiplier?.[v] ?? 1, `The ${v} factor`, 10) || 1])),
    };
    if (out.pricing.maxDistanceKm <= 0) throw new BadRequestException("Set a maximum delivery distance.");
    const hours = Array.isArray(b?.hours) ? b.hours : [];
    out.hours = hours
      .map((h: Lean) => ({ day: Number(h?.day), open: String(h?.open ?? ""), close: String(h?.close ?? "") }))
      .filter((h: Lean) => Number.isInteger(h.day) && h.day >= 0 && h.day <= 6 && HHMM.test(h.open) && HHMM.test(h.close) && h.close > h.open);
    out.timeZone = clean(b?.timeZone || "America/Port-au-Prince", 60);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: out.timeZone });
    } catch {
      throw new BadRequestException("Choose a valid time zone.");
    }
    out.autoConfirm = b?.autoConfirm !== false;
    out.restrictions = clean(b?.restrictions, 500);
    out.closure = { closed: b?.closure?.closed === true, message: clean(b?.closure?.message, 300), until: b?.closure?.until ? new Date(b.closure.until) : null };
    return out;
  }

  zoneView(z: Lean, counts?: { couriers: number; online: number; open: number }) {
    return { id: String(z._id), ...Object.fromEntries(["name", "countryCode", "kind", "department", "commune", "center", "radiusKm", "polygon", "active", "closure", "services", "vehicles", "currency", "pricing", "hours", "timeZone", "autoConfirm", "restrictions"].map((k) => [k, z[k]])), ...(counts ?? {}) };
  }

  async adminZones(a: Actor | null) {
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE);
    const rows = (await this.zones.find({}).sort({ countryCode: 1, name: 1 }).lean().exec()) as Lean[];
    const out: Lean[] = [];
    for (const z of rows) {
      const [couriers, online, open] = await Promise.all([
        this.couriers.countDocuments({ status: "approved", zoneIds: z._id }),
        this.couriers.countDocuments({ status: "approved", online: true, zoneIds: z._id }),
        this.orders.countDocuments({ zoneId: z._id, status: { $in: OPEN } }),
      ]);
      out.push(this.zoneView(z, { couriers: Number(couriers), online: Number(online), open: Number(open) }));
    }
    return { items: out, options: this.options(), canManage: this.can(a, DELIVERY_MANAGE) };
  }

  async saveZone(a: Actor | null, id: string | null, body: Lean) {
    const me = this.need(a, DELIVERY_MANAGE);
    const input = this.zoneInput(body);
    const wantActive = body?.active === true;
    if (wantActive) {
      // A zone only goes live with hours set and at least one approved courier (spec: no nationwide activation by default).
      if (!input.hours.length) throw new BadRequestException("Set delivery hours before activating the zone.");
      if (id) {
        const couriers = await this.couriers.countDocuments({ status: "approved", zoneIds: oid(id) });
        if (!Number(couriers)) throw new BadRequestException("Approve at least one courier for this zone before activating it.");
      } else throw new BadRequestException("Save the zone and approve couriers for it before activating it.");
    }
    const now = new Date();
    if (id) {
      const _id = oid(id);
      const r = await this.zones.updateOne({ _id }, { $set: { ...input, active: wantActive, updatedBy: oid(me) }, $push: { history: { action: "updated", by: oid(me), role: "staff", note: wantActive ? "active" : "inactive", at: now } } }).exec();
      if (!r.matchedCount && !r.modifiedCount) throw new NotFoundException("Zone not found.");
    } else {
      await this.zones.create({ ...input, active: false, updatedBy: oid(me), history: [{ action: "created", by: oid(me), role: "staff", at: now }] });
    }
    return this.adminZones(a);
  }

  async adminOrders(a: Actor | null, q: Lean) {
    // Security staff (face photos) also see the delivery they investigate.
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE, IDENTITY_VIEW);
    const f: Lean = {};
    if (q?.status === "open") f.status = { $in: OPEN };
    else if ((STATUS_LABEL as Record<string, string>)[q?.status]) f.status = q.status;
    if (oid(q?.zone)) f.zoneId = oid(q.zone);
    const term = clean(q?.q, 40);
    if (term) f.reference = new RegExp(term.replace(/[^A-Za-z0-9-]/g, ""), "i");
    const page = Math.max(1, Math.floor(Number(q?.page) || 1));
    const size = 25;
    const [total, rows] = await Promise.all([this.orders.countDocuments(f), this.orders.find(f).sort({ createdAt: -1 }).skip((page - 1) * size).limit(size).lean().exec()]);
    const zn = await this.zoneNames((rows as Lean[]).map((o) => o.zoneId));
    return {
      page,
      pageSize: size,
      total: Number(total),
      items: (rows as Lean[]).map((o) => ({ id: String(o._id), reference: o.reference, status: o.status, statusLabel: STATUS_LABEL[o.status as OrderStatus], zone: zn.get(String(o.zoneId)) ?? "", serviceLabel: SERVICE_LABEL[o.service as keyof typeof SERVICE_LABEL], total: o.price?.total, currency: o.price?.currency, createdAt: iso(o.createdAt), courier: Boolean(o.courierId) })),
      stats: await this.stats(),
    };
  }

  async adminOrder(a: Actor | null, id: string) {
    // Security staff (face photos) also see the delivery they investigate.
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE, IDENTITY_VIEW);
    const o = (await this.orders.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!o) throw new NotFoundException("Delivery not found.");
    const courier = o.courierId ? ((await this.couriers.findOne({ _id: o.courierId }).lean().exec()) as Lean | null) : null;
    const zn = await this.zoneNames([o.zoneId]);
    const { code: _c, codeHash: _h, trackHash: _t, ...rest } = o;
    const candidates = OPEN.includes(o.status) && !COURIER_ACTIVE.includes(o.status)
      ? ((await this.couriers.find({ status: "approved", zoneIds: o.zoneId, "vehicle.type": o.vehicle }).limit(50).lean().exec()) as Lean[]).map((c) => ({ id: String(c._id), name: `${c.firstName} ${c.lastName}`, online: Boolean(c.online) }))
      : [];
    return {
      ...this.customerView(rest),
      code: null,
      zone: { id: String(o.zoneId), name: zn.get(String(o.zoneId)) ?? "" },
      courier: courier ? { id: String(courier._id), name: `${courier.firstName} ${courier.lastName}`, phone: courier.phone, vehicle: courier.vehicle } : null,
      proof: o.proof?.at || o.proof?.photo?.key ? { at: iso(o.proof?.at), codeVerified: Boolean(o.proof?.codeVerified), signatureName: o.proof?.signatureName ?? "", photo: Boolean(o.proof?.photo?.key), lat: o.proof?.lat ?? null, lon: o.proof?.lon ?? null } : null,
      fullHistory: (o.history ?? []).map((h: Lean) => ({ action: h.action, role: h.role, note: h.note, at: iso(h.at) })),
      candidates,
      canManage: this.can(a, DELIVERY_MANAGE),
    };
  }

  /** Signed 15-minute link to the delivery proof photo (staff with delivery access only). */
  async adminProofPhoto(a: Actor | null, id: string) {
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE);
    const o = (await this.orders.findOne({ _id: oid(id) }).select("proof").lean().exec()) as Lean | null;
    const photo = o?.proof?.photo;
    if (!photo?.key || !this.files) throw new NotFoundException("No proof photo for this delivery.");
    return this.files.link([photo], photo.key);
  }

  async adminOrderAction(a: Actor | null, id: string, body: Lean, now = new Date()) {
    const me = this.need(a, DELIVERY_MANAGE);
    const o = (await this.orders.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!o) throw new NotFoundException("Delivery not found.");
    const action = String(body?.action ?? "");
    const note = clean(body?.note, 300);
    const push = (act: string) => ({ history: { action: act, by: oid(me), role: "staff", note, at: now } });
    let r: Lean;
    if (action === "confirm") {
      r = await this.orders.updateOne({ _id: o._id, status: "awaiting_confirmation" }, { $set: { status: "confirmed" }, $push: push("confirmed") }).exec();
      if (r.modifiedCount) void this.tellCouriers({ ...o, status: "confirmed" });
    } else if (action === "assign") {
      const c = (await this.couriers.findOne({ _id: oid(body?.courierId), status: "approved" }).lean().exec()) as Lean | null;
      if (!c || !(c.zoneIds ?? []).some((z: unknown) => String(z) === String(o.zoneId)) || c.vehicle?.type !== o.vehicle) throw new BadRequestException("Choose an approved courier of this zone with the right vehicle.");
      r = await this.orders.updateOne({ _id: o._id, status: { $in: ["confirmed", "awaiting_confirmation"] }, courierId: null }, { $set: { status: "courier_assigned", courierId: c._id, assignedAt: now }, $push: push("courier_assigned") }).exec();
      if (r.modifiedCount) void this.notifyCourier(c._id, `New delivery assigned: ${o.reference}`, "Open your courier workspace.", o);
    } else if (action === "unassign") {
      r = await this.orders.updateOne({ _id: o._id, status: { $in: ["courier_assigned", "approaching_pickup"] } }, { $set: { status: "confirmed", courierId: null, courierLocation: null }, $push: push("confirmed") }).exec();
    } else if (action === "cancel") {
      if (!CANCELLABLE.includes(o.status) && o.status !== "picked_up") throw new BadRequestException("This delivery can't be cancelled now.");
      if (note.length < 3) throw new BadRequestException("Give the reason (sent to the customer).");
      r = await this.orders.updateOne({ _id: o._id, status: o.status }, { $set: { status: "cancelled", cancelReason: note, courierLocation: null }, $push: push("cancelled") }).exec();
      if (r.modifiedCount) void this.notify(String(o.customerId), `Delivery ${o.reference} cancelled`, note, o);
    } else if (action === "returned") {
      r = await this.orders.updateOne({ _id: o._id, status: "failed" }, { $set: { status: "returned", courierLocation: null }, $push: push("returned") }).exec();
    } else if (action === "refund") {
      if (o.payment?.status !== "collected") throw new BadRequestException("Nothing was collected for this delivery.");
      if (note.length < 3) throw new BadRequestException("Record how the cash was refunded.");
      r = await this.orders.updateOne({ _id: o._id, "payment.status": "collected" }, { $set: { "payment.status": "refunded" }, $push: push("refunded") }).exec();
    } else throw new BadRequestException("Unknown action.");
    if (!r.modifiedCount) throw new ConflictException("The delivery just changed. Refresh and try again.");
    return this.adminOrder(a, id);
  }

  async adminCouriers(a: Actor | null, q: Lean) {
    this.need(a, COURIERS_REVIEW, DELIVERY_VIEW, DELIVERY_MANAGE);
    const f: Lean = {};
    if (q?.status === "pending") f.status = { $in: ["submitted", "under_review"] };
    else if ((COURIER_STATUS_LABEL as Record<string, string>)[q?.status]) f.status = q.status;
    else f.status = { $ne: "draft" };
    const rows = (await this.couriers.find(f).sort({ submittedAt: -1 }).limit(200).lean().exec()) as Lean[];
    const zn = await this.zoneNames(rows.flatMap((c) => c.zoneIds ?? []));
    const counts = async (s: string[]) => Number(await this.couriers.countDocuments({ status: { $in: s } }));
    return {
      items: rows.map((c) => {
        const v = this.courierView(c, zn);
        return { id: v.id, status: v.status, statusLabel: v.statusLabel, name: `${v.firstName} ${v.lastName}`, area: [v.commune, v.department].filter(Boolean).join(", "), vehicle: v.vehicle?.type, zones: v.zones, online: v.online, submittedAt: v.submittedAt };
      }),
      counts: { pending: await counts(["submitted", "under_review"]), approved: await counts(["approved"]), needs_info: await counts(["needs_info"]), suspended: await counts(["suspended", "deactivated"]) },
      canReview: this.can(a, COURIERS_REVIEW),
    };
  }

  async adminCourier(a: Actor | null, id: string) {
    this.need(a, COURIERS_REVIEW, DELIVERY_VIEW, DELIVERY_MANAGE);
    const c = (await this.couriers.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Courier not found.");
    // The courier's own country first, then the others (a courier may work across a border).
    const zones = ((await this.zones.find({}).select("name active countryCode").sort({ name: 1 }).lean().exec()) as Lean[])
      .map((z) => ({ id: String(z._id), name: z.countryCode && z.countryCode !== c.countryCode ? `${z.name} (${z.countryCode})` : z.name, active: Boolean(z.active), home: z.countryCode === c.countryCode }))
      .sort((a, b) => Number(b.home) - Number(a.home))
      .map(({ home: _h, ...z }) => z);
    const delivered = await this.orders.countDocuments({ courierId: c._id, status: "delivered" });
    return { ...this.courierView(c, new Map(zones.map((z) => [z.id, z.name]))), allZones: zones, delivered: Number(delivered), history: (c.history ?? []).map((h: Lean) => ({ action: h.action, note: h.note, at: iso(h.at) })), canReview: this.can(a, COURIERS_REVIEW) };
  }

  /** Signed 15-minute link to one of the courier's private documents (reviewers only). */
  async courierDocument(a: Actor | null, id: string, key: string) {
    this.need(a, COURIERS_REVIEW);
    const c = (await this.couriers.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!c || !this.files) throw new NotFoundException("Document not found.");
    return this.files.link(c.documents ?? [], String(key ?? ""));
  }

  async reviewCourier(a: Actor | null, id: string, body: Lean, now = new Date()) {
    const me = this.need(a, COURIERS_REVIEW);
    const c = (await this.couriers.findOne({ _id: oid(id) }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Courier not found.");
    const action = String(body?.action ?? "");
    const note = clean(body?.note, 500);
    const allowed: Record<string, [string[], CourierStatus]> = {
      start_review: [["submitted"], "under_review"],
      approve: [["submitted", "under_review"], "approved"],
      needs_info: [["submitted", "under_review"], "needs_info"],
      reject: [["submitted", "under_review", "needs_info"], "rejected"],
      suspend: [["approved"], "suspended"],
      deactivate: [["approved", "suspended"], "deactivated"],
      reactivate: [["suspended", "deactivated"], "approved"],
      zones: [["approved"], "approved"],
    };
    const rule = allowed[action];
    if (!rule) throw new BadRequestException("Unknown action.");
    if (!rule[0].includes(c.status)) throw new BadRequestException(`Not possible while the courier is “${COURIER_STATUS_LABEL[c.status as CourierStatus]}”.`);
    if (["needs_info", "reject", "suspend", "deactivate"].includes(action) && note.length < 3) throw new BadRequestException("Add a note for the courier.");
    const set: Lean = { status: rule[1], reviewedBy: oid(me), reviewNote: note };
    if (action === "approve" || action === "zones" || action === "reactivate") {
      const zoneIds = (Array.isArray(body?.zoneIds) ? body.zoneIds : []).map(oid).filter(Boolean);
      const found = zoneIds.length ? Number(await this.zones.countDocuments({ _id: { $in: zoneIds } })) : 0;
      if (!zoneIds.length || found !== zoneIds.length) throw new BadRequestException("Choose the delivery zones this courier may work in.");
      set.zoneIds = zoneIds;
    }
    if (["suspend", "deactivate"].includes(action)) set.online = false;
    const r = await this.couriers.updateOne({ _id: c._id, status: c.status }, { $set: set, $push: { history: { action, by: oid(me), role: "staff", note, at: now } } }).exec();
    if (!r.modifiedCount) throw new ConflictException("The application just changed. Refresh and try again.");
    if (["suspend", "deactivate"].includes(action)) {
      // Jobs not yet picked up go back to other couriers; packages in hand need a dispatcher.
      await this.orders.updateMany({ courierId: c._id, status: { $in: ["courier_assigned", "approaching_pickup"] } }, { $set: { status: "confirmed", courierId: null, courierLocation: null }, $push: { history: { action: "confirmed", by: oid(me), role: "staff", note: "Courier unavailable; job reopened", at: now } } }).exec();
      const inHand = Number(await this.orders.countDocuments({ courierId: c._id, status: { $in: ["picked_up", "in_transit", "approaching_destination"] } }));
      if (inHand) void this.notifyStaff([DELIVERY_MANAGE], `Courier ${action === "suspend" ? "suspended" : "deactivated"} with ${inHand} package(s) in hand`, `${c.firstName} ${c.lastName}`, `/admin/map/delivery/couriers/${String(c._id)}`);
    }
    const label: Record<string, string> = { approve: "Your courier application was approved", needs_info: "More information is needed for your courier application", reject: "Your courier application was not approved", suspend: "Your courier account was suspended", deactivate: "Your courier account was deactivated", reactivate: "Your courier account is active again", zones: "Your delivery zones were updated" };
    if (label[action]) void this.notifyCourier(c._id, label[action], note, null);
    return this.adminCourier(a, id);
  }

  async adminStats(a: Actor | null) {
    this.need(a, DELIVERY_VIEW, DELIVERY_MANAGE, COURIERS_REVIEW);
    return this.stats();
  }

  /** Real numbers for the Maps overview. */
  async stats() {
    const c = async (m: Model<any>, f: Lean) => Number(await m.countDocuments(f));
    const delivered = (await this.orders.find({ status: "delivered" }).select("price").lean().exec()) as Lean[];
    const revenue: Record<string, number> = {};
    const commission: Record<string, number> = {};
    for (const o of delivered) {
      revenue[o.price.currency] = (revenue[o.price.currency] ?? 0) + (o.price.total ?? 0);
      commission[o.price.currency] = (commission[o.price.currency] ?? 0) + (o.price.platformCommission ?? 0) + (o.price.serviceFee ?? 0);
    }
    return {
      zonesActive: await c(this.zones, { active: true }),
      couriersApproved: await c(this.couriers, { status: "approved" }),
      couriersOnline: await c(this.couriers, { status: "approved", online: true }),
      applicationsPending: await c(this.couriers, { status: { $in: ["submitted", "under_review"] } }),
      active: await c(this.orders, { status: { $in: OPEN } }),
      delivered: delivered.length,
      cancelled: await c(this.orders, { status: "cancelled" }),
      failed: await c(this.orders, { status: { $in: ["failed", "returned"] } }),
      revenue,
      platformIncome: commission,
    };
  }

  /* ======================================================== notifications */

  private async notify(userId: string, title: string, message: string, o: Lean) {
    if (!this.notifications || !Types.ObjectId.isValid(userId)) return;
    try {
      await this.notifications.create({ recipientId: userId, type: "SYSTEM", title, message, link: `/map?delivery=${String(o._id)}`, entityId: String(o._id), entityType: "delivery_order" } as any);
    } catch (e) {
      this.logger.warn(`notify failed: ${String(e)}`);
    }
  }

  private async notifyCourier(courierId: unknown, title: string, message: string, o: Lean | null) {
    const c = (await this.couriers.findOne({ _id: courierId }).select("userId").lean().exec()) as Lean | null;
    if (c && this.notifications) {
      try {
        await this.notifications.create({ recipientId: String(c.userId), type: "SYSTEM", title, message, link: "/map?courier=1", entityId: o ? String(o._id) : String(courierId), entityType: o ? "delivery_order" : "delivery_courier" } as any);
      } catch {
        /* best effort */
      }
    }
  }

  /** Online couriers of the zone hear about a new job. */
  private async tellCouriers(o: Lean) {
    const list = (await this.couriers.find({ status: "approved", online: true, zoneIds: o.zoneId, "vehicle.type": o.vehicle }).select("_id").limit(50).lean().exec()) as Lean[];
    for (const c of list) await this.notifyCourier(c._id, `New delivery job ${o.reference}`, `${o.price?.distanceKm ?? "?"} km · you earn ${o.price?.courierEarnings} ${o.price?.currency}`, o);
  }

  private async notifyStaff(perms: string[], title: string, message: string, link: string) {
    const User = this.connection?.models["User"];
    if (!User || !this.notifications) return;
    try {
      const Role = this.connection?.models["AdminRole"];
      const roleIds = Role ? ((await Role.find({ isActive: true, permissions: { $in: perms } }).select("_id").lean().exec()) as Lean[]).map((r) => r._id) : [];
      const users = (await User.find({ isActive: { $ne: false }, $or: [{ role: "super_admin" }, { isSuperAdmin: true }, ...(roleIds.length ? [{ adminRoleId: { $in: roleIds } }] : [])] }).select("_id").limit(50).lean().exec()) as Lean[];
      for (const u of users) await this.notifications.create({ recipientId: String(u._id), type: "SYSTEM", title, message, link, entityType: "delivery" } as any);
    } catch (e) {
      this.logger.warn(`staff notify failed: ${String(e)}`);
    }
  }
}
