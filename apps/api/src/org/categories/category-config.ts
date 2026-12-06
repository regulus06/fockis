/**
 * category-config.ts — server-side use of the category configuration:
 * profile validation, default features, item validation.
 */

import { BadRequestException } from '@nestjs/common';
import { CATEGORY_CONFIG, type CategoryDef, type FieldDef, type KindDef } from './category-config.data';
import { categoryOfType } from '../home/org-categories';

export { CATEGORY_CONFIG };
export type { CategoryDef, FieldDef, KindDef };

const BY_ID = new Map(CATEGORY_CONFIG.map((c) => [c.id, c]));

export function categoryDef(category: string): CategoryDef {
  return BY_ID.get(category) ?? (BY_ID.get('other') as CategoryDef);
}

/** The category of an organization: stored value, else derived from its type (older records). */
export function categoryOfOrganization(org: { category?: string | null; organizationType?: string | null }): string {
  return org.category && BY_ID.has(org.category) ? org.category : categoryOfType(org.organizationType ?? '');
}

export function defaultFeatures(category: string): string[] {
  return categoryDef(category).features.filter((f) => f.default).map((f) => f.key);
}

/** Enabled features: stored list (only known keys), else the category defaults (older records). */
export function featuresOf(org: { features?: string[] | null; category?: string | null; organizationType?: string | null }): string[] {
  const def = categoryDef(categoryOfOrganization(org));
  const known = new Set(def.features.map((f) => f.key));
  if (Array.isArray(org.features) && org.features.length) return org.features.filter((k) => known.has(k));
  return defaultFeatures(def.id);
}

export function cleanFeatures(category: string, raw: unknown): string[] {
  const known = new Set(categoryDef(category).features.map((f) => f.key));
  if (!Array.isArray(raw)) return defaultFeatures(category);
  return [...new Set(raw.map(String).filter((k) => known.has(k)))];
}

function cleanValue(f: FieldDef, raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const label = f.label;
  switch (f.type) {
    case 'number':
    case 'money': {
      const n = Number(raw);
      if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new BadRequestException(`${label} must be a number.`);
      if (f.type === 'money') {
        if (n < 0) throw new BadRequestException(`${label} cannot be negative.`);
        return Math.round(n * 100) / 100;
      }
      return n;
    }
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) throw new BadRequestException(`${label} must be a date.`);
      return String(raw);
    case 'datetime': {
      const d = new Date(String(raw));
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`${label} must be a date and time.`);
      return d.toISOString();
    }
    case 'time':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw))) throw new BadRequestException(`${label} must be a time (HH:MM).`);
      return String(raw);
    case 'select':
      if (!f.options?.includes(String(raw))) throw new BadRequestException(`Choose a valid ${label.toLowerCase()}.`);
      return String(raw);
    case 'multi': {
      const list = (Array.isArray(raw) ? raw : [raw]).map(String).filter((x) => f.options?.includes(x));
      return list.length ? [...new Set(list)] : undefined;
    }
    case 'url': {
      const s = String(raw).trim();
      if (!/^https?:\/\/[^\s<>"]+$/i.test(s) || s.length > (f.max ?? 500)) throw new BadRequestException(`${label} must be a web address starting with http:// or https://.`);
      return s;
    }
    default: {
      const s = String(raw).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
      return s ? s.slice(0, f.max ?? 160) : undefined;
    }
  }
}

function cleanFields(fields: FieldDef[], raw: unknown, requireAll: boolean): Record<string, unknown> {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = cleanValue(f, src[f.key]);
    if (v === undefined || (Array.isArray(v) && !v.length)) {
      if (requireAll && f.required) throw new BadRequestException(`${f.label} is required.`);
      continue;
    }
    out[f.key] = v;
  }
  return out;
}

/** Category-specific creation fields: unknown keys are dropped, required ones enforced. */
export function cleanProfile(category: string, raw: unknown, requireAll = true): Record<string, unknown> {
  return cleanFields(categoryDef(category).profile, raw, requireAll);
}

/** The profile without private fields, for the public website. */
export function publicProfile(category: string, profile: unknown): Record<string, unknown> {
  const src = profile && typeof profile === 'object' ? (profile as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  categoryDef(category).profile.forEach((f) => {
    if (!f.private && src[f.key] !== undefined) out[f.key] = src[f.key];
  });
  return out;
}

export function kindDef(category: string, kind: string): KindDef | null {
  return categoryDef(category).kinds.find((k) => k.kind === kind) ?? null;
}

export function cleanItemFields(kind: KindDef, raw: unknown, requireAll = true): Record<string, unknown> {
  return cleanFields(kind.fields, raw, requireAll);
}
