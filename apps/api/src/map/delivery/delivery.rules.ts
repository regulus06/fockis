/* ============================================================================
   FOCKIS DELIVERY — rules without a database: zones, pricing, statuses.
============================================================================ */

import { haversineMeters } from "../geo/geo-utils";

export const SERVICES = ["package", "document", "business", "restaurant", "grocery", "shop_order"] as const;
export type DeliveryService = (typeof SERVICES)[number];
export const SERVICE_LABEL: Record<DeliveryService, string> = {
  package: "Personal package",
  document: "Documents",
  business: "Business delivery",
  restaurant: "Restaurant order",
  grocery: "Groceries",
  shop_order: "Fockis Shop order",
};

export const VEHICLES = ["motorcycle", "bicycle", "car"] as const;
export type Vehicle = (typeof VEHICLES)[number];
export const VEHICLE_LABEL: Record<Vehicle, string> = { motorcycle: "Motorcycle", bicycle: "Bicycle", car: "Car" };
/** Heaviest package each vehicle takes (kg). */
export const VEHICLE_MAX_KG: Record<Vehicle, number> = { bicycle: 10, motorcycle: 25, car: 100 };
/** Travel mode used to measure the road distance. */
export const VEHICLE_ROUTING: Record<Vehicle, "motorcycle" | "bicycle" | "driving"> = { motorcycle: "motorcycle", bicycle: "bicycle", car: "driving" };

export const PACKAGE_CATEGORIES = ["documents", "small_parcel", "medium_parcel", "large_parcel", "food", "groceries", "electronics", "clothing", "medicine_otc", "other"] as const;
export const PACKAGE_LABEL: Record<(typeof PACKAGE_CATEGORIES)[number], string> = {
  documents: "Documents / envelope",
  small_parcel: "Small parcel",
  medium_parcel: "Medium parcel",
  large_parcel: "Large parcel",
  food: "Prepared food",
  groceries: "Groceries",
  electronics: "Electronics",
  clothing: "Clothing",
  medicine_otc: "Non-prescription medicine",
  other: "Other",
};
/** Never accepted, whatever the zone. */
export const PROHIBITED = ["weapons", "ammunition", "explosives", "drugs", "prescription_medicine", "cash", "hazardous", "live_animals"] as const;
export const PROHIBITED_LABEL: Record<(typeof PROHIBITED)[number], string> = {
  weapons: "Weapons",
  ammunition: "Ammunition",
  explosives: "Explosives or fireworks",
  drugs: "Illegal drugs",
  prescription_medicine: "Prescription medicine",
  cash: "Cash or bank cards",
  hazardous: "Fuel, gas or hazardous materials",
  live_animals: "Live animals",
};

export const CURRENCIES = ["HTG", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];
/** Only cash on delivery is operational; online methods need merchant approval first. */
export const PAYMENT_METHODS = ["cash"] as const;

export const ORDER_STATUSES = [
  "requested",
  "awaiting_confirmation",
  "confirmed",
  "courier_assigned",
  "approaching_pickup",
  "picked_up",
  "in_transit",
  "approaching_destination",
  "delivered",
  "failed",
  "cancelled",
  "returned",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const STATUS_LABEL: Record<OrderStatus, string> = {
  requested: "Requested",
  awaiting_confirmation: "Awaiting confirmation",
  confirmed: "Confirmed — finding a courier",
  courier_assigned: "Courier assigned",
  approaching_pickup: "Courier on the way to pickup",
  picked_up: "Picked up",
  in_transit: "In transit",
  approaching_destination: "Arriving soon",
  delivered: "Delivered",
  failed: "Delivery failed",
  cancelled: "Cancelled",
  returned: "Returned to sender",
};
/** A courier is responsible for the package. */
export const COURIER_ACTIVE: OrderStatus[] = ["courier_assigned", "approaching_pickup", "picked_up", "in_transit", "approaching_destination"];
export const OPEN: OrderStatus[] = ["requested", "awaiting_confirmation", "confirmed", ...COURIER_ACTIVE];
/** The customer can still cancel (the package hasn't been picked up). */
export const CANCELLABLE: OrderStatus[] = ["requested", "awaiting_confirmation", "confirmed", "courier_assigned", "approaching_pickup"];
/** Courier moves: from → allowed next. */
export const COURIER_NEXT: Partial<Record<OrderStatus, OrderStatus[]>> = {
  courier_assigned: ["approaching_pickup", "picked_up"],
  approaching_pickup: ["picked_up"],
  picked_up: ["in_transit", "approaching_destination", "delivered", "failed"],
  in_transit: ["approaching_destination", "delivered", "failed"],
  approaching_destination: ["delivered", "failed"],
  failed: ["returned"],
};

export const COURIER_STATUSES = ["draft", "submitted", "under_review", "needs_info", "approved", "rejected", "suspended", "deactivated"] as const;
export type CourierStatus = (typeof COURIER_STATUSES)[number];
export const COURIER_STATUS_LABEL: Record<CourierStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  needs_info: "More information required",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
  deactivated: "Deactivated",
};
export const DOCUMENT_KINDS = ["id", "license", "vehicle_registration", "photo"] as const;
export const DOCUMENT_LABEL: Record<(typeof DOCUMENT_KINDS)[number], string> = {
  id: "Identity document",
  license: "Driving licence",
  vehicle_registration: "Vehicle registration",
  photo: "Profile photo",
};
export const PAYOUT_METHODS = ["cash", "moncash", "natcash", "bank"] as const;

/* ------------------------------------------------------------------- zones */

export interface Hours {
  day: number;
  open: string;
  close: string;
}
export interface Zone {
  _id?: unknown;
  name: string;
  countryCode: string;
  kind: "country" | "department" | "commune" | "radius" | "polygon";
  department?: string;
  commune?: string;
  center?: { lat: number; lon: number } | null;
  radiusKm?: number | null;
  /** [[lon, lat], …] closed or open ring. */
  polygon?: number[][];
  active: boolean;
  closure?: { closed: boolean; message?: string; until?: Date | string | null };
  services: string[];
  vehicles: string[];
  currency: Currency;
  pricing: Pricing;
  /** Weekly hours in the zone's time zone; empty = no delivery hours set (closed). */
  hours: Hours[];
  timeZone: string;
  autoConfirm: boolean;
  restrictions?: string;
}
export interface Pricing {
  baseFee: number;
  perKm: number;
  minFee: number;
  maxDistanceKm: number;
  serviceFeePct: number;
  commissionPct: number;
  taxPct: number;
  vehicleMultiplier: Partial<Record<Vehicle, number>>;
}

const norm = (s?: string) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Ray casting; ring is [[lon, lat], …]. */
export function inPolygon(p: { lat: number; lon: number }, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export interface Area {
  lat: number;
  lon: number;
  countryCode?: string;
  department?: string;
  commune?: string;
}

/** Is this point inside the zone? (Department / commune names come from reverse geocoding.) */
export function inZone(z: Zone, a: Area) {
  if (a.countryCode && z.countryCode && a.countryCode.toUpperCase() !== z.countryCode.toUpperCase()) return false;
  switch (z.kind) {
    case "country":
      return Boolean(a.countryCode) && a.countryCode!.toUpperCase() === z.countryCode.toUpperCase();
    case "department":
      return Boolean(a.department) && norm(a.department) === norm(z.department);
    case "commune":
      return Boolean(a.commune) && norm(a.commune) === norm(z.commune);
    case "radius":
      return Boolean(z.center && z.radiusKm) && haversineMeters(a, z.center!) <= z.radiusKm! * 1000;
    case "polygon":
      return (z.polygon?.length ?? 0) >= 3 && inPolygon(a, z.polygon!);
    default:
      return false;
  }
}

/** Specific zones first (polygon, radius, commune, department, country). */
export const ZONE_RANK: Record<Zone["kind"], number> = { polygon: 0, radius: 1, commune: 2, department: 3, country: 4 };

export function localDayTime(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), time: `${get("hour")}:${get("minute")}` };
}

export function zoneOpenAt(z: Zone, at: Date) {
  if (z.closure?.closed && (!z.closure.until || new Date(z.closure.until).getTime() > at.getTime())) return false;
  const { day, time } = localDayTime(at, z.timeZone || "America/Port-au-Prince");
  return (z.hours ?? []).some((h) => h.day === day && h.open <= time && time < h.close);
}

/* ----------------------------------------------------------------- pricing */

const round = (v: number, c: Currency) => (c === "HTG" ? Math.round(v) : Math.round(v * 100) / 100);

export interface PriceBreakdown {
  currency: Currency;
  distanceKm: number;
  baseFee: number;
  distanceFee: number;
  vehicleMultiplier: number;
  deliveryFee: number;
  serviceFee: number;
  tax: number;
  discount: number;
  total: number;
  platformCommission: number;
  courierEarnings: number;
}

/**
 * Delivery fee = max(minimum, base + per km × distance) × vehicle factor.
 * Service fee and tax are added on top; the courier earns the delivery fee
 * minus the platform commission.
 */
export function price(z: Zone, vehicle: Vehicle, distanceKm: number, discount = 0): PriceBreakdown {
  const c = z.currency;
  const p = z.pricing;
  const mult = p.vehicleMultiplier?.[vehicle] ?? 1;
  const km = Math.round(distanceKm * 10) / 10;
  const distanceFee = round(p.perKm * km, c);
  const deliveryFee = round(Math.max(p.minFee, p.baseFee + distanceFee) * mult, c);
  const serviceFee = round((deliveryFee * p.serviceFeePct) / 100, c);
  const disc = Math.min(round(discount, c), deliveryFee + serviceFee);
  const tax = round(((deliveryFee + serviceFee - disc) * (p.taxPct ?? 0)) / 100, c);
  const total = round(deliveryFee + serviceFee - disc + tax, c);
  const platformCommission = round((deliveryFee * p.commissionPct) / 100, c);
  return { currency: c, distanceKm: km, baseFee: round(p.baseFee, c), distanceFee, vehicleMultiplier: mult, deliveryFee, serviceFee, tax, discount: disc, total, platformCommission, courierEarnings: round(deliveryFee - platformCommission, c) };
}
