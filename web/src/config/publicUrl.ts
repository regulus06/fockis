/**
 * Public application URL for links people copy, share or scan
 * (meeting links, invitations, QR codes).
 *
 * - VITE_PUBLIC_APP_URL (set in .env.production to https://fockis.com) wins.
 * - Otherwise the current site origin is used (local development, previews).
 * - A production build never hands out a *.vercel.app / *.onrender.com link:
 *   it uses the official domain instead.
 *
 * The API base URL (VITE_API_URL) is separate and is not affected.
 */

export const OFFICIAL_PUBLIC_URL = "https://fockis.com";

const DEPLOYMENT_HOST = /(^|\.)(vercel\.app|onrender\.com)$/i;

function cleanOrigin(value: unknown): string | null {
  const raw = String(value ?? "").split(",")[0].trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

export function publicAppUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};
  const configured = cleanOrigin(env.VITE_PUBLIC_APP_URL);
  const prod = env.PROD === true || env.MODE === "production";
  if (configured && !(prod && DEPLOYMENT_HOST.test(new URL(configured).hostname))) return configured;
  const here = typeof window !== "undefined" ? cleanOrigin(window.location.origin) : null;
  if (here && !(prod && DEPLOYMENT_HOST.test(new URL(here).hostname))) return here;
  return OFFICIAL_PUBLIC_URL;
}

/** "/meet/abc" or an old absolute link → full link on the public domain. External sites are left alone. */
export function publicLink(pathOrUrl: string | null | undefined): string {
  const raw = String(pathOrUrl ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("/")) return `${publicAppUrl()}${raw}`;
  try {
    const u = new URL(raw);
    if (/^fockis[\w-]*\.vercel\.app$/i.test(u.hostname)) return `${publicAppUrl()}${u.pathname}${u.search}${u.hash}`;
    return raw;
  } catch {
    return raw;
  }
}

/** Joining link of a Fockis Meeting: the API's full link when given, otherwise built from the token path. */
export function meetingJoinUrl(meeting: { joinUrl?: string | null; joinLink?: string | null } | null | undefined): string {
  if (!meeting) return "";
  return publicLink(meeting.joinUrl || meeting.joinLink || "");
}
