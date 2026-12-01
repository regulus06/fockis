import { api } from "../../../api/api";

/* ============================================================================
   MAPS ADMINISTRATION — overview, feature availability, road reports
   (apps/api/src/map/ops/map-ops.controller.ts). The API checks every
   permission again: map.admin.view, map.reports.view, map.reports.moderate;
   availability changes are for the Super Admin only.
============================================================================ */

export type Stage = "disabled" | "internal" | "beta" | "public" | "suspended";
export type ReportStatus = "reported" | "under_review" | "verified" | "resolved" | "expired" | "rejected";

export interface MapsOverview {
  stats: {
    addresses: number | null;
    addressesVerified: number | null;
    addressesPending: number | null;
    placesApproved: number | null;
    placesPending: number | null;
    placesRejected: number | null;
    savedRoutes: number | null;
    reports: Record<"open" | "reported" | "under_review" | "verified" | "resolved" | "expired" | "rejected", number>;
  };
  haiti: { feature: string; label: string; stage: Stage; stageLabel: string; source: string }[];
  notTracked: string[];
  /** Delivery figures; null without delivery access. */
  delivery: import("./mapDeliveryAdminApi").DeliveryStats | null;
  can: { reports: boolean; addresses: boolean; availability: boolean; manageAvailability: boolean; delivery: boolean };
}

export interface AvailabilityAdmin {
  canManage: boolean;
  features: { feature: string; label: string; implemented: boolean; defaultStage: Stage }[];
  stages: { stage: Stage; label: string }[];
  haitiDepartments: string[];
  countries: string[];
  settings: { id: string; countryCode: string; region: string; feature: string; stage: Stage; message: string; updatedAt: string }[];
}

export interface AdminReport {
  id: string;
  category: string;
  label: string;
  description: string;
  roadName: string;
  lat: number;
  lon: number;
  status: ReportStatus;
  statusLabel: string;
  verified: boolean;
  condition: boolean;
  reportedAt: string | null;
  expiresAt: string | null;
  confirmations: number;
  countryCode: string;
  department: string;
  commune: string;
  accuracyM: number | null;
  expectedHours: number | null;
  reporter: string;
  reporterId: string;
  gone: number;
  reviewNote: string;
  reviewedAt: string | null;
  history: { action: string; note: string; at: string | null; by: string }[];
}
export interface AdminReportDetail extends AdminReport {
  nearby: { id: string; label: string; lat: number; lon: number; statusLabel: string; status: ReportStatus }[];
}

const A = "/admin/map";

export const mapOpsAdminApi = {
  overview: async () => (await api.get<MapsOverview>(`${A}/overview`)).data,
  availability: async () => (await api.get<AvailabilityAdmin>(`${A}/availability`)).data,
  setAvailability: async (body: { countryCode: string; regionKind?: string; regionName?: string; feature: string; stage: Stage; message?: string }) =>
    (await api.put<AvailabilityAdmin>(`${A}/availability`, body)).data,
  clearAvailability: async (id: string) => (await api.delete<AvailabilityAdmin>(`${A}/availability/${encodeURIComponent(id)}`)).data,
  reports: async (q: Record<string, string | number>) =>
    (await api.get<{ page: number; pageSize: number; total: number; items: AdminReport[]; counts: MapsOverview["stats"]["reports"]; canModerate: boolean }>(`${A}/reports`, { params: q })).data,
  report: async (id: string) => (await api.get<AdminReportDetail>(`${A}/reports/${encodeURIComponent(id)}`)).data,
  review: async (id: string, body: { action: string; note?: string; hours?: number }) => (await api.post<AdminReportDetail>(`${A}/reports/${encodeURIComponent(id)}/review`, body)).data,
};
