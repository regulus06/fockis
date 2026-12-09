/**
 * Services & Support — service catalog rules (no database here):
 * categories, the extended service record, what customers may see, and the
 * initial catalog (created once, unpublished, without prices).
 */

import { CUSTOMER_TYPES, PRICING_MODES, SERVICE_STATES } from "./ss.constants";
import { ICONS } from "./ss.page";

export type Lean = Record<string, any>;

/** Statuses a customer can see. Only "published" accepts requests. */
export const VISIBLE_STATES = ["published", "unavailable", "coming_soon"] as const;
export const STATE_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  unavailable: "Temporarily unavailable",
  coming_soon: "Coming soon",
  archived: "Archived",
};
export const DELIVERY_METHODS = ["remote", "online_meeting", "in_person", "on_site", "hybrid"] as const;
export const DELIVERY_LABEL: Record<string, string> = { remote: "Remote", online_meeting: "Online meeting", in_person: "In person", on_site: "On site", hybrid: "Hybrid" };
export const SUPPORTED_DEVICES = ["windows", "macos", "linux", "android", "ios", "web", "network", "other"] as const;
export const DEVICE_LABEL: Record<string, string> = { windows: "Windows", macos: "macOS", linux: "Linux", android: "Android", ios: "iPhone & iPad", web: "Web / browser", network: "Network equipment", other: "Other" };
/** Customer actions an administrator can turn on for a service. Others (payments, remote assist) come later. */
export const SERVICE_ACTIONS = ["request", "book", "quote", "contact"] as const;
export const PRICING_LABEL: Record<string, string> = {
  free: "Free",
  fixed: "Fixed price",
  hourly: "Per hour",
  per_session: "Per session",
  consultation: "Consultation first",
  quote: "Custom quote",
  subscription: "Included with a subscription",
};
const PRICED = new Set(["fixed", "hourly", "per_session"]);

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "");
const list = (v: unknown, max: number, each: number): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : [])
    .map((x) => str(x, each))
    .filter(Boolean)
    .slice(0, max);
const pickMany = (v: unknown, allowed: readonly string[]) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => allowed.includes(x)))];
const IMAGE = /^\/uploads\/media\/[A-Za-z0-9/_\-.]+\.(png|jpe?g|gif|webp)$/i;
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export class CatalogInputError extends Error {}

/* ------------------------------------------------------------ categories */

export function cleanCategory(b: Lean): Lean {
  const name = str(b?.name, 60);
  if (name.length < 2) throw new CatalogInputError("Name the category.");
  return {
    name,
    description: str(b?.description, 200),
    icon: (ICONS as readonly string[]).includes(b?.icon) ? b.icon : "grid",
    active: b?.active !== false,
  };
}

/* -------------------------------------------------------------- services */

/** Validated fields of a service (everything except slug/order). */
export function cleanService(b: Lean, categoryIds: Set<string>): Lean {
  const name = str(b?.name, 80);
  if (name.length < 2) throw new CatalogInputError("Name the service.");
  const imageUrl = str(b?.imageUrl, 300);
  if (imageUrl && !IMAGE.test(imageUrl)) throw new CatalogInputError("Upload the image through the editor.");
  const mode = (PRICING_MODES as readonly string[]).includes(b?.pricing?.mode) ? b.pricing.mode : "quote";
  const raw = b?.pricing?.amount;
  const amount = PRICED.has(mode) ? Number(raw) : null;
  if (PRICED.has(mode) && (raw === "" || raw === null || raw === undefined || !Number.isFinite(amount) || (amount as number) < 0)) throw new CatalogInputError("Enter the price.");
  const status = (SERVICE_STATES as readonly string[]).includes(b?.status) ? b.status : "draft";
  const categoryId = b?.categoryId && categoryIds.has(String(b.categoryId)) ? String(b.categoryId) : null;
  const actions = pickMany(b?.actions, SERVICE_ACTIONS);
  const faqs = (Array.isArray(b?.faqs) ? b.faqs : [])
    .map((f: Lean) => ({ question: str(f?.question, 200), answer: str(f?.answer, 1500) }))
    .filter((f: Lean) => f.question && f.answer)
    .slice(0, 12);
  return {
    name,
    categoryId,
    icon: (ICONS as readonly string[]).includes(b?.icon) ? b.icon : "sparkles",
    imageUrl,
    summary: str(b?.summary, 240),
    description: str(b?.description, 4000),
    status,
    available: b?.available !== false,
    featured: b?.featured === true,
    popular: b?.popular === true,
    pricing: {
      mode,
      amount: amount === null ? null : Math.round((amount as number) * 100) / 100,
      currency: /^[A-Z]{3}$/.test(String(b?.pricing?.currency ?? "").toUpperCase()) ? String(b.pricing.currency).toUpperCase() : "USD",
      note: str(b?.pricing?.note, 200),
    },
    customerTypes: pickMany(b?.customerTypes, CUSTOMER_TYPES),
    included: list(b?.included, 20, 200),
    excluded: list(b?.excluded, 20, 200),
    requiredInfo: str(b?.requiredInfo, 2000),
    documents: str(b?.documents, 1000),
    duration: str(b?.duration, 80),
    deliveryMethods: pickMany(b?.deliveryMethods, DELIVERY_METHODS),
    devices: pickMany(b?.devices, SUPPORTED_DEVICES),
    countries: list(b?.countries, 60, 60),
    languages: pickMany(b?.languages, ["en", "fr", "ht", "es"]),
    agreement: str(b?.agreement, 4000),
    faqs,
    // A request is always possible for a published service unless turned off.
    actions: actions.length ? actions : ["request"],
    seo: { title: str(b?.seo?.title, 70), description: str(b?.seo?.description, 170) },
  };
}

/** The card shown in lists (customers). */
export function serviceCard(x: Lean, categories: Map<string, Lean>) {
  const cat = x.categoryId ? categories.get(String(x.categoryId)) : null;
  return {
    id: String(x._id),
    slug: x.slug,
    name: x.name,
    icon: x.icon,
    imageUrl: x.imageUrl ?? "",
    summary: x.summary ?? "",
    category: cat ? { id: String(cat._id), slug: cat.slug, name: cat.name } : null,
    state: x.status,
    stateLabel: STATE_LABEL[x.status] ?? x.status,
    // Only a published, available service accepts requests.
    requestable: x.status === "published" && x.available !== false,
    featured: Boolean(x.featured),
    popular: Boolean(x.popular),
    pricing: publicPricing(x.pricing),
    deliveryMethods: x.deliveryMethods ?? [],
    countries: x.countries ?? [],
    duration: x.duration ?? "",
  };
}

export function publicPricing(p: Lean | null | undefined) {
  const mode = p?.mode ?? "quote";
  const amount = PRICED.has(mode) && typeof p?.amount === "number" ? p.amount : null;
  return { mode, label: PRICING_LABEL[mode] ?? mode, amount, currency: p?.currency ?? "USD", note: p?.note ?? "" };
}

/** Full public detail. Actions are shown only when configured and possible. */
export function serviceDetail(x: Lean, categories: Map<string, Lean>, opts: { bookingOpen: boolean }) {
  const card = serviceCard(x, categories);
  const configured = new Set<string>((x.actions ?? ["request"]) as string[]);
  const actions: string[] = [];
  if (card.requestable) {
    if (configured.has("request")) actions.push("request");
    if (configured.has("quote")) actions.push("quote");
    if (configured.has("book") && opts.bookingOpen) actions.push("book");
  }
  if (configured.has("contact")) actions.push("contact");
  return {
    ...card,
    description: x.description ?? "",
    included: x.included ?? [],
    excluded: x.excluded ?? [],
    requirements: x.requiredInfo ?? "",
    documents: x.documents ?? "",
    devices: x.devices ?? [],
    languages: x.languages ?? [],
    customerTypes: x.customerTypes ?? [],
    agreement: x.agreement ?? "",
    faqs: x.faqs ?? [],
    actions,
    seo: { title: x.seo?.title || `${x.name} — Fockis Services`, description: x.seo?.description || x.summary || "" },
  };
}

/* ---------------------------------------------------- initial catalog */

/**
 * The initial categories and services from the Fockis plan. Created once as
 * UNPUBLISHED drafts with no price: nothing reaches customers until an
 * administrator completes a service and publishes it.
 */
export const INITIAL_CATALOG: { slug: string; name: string; icon: string; description: string; services: string[] }[] = [
  { slug: "account-support", name: "Fockis Account Support", icon: "users", description: "Login, account recovery, payments and platform assistance.", services: ["Login assistance", "Account recovery", "Identity verification", "Account security", "Payment assistance", "Subscription assistance", "Platform troubleshooting", "Organization account assistance", "Business account assistance"] },
  { slug: "it-computer-support", name: "IT & Computer Support", icon: "settings", description: "Computer troubleshooting, installation and configuration.", services: ["Computer troubleshooting", "Software installation", "Operating system assistance", "Device configuration", "Printer troubleshooting", "Performance optimization", "Software updates", "Backup configuration", "Hardware diagnostics"] },
  { slug: "remote-assistance", name: "Remote Assistance", icon: "headset", description: "Secure remote technical support for your devices.", services: ["Windows remote assistance", "macOS remote assistance", "Linux remote assistance", "Android assistance", "iPhone and iPad guided assistance", "Remote screen sharing", "Scheduled remote support"] },
  { slug: "cybersecurity", name: "Cybersecurity Services", icon: "shield", description: "Security assessments, malware assistance and protection.", services: ["Computer security checkup", "Malware detection and removal", "Account security and MFA", "Phishing assistance", "Security incident assistance", "Network security assessment", "Website security assessment", "Authorized vulnerability assessment", "Firewall security", "Data protection", "Cybersecurity consultation", "Security awareness training"] },
  { slug: "network-wifi", name: "Network & Wi-Fi Services", icon: "globe", description: "Network installation, troubleshooting and security.", services: ["Network troubleshooting", "Router configuration", "Wi-Fi configuration", "Network security", "Firewall configuration", "Small business network assistance", "Network performance troubleshooting"] },
  { slug: "website-digital", name: "Website & Digital Services", icon: "rocket", description: "Website development, configuration and maintenance.", services: ["Website development", "Website maintenance", "Website troubleshooting", "Domain configuration", "Hosting assistance", "Business website setup", "Organization website setup", "Website security", "Digital platform configuration"] },
  { slug: "business-organization", name: "Business & Organization Services", icon: "building", description: "Digital solutions for businesses, churches and nonprofits.", services: ["Business digital solutions", "Church management assistance", "Nonprofit organization assistance", "School and educational organization assistance", "Digital registration systems", "Organization website configuration", "Membership management assistance", "Attendance system assistance", "Digital transformation consultation"] },
  { slug: "training-education", name: "Training & Education", icon: "graduation", description: "Technology training and cybersecurity awareness.", services: ["Basic computer training", "Technology training", "Cybersecurity awareness", "Networking fundamentals", "Online learning assistance", "Individual training", "Organization training", "Live training sessions"] },
  { slug: "administrative-assistance", name: "Administrative Assistance", icon: "clipboard", description: "Form completion, online applications and document assistance.", services: ["Online form assistance", "Document preparation assistance", "Online application assistance", "Appointment scheduling assistance", "Digital account setup", "General administrative assistance"] },
  { slug: "consultation", name: "Professional Consultation", icon: "messages", description: "Schedule a consultation to discuss your needs.", services: ["Technology consultation", "Cybersecurity consultation", "Business technology consultation", "Organization technology consultation", "Website consultation", "Custom project consultation"] },
];

/**
 * Second catalog pass (IT Support & Remote Assist spec): the Account Security
 * category and services the first pass didn't have. Added as unpublished
 * drafts without prices; anything with the same address is left alone.
 */
export const CATALOG_V2: { slug: string; name: string; icon: string; description: string; services: string[] }[] = [
  { slug: "it-computer-support", name: "IT & Computer Support", icon: "settings", description: "", services: ["Operating system configuration", "Computer performance assistance", "Printer and peripheral configuration", "Device setup"] },
  { slug: "cybersecurity", name: "Cybersecurity Services", icon: "shield", description: "", services: ["Security assessments", "Vulnerability assessments", "Security configuration reviews", "Incident response assistance"] },
  { slug: "remote-assistance", name: "Remote Assistance", icon: "headset", description: "", services: ["Screen sharing", "Authorized remote desktop assistance", "Remote troubleshooting", "Application configuration", "Guided technical support"] },
  { slug: "network-wifi", name: "Network & Wi-Fi Services", icon: "globe", description: "", services: ["Network installation", "Wi-Fi troubleshooting", "Network segmentation", "Connectivity assessments"] },
  { slug: "website-digital", name: "Website & Digital Services", icon: "rocket", description: "", services: ["Website configuration", "Website security assessments", "SSL certificate assistance"] },
  { slug: "account-security", name: "Account Security", icon: "lock", description: "Account protection and recovery.", services: ["Account recovery assistance", "Password security", "Multi-factor authentication configuration", "Suspicious login review", "Account protection recommendations"] },
  { slug: "business-organization", name: "Business & Organization Services", icon: "building", description: "", services: ["Business technology setup", "Church technology solutions", "Digital transformation", "IT infrastructure assistance"] },
  { slug: "training-education", name: "Training & Education", icon: "graduation", description: "", services: ["Computer training", "Technology workshops", "Employee security training"] },
  { slug: "administrative-assistance", name: "Administrative Assistance", icon: "clipboard", description: "", services: ["Form completion", "Document assistance", "Digital service navigation"] },
  { slug: "consultation", name: "Professional Consultation", icon: "messages", description: "", services: ["Business IT planning", "Organization technology assessments"] },
];

/** Administrative assistance is general help, never licensed advice. */
export const ADMIN_ASSISTANCE_NOTE = "General administrative help only. This is not legal, immigration, medical or financial advice.";

/* ------------------------------------------------------------ schedule */

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const t12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/**
 * "Mon – Fri: 9:00 AM – 5:00 PM" style lines from the weekly hours. Days with
 * the same hours are grouped; consecutive days become a range.
 */
export function scheduleLines(weekly: { day: number; periods: { open: string; close: string }[] }[]): string[] {
  const byHours = new Map<string, number[]>();
  for (const w of [...weekly].sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7))) {
    if (!w.periods?.length) continue;
    const key = w.periods.map((p) => `${t12(p.open)} – ${t12(p.close)}`).join(", ");
    byHours.set(key, [...(byHours.get(key) ?? []), w.day]);
  }
  const out: string[] = [];
  for (const [hours, days] of byHours) {
    const order = days.map((d) => (d + 6) % 7); // Monday first
    const parts: string[] = [];
    let start = order[0];
    let prev = order[0];
    for (const d of [...order.slice(1), -9]) {
      if (d === prev + 1) {
        prev = d;
        continue;
      }
      const a = DAY[(start + 1) % 7];
      const b = DAY[(prev + 1) % 7];
      parts.push(start === prev ? a : prev - start === 1 ? `${a}, ${b}` : `${a} – ${b}`);
      start = d;
      prev = d;
    }
    out.push(`${parts.join(", ")}: ${hours}`);
  }
  return out;
}

/** Short zone label for the customer ("ET", "GMT-5", …). */
export function zoneLabel(timeZone: string, at = new Date()): string {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(at).find((x) => x.type === "timeZoneName")?.value ?? timeZone;
    return p.replace(/^E[SD]T$/, "ET").replace(/^C[SD]T$/, "CT").replace(/^M[SD]T$/, "MT").replace(/^P[SD]T$/, "PT");
  } catch {
    return timeZone;
  }
}

/**
 * Portfolio & Career Development (Fockis Portfolio). Published, because the
 * owner asked for this card; prices are not set here ("Free & paid options"
 * is the note shown on the card) and are managed in the service editor.
 */
export const PORTFOLIO_CATEGORY = { slug: "portfolio-career", name: "Portfolio & Career Development", icon: "graduation", description: "Build your professional portfolio, showcase projects, labs, skills and certifications, and prepare for career opportunities." };
export const PORTFOLIO_SERVICE = {
  slug: "portfolio-career-development",
  name: "Portfolio & Career Development",
  icon: "graduation",
  summary: "Build your professional portfolio, showcase projects, labs, skills and certifications, and prepare for career opportunities.",
  description: "Create your own portfolio with Fockis Portfolio for free, or ask the Fockis team for help with setup, redesign, project documentation, your résumé and career preparation.",
  included: ["Portfolio setup", "Portfolio redesign", "Project documentation", "Résumé assistance", "Portfolio review", "Certificate organization", "Custom domain assistance", "Career preparation", "Technical assistance"],
  pricing: { mode: "quote", amount: null, currency: "USD", note: "Free & paid options" },
};
