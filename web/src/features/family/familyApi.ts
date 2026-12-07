import api from "../../api/api";
import { reauthHeaders, securityAdminApi } from "../admin/security/securityAdminApi";

export type FeatureKey =
  | "feed" | "waves" | "live" | "meetings" | "messages" | "groups" | "events" | "marketplace"
  | "news" | "organizations" | "academy" | "careers" | "website_studio" | "payments" | "subscriptions";
export type RestrictionState = "allowed" | "restricted" | "requires_approval";
export type EffectiveState = RestrictionState | "temporarily_allowed";

export interface FamilyRequest {
  id: string;
  type: "feature_access" | "restriction_review" | "safety_help";
  feature: string;
  message: string;
  status: string;
  duration: string;
  teenName: string;
  teenId: string;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
}

export interface FamilyMe {
  ageGroup: "teen" | "adult" | "under_minimum" | "unknown";
  role: "guardian" | "adult" | "teen" | "not_eligible" | "unknown";
  features: FeatureKey[];
  webPaths: Record<FeatureKey, string[]>;
  guardian?: { active: boolean; since: string } | null;
  incoming?: number;
  counts?: { supervised: number; pendingInvitations: number; pendingApprovals: number; alerts: number; incoming: number };
  teen?: {
    guardians: { linkId: string; name: string; username: string; relationship: string; status: string; since: string }[];
    invitations: { linkId: string; guardianName: string; relationship: string; expiresAt: string | null }[];
    outgoing: { linkId: string; identifier: string; expiresAt: string | null }[];
    access: Record<FeatureKey, EffectiveState>;
    supervised: boolean;
    requests: FamilyRequest[];
    pendingRequests: number;
    sharedWithGuardians: string[];
    notShared: string[];
  };
}

export interface FamilyLinkView {
  id: string;
  status: string;
  initiatedBy: "guardian" | "teen";
  relationship: string;
  teen: { id: string; name: string; username: string; avatar: string; lastSignInAt: string | null; lastActiveAt: string | null } | null;
  invitedAs: string;
  restrictions: Record<FeatureKey, RestrictionState>;
  grants: { feature: FeatureKey; until: string }[];
  expiresAt: string | null;
  since: string;
  endedAt: string | null;
  history: { at: string; action: string }[];
}

export interface FamilyOverview {
  teens: FamilyLinkView[];
  invitations: FamilyLinkView[];
  incoming: FamilyLinkView[];
  past: FamilyLinkView[];
  requests: FamilyRequest[];
  features: FeatureKey[];
}

const sensitive = () => ({ headers: reauthHeaders() });

export const familyApi = {
  me: async (): Promise<FamilyMe> => (await api.get("/family/me")).data,
  overview: async (): Promise<FamilyOverview> => (await api.get("/family/overview")).data,
  activate: async (): Promise<FamilyMe> => (await api.post("/family/guardian/activate", { attestation: true }, sensitive())).data,
  invite: async (body: Record<string, unknown>): Promise<{ message: string }> => (await api.post("/family/invitations", body, sensitive())).data,
  cancelInvite: async (id: string) => (await api.delete(`/family/invitations/${id}`)).data,
  preview: async (token: string): Promise<{ valid: boolean; guardianFirstName?: string; relationship?: string; kind?: string; expiresAt?: string }> =>
    (await api.get("/family/invitations/preview", { params: { token } })).data,
  respond: async (body: { token?: string; linkId?: string; accept: boolean; confirm?: boolean }): Promise<FamilyMe> => (await api.post("/family/invitations/respond", body)).data,
  requestGuardian: async (identifier: string, relationship: string): Promise<{ message: string }> => (await api.post("/family/guardian-requests", { identifier, relationship })).data,
  cancelOwnRequest: async (id: string): Promise<FamilyMe> => (await api.delete(`/family/guardian-requests/${id}`)).data,
  answerTeen: async (id: string, accept: boolean): Promise<FamilyOverview> => (await api.post(`/family/guardian-requests/${id}/${accept ? "accept" : "decline"}`, {}, sensitive())).data,
  setRestrictions: async (id: string, restrictions: Partial<Record<FeatureKey, RestrictionState>>): Promise<FamilyOverview> =>
    (await api.patch(`/family/links/${id}/restrictions`, { restrictions })).data,
  revoke: async (id: string): Promise<FamilyOverview> => (await api.post(`/family/links/${id}/revoke`, {}, sensitive())).data,
  report: async (id: string, message: string): Promise<FamilyMe> => (await api.post(`/family/links/${id}/report`, { message })).data,
  createRequest: async (body: { type: string; feature?: string; message?: string }): Promise<FamilyMe> => (await api.post("/family/requests", body)).data,
  decide: async (id: string, action: "approve" | "decline", duration?: string): Promise<FamilyOverview> => (await api.post(`/family/requests/${id}/decide`, { action, duration })).data,
  alerts: async (body: Record<string, boolean>): Promise<{ alerts: Record<string, boolean> }> => (await api.patch("/family/alerts", body)).data,
  reauthenticate: (password: string, code?: string) => securityAdminApi.reauthenticate(password, code),
};

export function errCode(e: unknown): string {
  return String((e as { response?: { data?: { code?: string } } })?.response?.data?.code ?? "");
}

export function errMessage(e: unknown, fallback: string): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return Array.isArray(m) ? String(m[0] ?? fallback) : typeof m === "string" && m ? m : fallback;
}
