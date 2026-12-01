import { Schema } from "mongoose";

import { COURIER_STATUSES, CURRENCIES, ORDER_STATUSES } from "./delivery.rules";

const OID = Schema.Types.ObjectId;
const Point = new Schema({ lat: { type: Number, required: true }, lon: { type: Number, required: true } }, { _id: false });
const Event = new Schema(
  { action: { type: String, required: true }, by: { type: OID, default: null }, role: { type: String, default: "" }, note: { type: String, default: "" }, at: { type: Date, default: () => new Date() } },
  { _id: false },
);
const FileRef = new Schema({ kind: { type: String, default: "" }, key: String, name: String, mimeType: String, size: Number, at: { type: Date, default: () => new Date() } }, { _id: false });

/* ============================================================== zones */

export const DeliveryZoneSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 120 },
    countryCode: { type: String, required: true, uppercase: true, maxlength: 2 },
    kind: { type: String, enum: ["country", "department", "commune", "radius", "polygon"], required: true },
    department: { type: String, default: "" },
    commune: { type: String, default: "" },
    center: { type: Point, default: null },
    radiusKm: { type: Number, default: null },
    polygon: { type: [[Number]], default: [] },
    active: { type: Boolean, default: false },
    closure: { closed: { type: Boolean, default: false }, message: { type: String, default: "" }, until: { type: Date, default: null } },
    services: { type: [String], default: [] },
    vehicles: { type: [String], default: [] },
    currency: { type: String, enum: CURRENCIES, default: "HTG" },
    pricing: {
      baseFee: { type: Number, default: 0 },
      perKm: { type: Number, default: 0 },
      minFee: { type: Number, default: 0 },
      maxDistanceKm: { type: Number, default: 10 },
      serviceFeePct: { type: Number, default: 0 },
      commissionPct: { type: Number, default: 0 },
      taxPct: { type: Number, default: 0 },
      vehicleMultiplier: { type: Schema.Types.Mixed, default: {} },
    },
    hours: { type: [new Schema({ day: Number, open: String, close: String }, { _id: false })], default: [] },
    timeZone: { type: String, default: "America/Port-au-Prince" },
    autoConfirm: { type: Boolean, default: true },
    restrictions: { type: String, default: "" },
    updatedBy: { type: OID, default: null },
    history: { type: [Event], default: [] },
  },
  { collection: "delivery_zones", timestamps: true },
);
DeliveryZoneSchema.index({ countryCode: 1, active: 1 });

/* ============================================================ couriers */

export const CourierSchema = new Schema(
  {
    userId: { type: OID, ref: "User", required: true, unique: true },
    status: { type: String, enum: COURIER_STATUSES, default: "draft" },
    firstName: { type: String, default: "" },
    lastName: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    countryCode: { type: String, default: "HT" },
    department: { type: String, default: "" },
    commune: { type: String, default: "" },
    vehicle: { type: { type: String, default: "motorcycle" }, make: String, model: String, color: String, plate: String },
    documents: { type: [FileRef], default: [] },
    emergencyContact: { name: { type: String, default: "" }, phone: { type: String, default: "" } },
    availability: { type: String, default: "" },
    /** Preferred payout provider only — no account numbers are stored here. */
    payoutMethod: { type: String, default: "cash" },
    /** Zones the courier was approved for (set by reviewers). */
    zoneIds: { type: [OID], default: [] },
    online: { type: Boolean, default: false },
    onlineAt: { type: Date, default: null },
    reviewNote: { type: String, default: "" },
    reviewedBy: { type: OID, default: null },
    submittedAt: { type: Date, default: null },
    history: { type: [Event], default: [] },
  },
  { collection: "delivery_couriers", timestamps: true },
);
CourierSchema.index({ status: 1, online: 1 });

/* ============================================================== orders */

const Stop = new Schema(
  {
    lat: { type: Number, required: true },
    lon: { type: Number, required: true },
    address: { type: String, default: "" },
    fockisId: { type: String, default: "" },
    landmark: { type: String, default: "" },
    instructions: { type: String, default: "" },
    name: { type: String, default: "" },
    phone: { type: String, default: "" },
  },
  { _id: false },
);

export const DeliveryOrderSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    customerId: { type: OID, ref: "User", required: true },
    /** One submission = one order, even if the button is pressed twice. */
    idempotencyKey: { type: String, required: true },
    zoneId: { type: OID, required: true },
    service: { type: String, required: true },
    vehicle: { type: String, required: true },
    pickup: { type: Stop, required: true },
    dropoff: { type: Stop, required: true },
    package: {
      category: { type: String, required: true },
      description: { type: String, default: "" },
      weightKg: { type: Number, default: null },
      lengthCm: { type: Number, default: null },
      widthCm: { type: Number, default: null },
      heightCm: { type: Number, default: null },
    },
    scheduledFor: { type: Date, default: null },
    payment: { method: { type: String, default: "cash" }, status: { type: String, enum: ["unpaid", "collected", "refunded"], default: "unpaid" }, collectedAt: { type: Date, default: null } },
    price: {
      currency: { type: String, enum: CURRENCIES, required: true },
      distanceKm: Number,
      baseFee: Number,
      distanceFee: Number,
      vehicleMultiplier: Number,
      deliveryFee: Number,
      serviceFee: Number,
      tax: Number,
      discount: Number,
      total: Number,
      platformCommission: Number,
      courierEarnings: Number,
    },
    status: { type: String, enum: ORDER_STATUSES, default: "requested" },
    courierId: { type: OID, default: null },
    declinedBy: { type: [OID], default: [] },
    assignedAt: { type: Date, default: null },
    /** The 6-digit code the recipient gives the courier: shown to the customer only, checked by hash. */
    code: { type: String, default: null },
    codeHash: { type: String, required: true },
    proof: {
      codeVerified: { type: Boolean, default: false },
      photo: { type: FileRef, default: null },
      signatureName: { type: String, default: "" },
      at: { type: Date, default: null },
      lat: { type: Number, default: null },
      lon: { type: Number, default: null },
    },
    failureReason: { type: String, default: "" },
    cancelReason: { type: String, default: "" },
    /** Latest courier position, kept only while the courier carries the order. */
    courierLocation: { lat: Number, lon: Number, accuracyM: Number, at: Date },
    trackHash: { type: String, default: null },
    trackExpiresAt: { type: Date, default: null },
    history: { type: [Event], default: [] },
  },
  { collection: "delivery_orders", timestamps: true },
);
DeliveryOrderSchema.index({ customerId: 1, idempotencyKey: 1 }, { unique: true });
DeliveryOrderSchema.index({ status: 1, zoneId: 1, createdAt: -1 });
DeliveryOrderSchema.index({ courierId: 1, status: 1 });
DeliveryOrderSchema.index({ trackHash: 1 }, { sparse: true });

export const DELIVERY_MODELS = { zone: "DeliveryZone", courier: "DeliveryCourier", order: "DeliveryOrder" } as const;
export const DELIVERY_SCHEMAS = [
  { name: DELIVERY_MODELS.zone, schema: DeliveryZoneSchema },
  { name: DELIVERY_MODELS.courier, schema: CourierSchema },
  { name: DELIVERY_MODELS.order, schema: DeliveryOrderSchema },
];
