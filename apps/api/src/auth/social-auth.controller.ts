import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { actorId } from "../reports/utils/actor";
import { Public } from "./public.decorator";
import { SOCIAL_NONCE_COOKIE, SocialAuthService } from "./social-auth.service";

function readCookie(req: Request, name: string) {
  const raw = String(req.headers?.cookie ?? "");
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

/**
 * Apple, Google and Microsoft sign-in. The browser is sent to the provider
 * and back here; the session itself is handed to the web app with a
 * one-time code, never a token in the URL.
 */
@Controller("auth/social")
export class SocialAuthController {
  constructor(private readonly social: SocialAuthService) {}

  @Public()
  @Get("providers")
  providers() {
    return this.social.providers();
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get(":provider/start")
  start(@Param("provider") provider: string, @Query("returnTo") returnTo: string, @Query("link") link: string, @Res() res: Response) {
    const { url, nonce } = this.social.start(provider, returnTo, link || undefined);
    // Apple returns with a cross-site form POST, so the cookie must be SameSite=None (and Secure).
    res.cookie(SOCIAL_NONCE_COOKIE, nonce, { httpOnly: true, secure: true, sameSite: "none", path: "/auth/social", maxAge: 600_000 });
    return res.redirect(302, url);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get(":provider/callback")
  async callbackGet(@Param("provider") provider: string, @Query() q: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    const to = await this.social.callback(provider, q ?? {}, readCookie(req, SOCIAL_NONCE_COOKIE), req);
    res.clearCookie(SOCIAL_NONCE_COOKIE, { path: "/auth/social", secure: true, sameSite: "none" });
    return res.redirect(302, to);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(":provider/callback")
  async callbackPost(@Param("provider") provider: string, @Body() body: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    const to = await this.social.callback(provider, body ?? {}, readCookie(req, SOCIAL_NONCE_COOKIE), req);
    res.clearCookie(SOCIAL_NONCE_COOKIE, { path: "/auth/social", secure: true, sameSite: "none" });
    return res.redirect(303, to);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("exchange")
  exchange(@Body() body: { code?: string }, @Req() req: Request) {
    return this.social.exchange(String(body?.code ?? "").slice(0, 200), req);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("ticket")
  ticket(@Body() body: { ticket?: string }) {
    return this.social.ticketInfo(String(body?.ticket ?? ""));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("register")
  register(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.social.register(body ?? {}, req);
  }

  @Get("linked")
  linked(@Req() req: any) {
    return this.social.linked(this.me(req));
  }

  @Post(":provider/link-ticket")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  linkTicket(@Param("provider") provider: string, @Req() req: any) {
    return this.social.linkTicket(this.me(req), provider, req);
  }

  @Delete(":provider")
  unlink(@Param("provider") provider: string, @Req() req: any) {
    return this.social.unlink(this.me(req), provider, req);
  }

  private me(req: any) {
    const id = actorId(req?.user);
    if (!id) throw new BadRequestException("Sign in again to continue.");
    return id;
  }
}
