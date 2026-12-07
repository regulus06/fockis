import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectConnection } from "@nestjs/mongoose";
import { createHash, randomBytes } from "crypto";
import { Connection, Schema, Types } from "mongoose";

import { AccountSecurityService } from "../admin/security/platform-security/account-security.service";
import { publicAppUrl } from "../config/public-url";
import { AuthLoginService } from "./auth-login.service";
import { AuthRegistrationService } from "./auth-registration.service";
import { AuthSecurityService } from "./auth-security.service";
import {
  authorizeUrl,
  configuredProviders,
  endpoints,
  identityFromIdToken,
  isProvider,
  nonceHash,
  safeReturnPath,
  tokenRequestBody,
  type SocialIdentity,
  type SocialProvider,
} from "./social-auth.rules";

export const SOCIAL_NONCE_COOKIE = "fk_social_nonce";

/** One-time codes that hand a finished provider sign-in to the web app (hash only, 2 minutes, single use). */
const SocialLoginCodeSchema = new Schema(
  {
    codeHash: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    provider: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_social_login_codes" },
);

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

@Injectable()
export class SocialAuthService {
  private readonly logger = new Logger(SocialAuthService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly jwt: JwtService,
    private readonly login: AuthLoginService,
    private readonly registration: AuthRegistrationService,
    private readonly security: AuthSecurityService,
    private readonly accounts: AccountSecurityService,
  ) {}

  private get env() {
    return process.env as Record<string, string | undefined>;
  }

  private get users() {
    return this.connection.models["User"];
  }

  private get codes() {
    return this.connection.models["FockisSocialLoginCode"] ?? this.connection.model("FockisSocialLoginCode", SocialLoginCodeSchema);
  }

  providers() {
    return { providers: configuredProviders(this.env) };
  }

  private requireProvider(p: string): SocialProvider {
    if (!isProvider(p) || !configuredProviders(this.env).includes(p)) throw new NotFoundException("This sign-in option isn't available.");
    return p;
  }

  private async audit(userId: string | null, action: string, details = "") {
    const Audit = this.connection.models["AuditLog"];
    if (!Audit) return;
    await Audit.create({ userId: userId ?? undefined, action: `auth.social.${action}`, module: "auth", metadata: { details: details.slice(0, 200) } }).catch(() => undefined);
  }

  /** Start: returns the provider URL plus the browser-bound nonce to store in an HttpOnly cookie. */
  start(p: string, returnTo: unknown, linkTicket?: string) {
    const provider = this.requireProvider(p);
    let linkUser = "";
    if (linkTicket) {
      try {
        const t: any = this.jwt.verify(String(linkTicket));
        if (t?.purpose !== "social_link" || t?.tokenType !== "social_link" || t?.p !== provider) throw new Error("bad");
        linkUser = String(t.u);
      } catch {
        throw new UnauthorizedException("This link has expired. Start again from Settings.");
      }
    }
    const nonce = randomBytes(24).toString("base64url");
    const state = this.jwt.sign({ purpose: "social_state", tokenType: "social_state", p: provider, n: nonceHash(nonce), r: safeReturnPath(returnTo), l: linkUser }, { expiresIn: 600 });
    return { url: authorizeUrl(this.env, provider, state, nonceHash(nonce)), nonce };
  }

  /** Provider came back. Returns the web-app URL to send the browser to. */
  async callback(p: string, input: { code?: string; state?: string; error?: string; user?: string }, cookieNonce: string, req: any): Promise<string> {
    const app = publicAppUrl();
    const fail = (reason: string) => `${app}/login?social_error=${encodeURIComponent(reason)}`;
    if (!isProvider(p) || !configuredProviders(this.env).includes(p)) return fail("unavailable");
    if (input.error) return fail(input.error === "access_denied" || input.error === "user_cancelled_authorize" ? "cancelled" : "provider_error");
    let state: any;
    try {
      state = this.jwt.verify(String(input.state ?? ""));
    } catch {
      return fail("expired");
    }
    if (state?.purpose !== "social_state" || state?.p !== p || !cookieNonce || nonceHash(cookieNonce) !== state.n) return fail("expired");

    let identity: SocialIdentity;
    try {
      const res = await fetch(endpoints(this.env, p).token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: tokenRequestBody(this.env, p, String(input.code ?? "")).toString(),
      });
      const body: any = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id_token) {
        this.logger.warn(`Social token exchange failed (${p}): HTTP ${res.status}`);
        return fail("provider_error");
      }
      let extra: { firstName?: string; lastName?: string } = {};
      if (p === "apple" && input.user) {
        try {
          const u = JSON.parse(String(input.user));
          extra = { firstName: u?.name?.firstName, lastName: u?.name?.lastName };
        } catch {
          /* name is optional */
        }
      }
      const checked = identityFromIdToken(this.env, p, String(body.id_token), state.n, extra);
      if (!checked.ok) {
        this.logger.warn(`Social ID token refused (${p}): ${checked.reason}`);
        return fail("provider_error");
      }
      identity = checked.identity;
    } catch (error) {
      this.logger.warn(`Social sign-in error (${p}): ${String(error)}`);
      return fail("provider_error");
    }

    const field = `socialAccounts.${p}.subject`;
    const owner: any = await this.users.findOne({ [field]: identity.subject }).select("_id isActive").lean().exec();

    // Linking from Settings (the signed-in owner confirmed their password first).
    if (state.l) {
      if (owner && String(owner._id) !== String(state.l)) return `${app}/settings?social=link_taken&provider=${p}`;
      await this.users.updateOne({ _id: new Types.ObjectId(String(state.l)) }, { $set: { [`socialAccounts.${p}`]: { subject: identity.subject, email: identity.email, linkedAt: new Date() } } }).exec();
      await this.audit(String(state.l), "linked", p);
      return `${app}/settings?social=linked&provider=${p}`;
    }

    const back = state.r ? `&returnTo=${encodeURIComponent(state.r)}` : "";
    if (owner) {
      if (owner.isActive === false) return fail("disabled");
      const code = randomBytes(32).toString("base64url");
      await this.codes.create({ codeHash: sha(code), userId: owner._id, provider: p, expiresAt: new Date(Date.now() + 120_000) });
      return `${app}/login?social_code=${encodeURIComponent(code)}${back}`;
    }

    // Never link to an existing account by email alone — the owner signs in with their password and links it in Settings.
    if (identity.email && (await this.users.exists({ email: identity.email }))) return `${app}/login?social_error=account_exists&provider=${p}${back}`;
    if (!identity.emailVerified) return fail("email_unverified");

    // New person: finish sign-up on Fockis (date of birth, policies, username, password).
    const ticket = this.jwt.sign(
      { purpose: "social_signup", tokenType: "social_signup", p, s: identity.subject, e: identity.email, fn: identity.firstName, ln: identity.lastName },
      { expiresIn: 1800 },
    );
    return `${app}/register?social_ticket=${encodeURIComponent(ticket)}${back}`;
  }

  private context(req: any) {
    const ip = this.security.getRequestIp(req) || null;
    const ua = typeof req?.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : null;
    return { ip, userAgent: ua };
  }

  /** One-time code from the callback → the same response as a password sign-in (two-factor still applies). */
  async exchange(code: string, req: any) {
    const now = new Date();
    const row: any = await this.codes.findOneAndUpdate({ codeHash: sha(String(code ?? "")), usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } }).lean().exec();
    if (!row) throw new UnauthorizedException("This sign-in link has expired. Try again.");
    const user: any = await this.users.findById(row.userId).exec();
    if (!user || user.isActive === false) throw new UnauthorizedException("This account can't sign in.");
    await this.audit(String(user._id), "signed_in", row.provider);
    return this.login.completeSignIn(user, { context: this.context(req), rememberMe: false, mfaSatisfied: false });
  }

  /** What the sign-up page may show for a pending social sign-up. */
  ticketInfo(ticket: string) {
    const t = this.readTicket(ticket);
    return { provider: t.p, email: t.e, firstName: t.fn ?? "", lastName: t.ln ?? "" };
  }

  private readTicket(ticket: string): any {
    try {
      const t: any = this.jwt.verify(String(ticket ?? ""));
      if (t?.purpose !== "social_signup" || !isProvider(t.p) || !t.s || !t.e) throw new Error("bad");
      return t;
    } catch {
      throw new UnauthorizedException({ code: "SOCIAL_TICKET_EXPIRED", message: "Your sign-up session expired. Start again." });
    }
  }

  /** Finish a social sign-up through the normal registration rules (age, policies, password), then sign in. */
  async register(body: any, _req: any) {
    const t = this.readTicket(body?.ticket);
    if (await this.users.exists({ [`socialAccounts.${t.p}.subject`]: t.s })) throw new ConflictException("This account is already connected. Sign in instead.");
    const created: any = await this.registration.register(
      body.username,
      t.e,
      body.password,
      body.firstName || t.fn,
      body.lastName || t.ln,
      body.countryCode,
      {
        termsAccepted: body.termsAccepted === true,
        acceptedPolicies: body.acceptedPolicies,
        policyAcceptanceVersion: body.policyAcceptanceVersion,
        policyAcceptedAt: new Date(),
        acceptedPolicyVersions: body.acceptedPolicyVersions,
        marketingEmails: body.marketingEmails === true,
      } as any,
      { dateOfBirth: body.dateOfBirth },
    );
    const userId = String(created?.user?._id ?? "");
    if (!userId) throw new BadRequestException("Unable to create account.");
    await this.users.updateOne({ _id: new Types.ObjectId(userId) }, { $set: { [`socialAccounts.${t.p}`]: { subject: t.s, email: t.e, linkedAt: new Date() } } }).exec();
    await this.audit(userId, "registered", t.p);
    // Hand over through the same one-time code as a provider sign-in, so two-factor and every sign-in check run the usual way.
    const code = randomBytes(32).toString("base64url");
    await this.codes.create({ codeHash: sha(code), userId: new Types.ObjectId(userId), provider: t.p, expiresAt: new Date(Date.now() + 120_000) });
    return { message: created.message, user: { id: userId, username: created.user?.username, ageGroup: created.user?.ageGroup }, socialCode: code };
  }

  // ---------------------------------------------------------------- Settings: connected sign-in methods

  async linked(userId: string) {
    const u: any = await this.users.findById(userId).select("socialAccounts").lean().exec();
    const configured = configuredProviders(this.env);
    return {
      providers: configured.map((p) => ({ provider: p, linked: Boolean(u?.socialAccounts?.[p]?.subject), linkedAt: u?.socialAccounts?.[p]?.linkedAt ?? null })),
    };
  }

  linkTicket(userId: string, p: string, req: any) {
    const provider = this.requireProvider(p);
    this.accounts.assertReauthenticated(req, userId);
    const ticket = this.jwt.sign({ purpose: "social_link", tokenType: "social_link", p: provider, u: userId }, { expiresIn: 300 });
    return { ticket };
  }

  async unlink(userId: string, p: string, req: any) {
    if (!isProvider(p)) throw new NotFoundException("Unknown sign-in option.");
    this.accounts.assertReauthenticated(req, userId);
    await this.users.updateOne({ _id: new Types.ObjectId(userId) }, { $unset: { [`socialAccounts.${p}`]: "" } }).exec();
    await this.audit(userId, "unlinked", p);
    return this.linked(userId);
  }
}
