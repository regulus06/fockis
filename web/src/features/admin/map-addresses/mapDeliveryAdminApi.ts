import { api } from "../../../api/api";

/* ============================================================================
   FOCKIS DELIVERY ADMINISTRATION (apps/api/src/map/delivery/delivery.controller.ts,
   /admin/map/delivery/*). The API checks every permission again:
   map.delivery.view, map.delivery.manage, map.couriers.review.
============================================================================ */

export type ZoneKind = "country" | "department" | "commune" | "radius" | "polygon";
export type Option = { value: string; label: string };

export interface ZonePricing {
  baseFee: number;
  perKm: number;
  minFee: number;
  maxDistanceKm: number;
  serviceFeePct: number;
  commissionPct: number;
  taxPct: number;
  vehicleMultiplier: Record<string, number>;
}

export interface DeliveryZone {
  id: string;
  name: string;
  countryCode: string;
  kind: ZoneKind;
  department: string;
  commune: string;
  center: { lat: number; lon: number } | null;
  radiusKm: number | null;
  polygon: number[][];
  active: boolean;
  closure: { closed: boolean; message: string; until: string | null };
  services: string[];
  vehicles: string[];
  currency: string;
  pricing: ZonePricing;
  hours: { day: number; open: string; close: string }[];
  timeZone: string;
  autoConfirm: boolean;
  restrictions: string;
  couriers?: number;
  online?: number;
  open?: number;
}

export interface DeliveryStats {
  zonesActive: number;
  couriersApproved: number;
  couriersOnline: number;
  applicationsPending: number;
  active: number;
  delivered: number;
  cancelled: number;
  failed: number;
  revenue: Record<string, number>;
  platformIncome: Record<string, number>;
}

export interface ZonesResponse {
  items: DeliveryZone[];
  options: { services: Option[]; vehicles: (Option & { maxKg: number })[]; currencies?: string[] };
  canManage: boolean;
}

export interface AdminOrderRow {
  id: string;
  reference: string;
  status: string;
  statusLabel: string;
  zone: string;
  serviceLabel: string;
  total: number;
  currency: string;
  createdAt: string | null;
  courier: boolean;
}

export interface Stop {
  lat: number;
  lon: number;
  address?: string;
  landmark?: string;
  instructions?: string;
  fockisId?: string;
  name?: string;
  phone?: string;
}

export interface AdminOrder {
  id: string;
  reference: string;
  status: string;
  statusLabel: string;
  serviceLabel: string;
  vehicle: string;
  pickup: Stop;
  dropoff: Stop;
  package: { category: string; label: string; description?: string; weightKg?: number | null };
  scheduledFor: string | null;
  price: { currency: string; distanceKm: number; deliveryFee: number; serviceFee: number; tax: number; total: number; platformCommission: number; courierEarnings: number };
  payment: { method: string; status: string };
  canCancel: boolean;
  failureReason: string;
  cancelReason: string;
  createdAt: string | null;
  zone: { id: string; name: string };
  courier: { id: string; name: string; phone: string; vehicle: { type?: string; plate?: string } } | null;
  proof: { at: string | null; codeVerified: boolean; signatureName: string; photo: boolean; lat: number | null; lon: number | null } | null;
  fullHistory: { action: string; role: string; note: string; at: string | null }[];
  candidates: { id: string; name: string; online: boolean }[];
  canManage: boolean;
}

export interface AdminCourierRow {
  id: string;
  status: string;
  statusLabel: string;
  name: string;
  area: string;
  vehicle: string;
  zones: { id: string; name: string }[];
  online: boolean;
  submittedAt: string | null;
}

export interface AdminCourier {
  id: string;
  status: string;
  statusLabel: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  countryCode: string;
  department: string;
  commune: string;
  vehicle: { type?: string; make?: string; model?: string; color?: string; plate?: string };
  documents: { kind: string; label: string; name: string; key: string; at: string | null }[];
  emergencyContact: { name: string; phone: string };
  availability: string;
  payoutMethod: string;
  zones: { id: string; name: string }[];
  online: boolean;
  reviewNote: string;
  submittedAt: string | null;
  allZones: { id: string; name: string; active: boolean }[];
  delivered: number;
  history: { action: string; note: string; at: string | null }[];
  canReview: boolean;
}

export interface FaceSettings {
  enabled: boolean;
  customerOnOrder: boolean;
  courierSteps: string[];
  retentionDays: number;
  updatedAt: string | null;
  limits: { min: number; max: number };
  steps: Option[];
  stored: number;
  held: number;
  consentVersion: string;
  consentText: string;
  canManage: boolean;
}

export interface OrderFaces {
  canView: boolean;
  retentionDays: number;
  items: { id: string; role: "customer" | "courier"; step: string; stepLabel: string; takenAt: string | null; deleted: boolean; deletedAt: string | null; deletesAt: string | null; held: boolean; holdNote: string; views: number }[];
}

const A = "/admin/map/delivery";
const e = encodeURIComponent;

export const deliveryAdminApi = {
  stats: async () => (await api.get<DeliveryStats>(`${A}/stats`)).data,
  zones: async () => (await api.get<ZonesResponse>(`${A}/zones`)).data,
  createZone: async (body: Partial<DeliveryZone>) => (await api.post<ZonesResponse>(`${A}/zones`, body)).data,
  updateZone: async (id: string, body: Partial<DeliveryZone>) => (await api.put<ZonesResponse>(`${A}/zones/${e(id)}`, body)).data,
  orders: async (q: Record<string, string | number>) =>
    (await api.get<{ page: number; pageSize: number; total: number; items: AdminOrderRow[]; stats: DeliveryStats }>(`${A}/orders`, { params: q })).data,
  order: async (id: string) => (await api.get<AdminOrder>(`${A}/orders/${e(id)}`)).data,
  proofPhoto: async (id: string) => (await api.get<{ url: string }>(`${A}/orders/${e(id)}/proof-photo`)).data,
  orderAction: async (id: string, body: { action: string; note?: string; courierId?: string }) => (await api.post<AdminOrder>(`${A}/orders/${e(id)}/action`, body)).data,
  couriers: async (q: Record<string, string>) =>
    (await api.get<{ items: AdminCourierRow[]; counts: Record<"pending" | "approved" | "needs_info" | "suspended", number>; canReview: boolean }>(`${A}/couriers`, { params: q })).data,
  courier: async (id: string) => (await api.get<AdminCourier>(`${A}/couriers/${e(id)}`)).data,
  document: async (id: string, key: string) => (await api.get<{ url: string }>(`${A}/couriers/${e(id)}/document`, { params: { key } })).data,
  faceSettings: async () => (await api.get<FaceSettings>(`${A}/face-settings`)).data,
  saveFaceSettings: async (body: Pick<FaceSettings, "enabled" | "customerOnOrder" | "courierSteps" | "retentionDays">) => (await api.put<FaceSettings>(`${A}/face-settings`, body)).data,
  orderFaces: async (id: string) => (await api.get<OrderFaces>(`${A}/orders/${e(id)}/faces`)).data,
  openFace: async (id: string, photoId: string) => (await api.get<{ url: string }>(`${A}/orders/${e(id)}/faces/${e(photoId)}`)).data,
  holdFace: async (id: string, photoId: string, body: { hold: boolean; note?: string }) => (await api.post<OrderFaces>(`${A}/orders/${e(id)}/faces/${e(photoId)}/hold`, body)).data,
  review: async (id: string, body: { action: string; note?: string; zoneIds?: string[] }) => (await api.post<AdminCourier>(`${A}/couriers/${e(id)}/review`, body)).data,
};
