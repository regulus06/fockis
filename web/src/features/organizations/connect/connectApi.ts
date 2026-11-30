/**
 * connectApi.ts — Fockis Connect (visitor registration). Public calls work
 * without signing in; staff calls need the right organization permissions.
 */

import { churchGet, churchPatch, churchRequest, getAuthToken } from "../api/organizationApi";

/** Public calls: send the session when there is one, work without it otherwise. */
const guest = () => !getAuthToken();

const base = (organizationId: string) => `/organizations/${encodeURIComponent(organizationId)}/connect`;

export type ConnectFieldType =
  | "heading"
  | "info"
  | "text"
  | "textarea"
  | "email"
  | "phone"
  | "number"
  | "date"
  | "time"
  | "select"
  | "radio"
  | "checkboxes"
  | "country"
  | "branch"
  | "service"
  | "consent";

export interface ConnectField {
  id: string;
  type: ConnectFieldType;
  label: string;
  help?: string;
  mode: "required" | "optional" | "hidden";
  options?: { value: string; label: string }[];
  showIf?: { field: string; value: string };
  sensitive?: boolean;
  max?: number;
  min?: number;
  placeholder?: string;
}

export type ConnectSource = "page" | "link" | "qr" | "kiosk";

export interface ConnectForm {
  organization: { id: string; name: string; type: string; logoUrl: string | null; bannerUrl: string | null; tagline: string };
  category: string;
  title: string;
  welcome: string;
  submitLabel: string;
  membershipLabel: string;
  formVersion: number;
  fields: ConnectField[];
  branches: { id: string; name: string; services: string[] }[];
  preselect: { branchId: string; service: string; visitDate: string; occurrenceId?: string };
  /** Published services happening today (Services & Schedules). */
  occurrences?: { id: string; serviceId: string; name: string; date: string; time: string; endTime: string; branchId: string | null; label: string }[];
  today: string;
  timeZone: string;
  source: ConnectSource;
  formToken: string;
  privacyNotice: string;
}

export interface ConnectConfirmation {
  received: boolean;
  duplicate: boolean;
  reference: string;
  organizationName: string;
  title: string;
  message: string;
  membershipInterest: boolean;
  membershipLabel: string;
  actions: { kind: string; label: string; href: string }[];
}

export interface ConnectButton {
  enabled: boolean;
  showButton: boolean;
  label: string;
  color: string;
  position: "hero" | "floating";
  category: string;
  membershipLabel: string;
  membershipOpen: boolean;
}

export interface ConnectAnswer {
  id: string;
  label: string;
  value: string;
}

export interface ConnectVisit {
  id: string;
  reference: string;
  visitorId: string;
  visitor: { firstName: string; lastName: string; visitCount: number; email?: string; phone?: string; contactConsent: boolean } | null;
  branchId: string | null;
  branchName: string;
  service: string;
  visitDate: string;
  submittedAt: string;
  purpose: string;
  firstTime: boolean | null;
  source: ConnectSource | "admin";
  formVersion: number;
  responses: ConnectAnswer[];
  privateResponses?: ConnectAnswer[];
  contactConsent: boolean;
  interests: string[];
  guests: number;
}

export interface ConnectVisitPage {
  items: ConnectVisit[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  canSeePrivate: boolean;
}

export interface ConnectVisitorDetail {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  country?: string;
  city?: string;
  visitCount: number;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  contactConsent: boolean;
  contactConsentAt: string | null;
  hasAccount: boolean;
  visits: ConnectVisit[];
  canSeePrivate: boolean;
}

export interface ConnectSummary {
  today: string;
  timeZone: string;
  totals: Record<"today" | "thisMonth" | "thisYear" | "allTime", { visits: number; firstTime: number }>;
  visitors: number;
  year: string;
  months: { month: string; visits: number; firstTime: number }[];
}

export interface ConnectSettings {
  enabled: boolean;
  showButton: boolean;
  buttonLabel: string;
  buttonColor: string;
  buttonPosition: "hero" | "floating";
  title: string;
  welcomeMessage: string;
  confirmationMessage: string;
  membershipEnabled: boolean;
  fieldModes: Record<string, string>;
  formVersion: number;
  category: string;
  defaults: { title: string; welcome: string; confirmation: string; buttonLabel: string };
  branches: { id: string; name: string; services: string[] }[];
  canEdit: boolean;
}

export const connectApi = {
  button: (organizationId: string, signal?: AbortSignal) => churchRequest<ConnectButton>(`${base(organizationId)}/button`, { signal, anonymous: guest() }),

  form: (organizationId: string, query: { branch?: string; service?: string; source?: string; occurrence?: string }, signal?: AbortSignal) =>
    churchRequest<ConnectForm>(`${base(organizationId)}/form`, {
      query: { branch: query.branch || undefined, service: query.service || undefined, source: query.source || undefined, occurrence: query.occurrence || undefined },
      signal,
      anonymous: guest(),
    }),

  submit: (organizationId: string, body: { formToken: string; source: ConnectSource; answers: Record<string, unknown>; website: string; invite?: string; inviteRecipient?: string; serviceOccurrenceId?: string }) =>
    churchRequest<ConnectConfirmation>(`${base(organizationId)}/visits`, { method: "POST", body, anonymous: guest() }),

  visits: (organizationId: string, query: Record<string, string | number | undefined>, signal?: AbortSignal) =>
    churchGet<ConnectVisitPage>(`${base(organizationId)}/visits`, query, signal),

  visitor: (organizationId: string, visitorId: string, signal?: AbortSignal) =>
    churchGet<ConnectVisitorDetail>(`${base(organizationId)}/visitors/${encodeURIComponent(visitorId)}`, undefined, signal),

  summary: (organizationId: string, year?: string, signal?: AbortSignal) =>
    churchGet<ConnectSummary>(`${base(organizationId)}/summary`, { year }, signal),

  settings: (organizationId: string, signal?: AbortSignal) => churchGet<ConnectSettings>(`${base(organizationId)}/settings`, undefined, signal),

  saveSettings: (organizationId: string, body: Partial<ConnectSettings>) => churchPatch<ConnectSettings>(`${base(organizationId)}/settings`, body),
};

/** Public address of the visitor form, with an optional location / service / source. */
export function connectPath(organizationId: string, opts: { branch?: string; service?: string; source?: ConnectSource } = {}): string {
  const q = new URLSearchParams();
  if (opts.branch) q.set("branch", opts.branch);
  if (opts.service) q.set("service", opts.service);
  if (opts.source && opts.source !== "link") q.set("source", opts.source);
  const s = q.toString();
  return `/organizations/${encodeURIComponent(organizationId)}/connect${s ? `?${s}` : ""}`;
}
