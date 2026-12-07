/**
 * Public application URL — the one place that decides which domain
 * user-facing links (emails, invitations, meeting links, QR codes…) use.
 *
 * Source (first one set wins):
 *   PUBLIC_APP_URL  → explicit override (optional)
 *   FRONTEND_URL    → the normal setting (production: https://fockis.com)
 *   WEB_APP_URL / CLIENT_URL / APP_URL → older names still read so nothing breaks
 *
 * Only the first entry of a comma-separated value is used (some setups list
 * several origins there for CORS). Trailing slashes and paths are removed.
 *
 * Production (NODE_ENV=production) never returns a deployment host
 * (*.vercel.app, *.onrender.com), localhost or plain http. If the setting is
 * missing or points at one of those, the official domain is used instead and
 * an error is logged once, so the problem is visible in the Render logs.
 * Development and staging use whatever their own environment sets.
 *
 * Request headers (Host, Origin) are never used to build links.
 */

export const OFFICIAL_PUBLIC_URL = "https://fockis.com";

const DEV_DEFAULT = "http://localhost:5173";

/** Hosts that serve the app but must never appear in production links. */
const DEPLOYMENT_HOST = /(^|\.)(vercel\.app|onrender\.com)$/i;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$|\.localhost$|\.local$/i;

export interface PublicUrlCheck {
  url: string;
  source: string;
  valid: boolean;
  problem: string | null;
}

let warned = "";

function isProduction(env: NodeJS.ProcessEnv): boolean {
  return String(env.NODE_ENV ?? "").toLowerCase() === "production";
}

/** Origin only ("https://fockis.com"), or null when the value is not a usable URL. */
export function cleanOrigin(value: unknown): string | null {
  const first = String(value ?? "")
    .split(",")[0]
    .trim();
  if (!first) return null;
  try {
    const u = new URL(first);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** Why a URL may not be used for production links, or null when it is fine. */
export function productionProblem(origin: string): string | null {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return "is not a valid URL";
  }
  if (u.protocol !== "https:") return "must use https";
  if (LOCAL_HOST.test(u.hostname)) return "points to a local address";
  if (DEPLOYMENT_HOST.test(u.hostname)) return "points to a deployment host (Vercel/Render) instead of the public domain";
  return null;
}

/** Full check of the configured value — used by the resolver and by tests/health output. */
export function checkPublicUrl(env: NodeJS.ProcessEnv = process.env): PublicUrlCheck {
  const names = ["PUBLIC_APP_URL", "FRONTEND_URL", "WEB_APP_URL", "CLIENT_URL", "APP_URL"];
  const source = names.find((n) => String(env[n] ?? "").trim()) ?? "";
  const origin = source ? cleanOrigin(env[source]) : null;
  const prod = isProduction(env);

  if (!origin) {
    if (prod) return { url: OFFICIAL_PUBLIC_URL, source: source || "default", valid: false, problem: source ? `${source} is not a valid URL` : "FRONTEND_URL is not set" };
    return { url: DEV_DEFAULT, source: source || "default", valid: !source, problem: source ? `${source} is not a valid URL` : null };
  }
  if (prod) {
    const problem = productionProblem(origin);
    if (problem) return { url: OFFICIAL_PUBLIC_URL, source, valid: false, problem: `${source} ${problem}` };
  }
  return { url: origin, source, valid: true, problem: null };
}

/** Base URL for links shown to people. Never ends with "/". */
export function publicAppUrl(env: NodeJS.ProcessEnv = process.env): string {
  const c = checkPublicUrl(env);
  if (!c.valid && c.problem && warned !== c.problem) {
    warned = c.problem;
    // eslint-disable-next-line no-console
    console.error(`[public-url] ${c.problem}; links use ${c.url}. Set FRONTEND_URL=${OFFICIAL_PUBLIC_URL} in the hosting environment.`);
  }
  return c.url;
}

/** publicAppUrl() + path ("/meet/abc?x=1"). Keeps query strings and hashes as given. */
export function publicLink(path: string, env: NodeJS.ProcessEnv = process.env): string {
  const p = String(path ?? "");
  return `${publicAppUrl(env)}${p.startsWith("/") ? p : `/${p}`}`;
}

/**
 * Older hosts of this same app whose links should now point at the public
 * domain. Always includes the Vercel and Render deployment hosts; more can be
 * added with LEGACY_APP_HOSTS (comma-separated host names).
 */
function legacyHost(host: string, env: NodeJS.ProcessEnv): boolean {
  const h = host.toLowerCase();
  const extra = String(env.LEGACY_APP_HOSTS ?? "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  if (extra.includes(h)) return true;
  if (/^fockis[\w-]*\.vercel\.app$/i.test(h)) return true;
  if (isProduction(env) && LOCAL_HOST.test(h)) return true;
  return false;
}

/**
 * Rewrites a stored absolute link of this app (e.g. an old
 * https://fockis.vercel.app/meet/<token>) onto the current public URL.
 * Path, query and hash are kept exactly; anything that is not one of our own
 * legacy hosts (external sites, organization domains, the API) is returned
 * unchanged. Relative "/meet/..." paths become absolute.
 */
export function toPublicLink(link: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const raw = String(link ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("/")) return publicLink(raw, env);
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (!legacyHost(u.hostname, env)) return raw;
  return `${publicAppUrl(env)}${u.pathname}${u.search}${u.hash}`;
}

/**
 * Same rewrite inside stored HTML/text (pending emails that were rendered
 * before the domain was fixed). Only URLs on our own legacy hosts change.
 */
export function rebaseAppLinks(content: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!content) return content;
  return content.replace(/https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?=[/"'\s<?#)]|$)/g, (origin) => {
    try {
      const u = new URL(origin);
      return legacyHost(u.hostname, env) ? publicAppUrl(env) : origin;
    } catch {
      return origin;
    }
  });
}
