/**
 * categoryConfig.ts — helpers around category-config.data.ts (the same data
 * file the API validates with) plus the category records API.
 */

import { churchDelete, churchGet, churchPatch, churchPost, churchRequest, getAuthToken } from "../api/organizationApi";
import { platformCategoryOf } from "../ui/orgTerminology";
import { CATEGORY_CONFIG, type CategoryDef, type FeatureDef, type FieldDef, type KindDef } from "./category-config.data";

export { CATEGORY_CONFIG };
export type { CategoryDef, FeatureDef, FieldDef, KindDef };

const BY_ID = new Map(CATEGORY_CONFIG.map((c) => [c.id, c]));

export function categoryDef(category?: string | null): CategoryDef {
  return BY_ID.get(String(category ?? "")) ?? (BY_ID.get("other") as CategoryDef);
}

/** Category of an organization: stored value, else from its type (older records). */
export function orgCategory(org: { category?: string | null; organizationType?: string | null } | null | undefined): string {
  if (!org) return "other";
  return org.category && BY_ID.has(org.category) ? org.category : platformCategoryOf(org.organizationType);
}

export function defaultFeatures(category: string): string[] {
  return categoryDef(category).features.filter((f) => f.default).map((f) => f.key);
}

/** Enabled tools: the organization's list, else the category defaults. */
export function orgFeatures(org: { features?: string[] | null; category?: string | null; organizationType?: string | null } | null | undefined): string[] {
  const def = categoryDef(orgCategory(org));
  const known = new Set(def.features.map((f) => f.key));
  if (org && Array.isArray(org.features) && org.features.length) return org.features.filter((k) => known.has(k));
  return defaultFeatures(def.id);
}

/** Record kinds an organization uses (its category, tools turned on). */
export function activeKinds(category: string, features: string[]): KindDef[] {
  return categoryDef(category).kinds.filter((k) => features.includes(k.feature));
}

/** Required creation fields that are still empty. */
export function missingRequired(fields: FieldDef[], values: Record<string, unknown>): FieldDef[] {
  return fields.filter((f) => {
    if (!f.required) return false;
    const v = values[f.key];
    return v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
  });
}

export const CATEGORY_COLORS: Record<string, [string, string]> = {
  faith: ["#1f5fbf", "#0b2a5b"],
  business: ["#0f766e", "#0b2e2b"],
  nonprofit: ["#c2410c", "#3b1606"],
  sports: ["#1d4ed8", "#0a1640"],
  social: ["#7c3aed", "#2a1250"],
  civic: ["#334155", "#0f172a"],
  clubs: ["#0369a1", "#082f49"],
  arts: ["#be185d", "#3f0a24"],
  health: ["#0891b2", "#083344"],
  youth: ["#16a34a", "#052e16"],
  technology: ["#4f46e5", "#0b0a2e"],
  environment: ["#15803d", "#052e16"],
  other: ["#0965cb", "#071d49"],
};

export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter((w) => /^[A-Za-zÀ-ÿ0-9]/.test(w))
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "O"
  );
}

/* ------------------------------------------------------------------ API */

export interface OrgItem {
  id: string;
  kind: string;
  title: string;
  fields: Record<string, unknown>;
  status: "published" | "draft";
  visibility: "public" | "members";
  order: number;
  updatedAt?: string | null;
}

export interface OrgItemInput {
  kind?: string;
  title?: string;
  fields?: Record<string, unknown>;
  status?: "published" | "draft";
  visibility?: "public" | "members";
  order?: number;
}

const base = (orgId: string) => `/organizations/${encodeURIComponent(orgId)}/category-items`;

export const categoryItemsApi = {
  list: (orgId: string, kind?: string, signal?: AbortSignal) =>
    churchRequest<{ category: string; manager: boolean; items: OrgItem[] }>(base(orgId), { query: { kind }, signal, anonymous: !getAuthToken() }),
  counts: (orgId: string, signal?: AbortSignal) => churchGet<Record<string, { total: number; published: number }>>(`${base(orgId)}/counts`, undefined, signal),
  create: (orgId: string, input: OrgItemInput) => churchPost<OrgItem>(base(orgId), input),
  update: (orgId: string, id: string, input: OrgItemInput) => churchPatch<OrgItem>(`${base(orgId)}/${encodeURIComponent(id)}`, input),
  remove: (orgId: string, id: string) => churchDelete<{ deleted: boolean }>(`${base(orgId)}/${encodeURIComponent(id)}`),
};

/** Same operations against local state (Showcase demos): nothing is sent anywhere. */
export interface ItemsAdapter {
  list: (kind: string) => Promise<OrgItem[]>;
  create: (input: OrgItemInput) => Promise<OrgItem>;
  update: (id: string, input: OrgItemInput) => Promise<OrgItem>;
  remove: (id: string) => Promise<void>;
}

export function apiAdapter(orgId: string): ItemsAdapter {
  return {
    list: async (kind) => (await categoryItemsApi.list(orgId, kind)).items,
    create: (input) => categoryItemsApi.create(orgId, input),
    update: (id, input) => categoryItemsApi.update(orgId, id, input),
    remove: async (id) => void (await categoryItemsApi.remove(orgId, id)),
  };
}

export function memoryAdapter(initial: OrgItem[]): ItemsAdapter {
  let rows = initial.map((r) => ({ ...r, fields: { ...r.fields } }));
  let n = 0;
  return {
    list: async (kind) => rows.filter((r) => r.kind === kind),
    create: async (input) => {
      const row: OrgItem = { id: `local-${++n}`, kind: String(input.kind), title: String(input.title ?? ""), fields: input.fields ?? {}, status: input.status ?? "published", visibility: input.visibility ?? "public", order: 0 };
      rows = [row, ...rows];
      return row;
    },
    update: async (id, input) => {
      rows = rows.map((r) => (r.id === id ? { ...r, ...input, fields: input.fields ?? r.fields } as OrgItem : r));
      return rows.find((r) => r.id === id) as OrgItem;
    },
    remove: async (id) => void (rows = rows.filter((r) => r.id !== id)),
  };
}

/** Field value for display (money, dates, lists). */
export function showValue(f: FieldDef, v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (Array.isArray(v)) return v.join(", ");
  if (f.type === "money") return `$${Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (f.type === "date") return new Date(`${v}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  if (f.type === "datetime") return new Date(String(v)).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return String(v);
}
