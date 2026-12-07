/**
 * Apple, Google and Microsoft sign-in — provider settings and ID-token checks
 * (no network, no database, so they can be tested on their own).
 *
 * A provider is offered only when all of its settings exist in the hosting
 * environment. Keys never live in the code or the repository.
 *
 * ID tokens are received straight from the provider's token endpoint over
 * TLS with the client secret, so (OpenID Connect Core §3.1.3.7) the issuer,
 * audience, expiry and nonce are checked here rather than the signature.
 */
import { createHash, createPrivateKey, sign as signData } from "crypto";

export const SOCIAL_PROVIDERS = ["apple", "google", "microsoft"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

/** Microsoft's tenant for personal accounts (outlook.com, hotmail.com…): their email addresses are verified by Microsoft. */
export const MICROSOFT_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/** JWT purposes used by this flow. The access-token check refuses all of them. */
export const SOCIAL_TOKEN_TYPES = ["social_state", "social_signup", "social_link"] as const;

export const SOCIAL_ENV: Record<SocialProvider, string[]> = {
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  microsoft: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
  apple: ["APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"],
};

type Env = Record<string, string | undefined>;

export function isProvider(v: unknown): v is SocialProvider {
  return (SOCIAL_PROVIDERS as readonly string[]).includes(String(v));
}

/** Public base URL of the API (where providers send people back), e.g. https://api.fockis.com. */
export function apiPublicUrl(env: Env): string {
  const raw = String(env.API_PUBLIC_URL ?? "").split(",")[0].trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+/.test(raw)) return "";
  if (env.NODE_ENV === "production" && !raw.startsWith("https://")) return "";
  return raw;
}

export function configuredProviders(env: Env): SocialProvider[] {
  if (!apiPublicUrl(env)) return [];
  return SOCIAL_PROVIDERS.filter((p) => SOCIAL_ENV[p].every((k) => String(env[k] ?? "").trim()));
}

export function callbackUrl(env: Env, p: SocialProvider) {
  return `${apiPublicUrl(env)}/auth/social/${p}/callback`;
}

function tenant(env: Env) {
  const t = String(env.MICROSOFT_TENANT_ID ?? "common").trim();
  return /^[a-z0-9.-]{1,64}$/i.test(t) ? t : "common";
}

export function endpoints(env: Env, p: SocialProvider) {
  if (p === "google") return { authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token" };
  if (p === "microsoft") {
    const t = tenant(env);
    return { authorize: `https://login.microsoftonline.com/${t}/oauth2/v2.0/authorize`, token: `https://login.microsoftonline.com/${t}/oauth2/v2.0/token` };
  }
  return { authorize: "https://appleid.apple.com/auth/authorize", token: "https://appleid.apple.com/auth/token" };
}

export function clientId(env: Env, p: SocialProvider) {
  return String(env[p === "google" ? "GOOGLE_CLIENT_ID" : p === "microsoft" ? "MICROSOFT_CLIENT_ID" : "APPLE_CLIENT_ID"] ?? "").trim();
}

export function authorizeUrl(env: Env, p: SocialProvider, state: string, nonce: string) {
  const q = new URLSearchParams({
    client_id: clientId(env, p),
    redirect_uri: callbackUrl(env, p),
    response_type: "code",
    scope: p === "apple" ? "name email" : "openid email profile",
    state,
    nonce,
  });
  // Apple only returns name/email with a form POST back to the API.
  if (p === "apple") q.set("response_mode", "form_post");
  if (p === "google") q.set("prompt", "select_account");
  if (p === "microsoft") q.set("prompt", "select_account");
  return `${endpoints(env, p).authorize}?${q.toString()}`;
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString("base64url");

/** Apple's client secret: a short ES256 JWT signed with the Sign in with Apple key. */
export function appleClientSecret(env: Env, nowSec = Math.floor(Date.now() / 1000)) {
  const key = createPrivateKey(String(env.APPLE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n"));
  const header = b64url(JSON.stringify({ alg: "ES256", kid: String(env.APPLE_KEY_ID ?? "").trim() }));
  const body = b64url(JSON.stringify({ iss: String(env.APPLE_TEAM_ID ?? "").trim(), iat: nowSec, exp: nowSec + 300, aud: "https://appleid.apple.com", sub: clientId(env, "apple") }));
  const sig = signData("sha256", Buffer.from(`${header}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${body}.${b64url(sig)}`;
}

export function tokenRequestBody(env: Env, p: SocialProvider, code: string) {
  const secret =
    p === "apple" ? appleClientSecret(env) : String(env[p === "google" ? "GOOGLE_CLIENT_SECRET" : "MICROSOFT_CLIENT_SECRET"] ?? "").trim();
  return new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: callbackUrl(env, p), client_id: clientId(env, p), client_secret: secret });
}

export function decodeJwtPayload(token: string): Record<string, any> | null {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function nonceHash(raw: string) {
  return createHash("sha256").update(String(raw)).digest("base64url");
}

export type SocialIdentity = {
  provider: SocialProvider;
  subject: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
};

/** Checks the ID token's claims and returns who signed in, or a reason it was refused. */
export function identityFromIdToken(
  env: Env,
  p: SocialProvider,
  idToken: string,
  expectedNonce: string,
  extra: { firstName?: string; lastName?: string } = {},
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true; identity: SocialIdentity } | { ok: false; reason: string } {
  const c = decodeJwtPayload(idToken);
  if (!c) return { ok: false, reason: "bad_token" };
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(clientId(env, p))) return { ok: false, reason: "audience" };
  if (typeof c.exp !== "number" || c.exp < nowSec - 60) return { ok: false, reason: "expired" };
  if (typeof c.iat === "number" && c.iat > nowSec + 300) return { ok: false, reason: "issued_in_future" };
  if (!expectedNonce || c.nonce !== expectedNonce) return { ok: false, reason: "nonce" };
  const iss = String(c.iss ?? "");
  if (p === "google" && iss !== "https://accounts.google.com" && iss !== "accounts.google.com") return { ok: false, reason: "issuer" };
  if (p === "apple" && iss !== "https://appleid.apple.com") return { ok: false, reason: "issuer" };
  if (p === "microsoft") {
    const tid = String(c.tid ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(tid) || iss !== `https://login.microsoftonline.com/${tid}/v2.0`) return { ok: false, reason: "issuer" };
  }
  const subject = p === "microsoft" ? `${String(c.tid)}:${String(c.oid ?? c.sub ?? "")}` : String(c.sub ?? "");
  if (!subject || subject.endsWith(":")) return { ok: false, reason: "subject" };
  const email = String(c.email ?? (p === "microsoft" ? c.preferred_username ?? "" : "")).trim().toLowerCase();
  const verifiedFlag = c.email_verified === true || c.email_verified === "true";
  // Microsoft work/school tenants can put any address in "email", so only personal Microsoft accounts count as verified.
  const emailVerified = Boolean(email) && (p === "microsoft" ? String(c.tid) === MICROSOFT_CONSUMER_TENANT : verifiedFlag);
  return {
    ok: true,
    identity: {
      provider: p,
      subject,
      email,
      emailVerified,
      firstName: String(c.given_name ?? extra.firstName ?? "").trim().slice(0, 60),
      lastName: String(c.family_name ?? extra.lastName ?? "").trim().slice(0, 60),
    },
  };
}

/** Same rule as returnTo on the web app: a path on this site only. */
export function safeReturnPath(raw: unknown): string {
  const path = String(raw ?? "").trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.length > 500) return "";
  if (/[\u0000-\u001f]/.test(path) || /^\/(login|register|forgot-password|reset-password)(\/|\?|#|$)/i.test(path)) return "";
  return path;
}
