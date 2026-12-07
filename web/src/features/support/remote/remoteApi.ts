import api from "../../../api/api";

export type Eligibility = { eligible: boolean; reason: "" | "sign_in" | "adults_only" | "date_of_birth_needed" };

export interface RemoteInfo {
  appReleased: boolean;
  releases: { os: string; version: string; releasedAt: string; sizeBytes: number; url: string; publisher: string; notes: string }[];
  platforms: { os: string; label: string; phase: number; status: "available" | "coming_soon"; planned: string[]; note: string }[];
  eligibility: Eligibility;
  counts: { devices: number; pendingRequests: number; activeSessions: number };
  options: {
    deviceTypes: string[];
    os: { value: string; label: string }[];
    assistTypes: { value: string; label: string }[];
    communication: string[];
    permissions: { value: string; label: string }[];
  };
}

export interface RemoteDevice {
  id: string;
  name: string;
  type: string;
  os: string;
  osLabel: string;
  osVersion: string;
  appVersion: string;
  registeredAt: string;
  lastConnectedAt: string | null;
  connection: "app_not_installed" | "never_connected" | "offline";
  activeSession: boolean;
}

export type AccessGroup = "pending" | "approved" | "active" | "completed" | "declined" | "expired" | "revoked";

export interface AccessRequest {
  id: string;
  reference: string;
  group: AccessGroup;
  status: string;
  technician: { name: string; role: string; verified: boolean };
  caseId: string;
  caseReference: string;
  device: { id: string; name: string; osLabel: string; removed: boolean } | null;
  serviceCategory: string;
  reason: string;
  permissions: { value: string; label: string }[];
  approvedPermissions: string[];
  durationMinutes: number;
  expiresAt: string;
  agreementVersion: string;
  decidedAt: string | null;
  createdAt: string;
}

const R = "/services-support/remote";

/** Fockis Remote Assist — customer side. */
export const remoteApi = {
  info: async () => (await api.get<RemoteInfo>(`${R}/info`)).data,
  devices: async () => (await api.get<{ items: RemoteDevice[]; max: number }>(`${R}/devices`)).data,
  register: async (b: { name: string; type: string; os: string; osVersion: string }) => (await api.post<{ items: RemoteDevice[]; max: number }>(`${R}/devices`, b)).data,
  rename: async (id: string, name: string) => (await api.patch<{ items: RemoteDevice[]; max: number }>(`${R}/devices/${id}`, { name })).data,
  remove: async (id: string) => (await api.delete<{ items: RemoteDevice[]; max: number }>(`${R}/devices/${id}`)).data,
  access: async () => (await api.get<{ items: AccessRequest[]; counts: Record<AccessGroup, number> }>(`${R}/access-requests`)).data,
  decide: async (id: string, action: "approve" | "decline" | "request_info" | "report" | "revoke", b: { permissions?: string[]; message?: string } = {}) =>
    (await api.post<{ items: AccessRequest[]; counts: Record<AccessGroup, number> }>(`${R}/access-requests/${id}/${action}`, b)).data,
};

export function apiError(e: unknown, fallback: string) {
  const r = (e as { response?: { data?: { message?: unknown } } })?.response;
  if (!r) return fallback;
  const m = r.data?.message;
  return Array.isArray(m) ? String(m[0] ?? fallback) : typeof m === "string" && m.trim() ? m : fallback;
}
