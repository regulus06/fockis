jest.mock("../admin/security/platform-security/account-security.service", () => ({ AccountSecurityService: class {} }));
jest.mock("./auth-login.service", () => ({ AuthLoginService: class {} }));
jest.mock("./auth-registration.service", () => ({ AuthRegistrationService: class {} }));
jest.mock("./auth-security.service", () => ({ AuthSecurityService: class {} }));

import { JwtService } from "@nestjs/jwt";
import { generateKeyPairSync, verify } from "crypto";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import {
  MICROSOFT_CONSUMER_TENANT,
  appleClientSecret,
  authorizeUrl,
  configuredProviders,
  identityFromIdToken,
  nonceHash,
  safeReturnPath,
} from "./social-auth.rules";
import { SocialAuthService } from "./social-auth.service";

const ENV = {
  API_PUBLIC_URL: "https://api.example.org",
  GOOGLE_CLIENT_ID: "g-client",
  GOOGLE_CLIENT_SECRET: "g-secret",
  MICROSOFT_CLIENT_ID: "m-client",
  MICROSOFT_CLIENT_SECRET: "m-secret",
};

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (claims: Record<string, unknown>) => `${b64({ alg: "RS256" })}.${b64(claims)}.sig`;
const now = () => Math.floor(Date.now() / 1000);

describe("social sign-in rules", () => {
  it("offers a provider only when every key and the API address are set", () => {
    expect(configuredProviders({})).toEqual([]);
    expect(configuredProviders({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" })).toEqual([]);
    expect(configuredProviders(ENV)).toEqual(["google", "microsoft"]);
    expect(configuredProviders({ ...ENV, NODE_ENV: "production", API_PUBLIC_URL: "http://api.example.org" })).toEqual([]);
  });

  it("builds the provider URL with state, nonce and the API callback", () => {
    const u = new URL(authorizeUrl(ENV, "google", "STATE", "NONCE"));
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("redirect_uri")).toBe("https://api.example.org/auth/social/google/callback");
    expect(u.searchParams.get("state")).toBe("STATE");
    expect(u.searchParams.get("nonce")).toBe("NONCE");
  });

  it("checks audience, issuer, expiry and nonce", () => {
    const good = { iss: "https://accounts.google.com", aud: "g-client", exp: now() + 60, sub: "123", email: "a@b.org", email_verified: true, nonce: "N" };
    expect(identityFromIdToken(ENV, "google", idToken(good), "N")).toMatchObject({ ok: true, identity: { subject: "123", email: "a@b.org", emailVerified: true } });
    expect(identityFromIdToken(ENV, "google", idToken({ ...good, aud: "other" }), "N")).toEqual({ ok: false, reason: "audience" });
    expect(identityFromIdToken(ENV, "google", idToken({ ...good, iss: "https://evil" }), "N")).toEqual({ ok: false, reason: "issuer" });
    expect(identityFromIdToken(ENV, "google", idToken({ ...good, exp: now() - 600 }), "N")).toEqual({ ok: false, reason: "expired" });
    expect(identityFromIdToken(ENV, "google", idToken(good), "other")).toEqual({ ok: false, reason: "nonce" });
  });

  it("trusts Microsoft email only for personal accounts", () => {
    const base = { aud: "m-client", exp: now() + 60, oid: "o1", email: "x@contoso.com", nonce: "N" };
    const work = identityFromIdToken(ENV, "microsoft", idToken({ ...base, tid: "11111111-1111-1111-1111-111111111111", iss: "https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0" }), "N");
    const personal = identityFromIdToken(ENV, "microsoft", idToken({ ...base, tid: MICROSOFT_CONSUMER_TENANT, iss: `https://login.microsoftonline.com/${MICROSOFT_CONSUMER_TENANT}/v2.0` }), "N");
    expect(work).toMatchObject({ ok: true, identity: { emailVerified: false } });
    expect(personal).toMatchObject({ ok: true, identity: { emailVerified: true, subject: `${MICROSOFT_CONSUMER_TENANT}:o1` } });
  });

  it("signs Apple's client secret with ES256", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const jwt = appleClientSecret({ APPLE_CLIENT_ID: "com.fockis.web", APPLE_TEAM_ID: "TEAM", APPLE_KEY_ID: "KID", APPLE_PRIVATE_KEY: pem.replace(/\n/g, "\\n") });
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "ES256", kid: "KID" });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toMatchObject({ iss: "TEAM", sub: "com.fockis.web", aud: "https://appleid.apple.com" });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });

  it("only returns to paths on this site", () => {
    expect(safeReturnPath("/settings/family")).toBe("/settings/family");
    expect(safeReturnPath("https://evil.example")).toBe("");
    expect(safeReturnPath("//evil.example")).toBe("");
    expect(safeReturnPath("/login")).toBe("");
  });
});

describe("social sign-in flow", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    (global as any).fetch = undefined;
  });

  function setup() {
    Object.assign(process.env, ENV, { FRONTEND_URL: "https://fockis.example", NODE_ENV: "test" });
    const User = fakeModel();
    const existing = new Types.ObjectId();
    const linked = new Types.ObjectId();
    User.rows.push(
      { _id: existing, email: "owner@example.org", isActive: true },
      { _id: linked, email: "linked@example.org", isActive: true, socialAccounts: { google: { subject: "G-LINKED" } } },
    );
    const connection: any = { models: { User, AuditLog: fakeModel() }, model: () => fakeModel() };
    connection.models.FockisSocialLoginCode = fakeModel();
    const jwt = new JwtService({ secret: "x".repeat(40) });
    const signedIn: any[] = [];
    const login: any = { completeSignIn: async (u: any) => (signedIn.push(String(u._id)), { access_token: "T" }) };
    const security: any = { getRequestIp: () => "1.1.1.1" };
    const svc = new SocialAuthService(connection, jwt, login, {} as any, security, {} as any);
    return { svc, User, jwt, existing, linked, signedIn, connection };
  }

  async function runCallback(t: ReturnType<typeof setup>, claims: Record<string, unknown>, opts: { link?: string; tamperNonce?: boolean } = {}) {
    const { url, nonce } = t.svc.start("google", "/settings/family", opts.link);
    const state = new URL(url).searchParams.get("state")!;
    (global as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id_token: idToken({ iss: "https://accounts.google.com", aud: "g-client", exp: now() + 60, nonce: nonceHash(nonce), ...claims }) }),
    });
    return t.svc.callback("google", { code: "C", state }, opts.tamperNonce ? "wrong" : nonce, {});
  }

  it("a linked provider account gets a one-time code that signs in once", async () => {
    const t = setup();
    const to = await runCallback(t, { sub: "G-LINKED", email: "linked@example.org", email_verified: true });
    expect(to).toMatch(/^https:\/\/fockis\.example\/login\?social_code=/);
    expect(to).toContain("returnTo=%2Fsettings%2Ffamily");
    const code = new URL(to).searchParams.get("social_code")!;
    expect(await t.svc.exchange(code, {})).toEqual({ access_token: "T" });
    expect(t.signedIn).toEqual([String(t.linked)]);
    await expect(t.svc.exchange(code, {})).rejects.toThrow("expired");
  });

  it("never links an existing account by email alone", async () => {
    const t = setup();
    const to = await runCallback(t, { sub: "G-NEW", email: "owner@example.org", email_verified: true });
    expect(to).toContain("social_error=account_exists");
    expect(t.User.rows[0].socialAccounts).toBeUndefined();
  });

  it("a new verified person is sent to finish sign-up (age, policies, password)", async () => {
    const t = setup();
    const to = await runCallback(t, { sub: "G-NEW", email: "new@example.org", email_verified: true, given_name: "Ana" });
    expect(to).toContain("/register?social_ticket=");
    const ticket = new URL(to).searchParams.get("social_ticket")!;
    expect(t.svc.ticketInfo(ticket)).toEqual({ provider: "google", email: "new@example.org", firstName: "Ana", lastName: "" });
  });

  it("refuses a callback from a different browser (nonce cookie mismatch) or an unverified email", async () => {
    const t = setup();
    expect(await runCallback(t, { sub: "G-LINKED", email_verified: true }, { tamperNonce: true })).toContain("social_error=expired");
    expect(await runCallback(t, { sub: "G-X", email: "x@example.org", email_verified: false })).toContain("social_error=email_unverified");
  });

  it("links a provider only through a ticket issued to the signed-in owner, and never to two accounts", async () => {
    const t = setup();
    (t.svc as any).accounts.assertReauthenticated = () => undefined;
    const { ticket } = t.svc.linkTicket(String(t.existing), "google", {});
    expect(await runCallback(t, { sub: "G-OWNER" }, { link: ticket })).toContain("/settings?social=linked");
    expect(t.User.rows[0].socialAccounts.google.subject).toBe("G-OWNER");
    expect(await runCallback(t, { sub: "G-LINKED" }, { link: ticket })).toContain("social=link_taken");
  });

  it("social sign-up goes through normal registration, links the provider and hands over a one-time code", async () => {
    const t = setup();
    const created = new Types.ObjectId();
    const calls: any[] = [];
    (t.svc as any).registration.register = async (...args: any[]) => {
      calls.push(args);
      t.User.rows.push({ _id: created, email: args[1], isActive: true });
      return { message: "User created successfully.", user: { _id: created, username: args[0], ageGroup: "adult" } };
    };
    const to = await runCallback(t, { sub: "G-NEW2", email: "ana@example.org", email_verified: true });
    const ticket = new URL(to).searchParams.get("social_ticket")!;
    const res: any = await t.svc.register({ ticket, username: "ana", password: "Long-Pass-123!", countryCode: "HT", dateOfBirth: "1990-01-01", termsAccepted: true, email: "attacker@example.org" }, {});
    expect(calls[0][1]).toBe("ana@example.org"); // email comes from the provider ticket, not the form
    expect(calls[0][7]).toEqual({ dateOfBirth: "1990-01-01" }); // age rules still run in registration
    expect(t.User.rows.find((u: any) => String(u._id) === String(created)).socialAccounts.google.subject).toBe("G-NEW2");
    expect(await t.svc.exchange(res.socialCode, {})).toEqual({ access_token: "T" });
    await expect(t.svc.register({ ticket }, {})).rejects.toThrow("already connected");
  });

  it("flow tokens can't be used as sign-in tokens", () => {
    const t = setup();
    const { url } = t.svc.start("google", "");
    const state: any = t.jwt.decode(new URL(url).searchParams.get("state")!);
    expect(state.tokenType).toBe("social_state");
    expect(state.sub).toBeUndefined();
  });
});
