import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";

import { Public } from "../auth/public.decorator";
import { actorId } from "../reports/utils/actor";
import { FamilyService } from "./family.service";

/**
 * Family & Parental Management. The account always comes from the sign-in
 * token. Sensitive guardian actions also need a fresh password confirmation
 * (the existing POST /auth/reauthenticate → X-Fockis-Reauth header).
 */
@Controller("family")
export class FamilyController {
  constructor(private readonly family: FamilyService) {}

  private me(req: any) {
    const id = actorId(req?.user);
    if (!id) throw new BadRequestException("Sign in again to continue.");
    return id;
  }

  @Get("me")
  status(@Req() req: any) {
    return this.family.me(this.me(req));
  }

  @Post("guardian/activate")
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  activate(@Req() req: any, @Body() body: { attestation?: boolean }) {
    return this.family.activate(this.me(req), req, body?.attestation === true);
  }

  @Get("overview")
  overview(@Req() req: any) {
    return this.family.overview(this.me(req));
  }

  @Post("invitations")
  @Throttle({ default: { limit: 10, ttl: 86_400_000 } })
  invite(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.family.invite(this.me(req), req, body ?? {});
  }

  @Delete("invitations/:id")
  cancel(@Req() req: any, @Param("id") id: string) {
    return this.family.cancelInvite(this.me(req), id);
  }

  @Public()
  @Get("invitations/preview")
  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  preview(@Query("token") token: string) {
    return this.family.preview(String(token ?? "").slice(0, 200));
  }

  @Post("invitations/respond")
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  respond(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.family.respondAsTeen(this.me(req), body ?? {});
  }

  @Post("guardian-requests")
  @Throttle({ default: { limit: 10, ttl: 86_400_000 } })
  requestGuardian(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.family.requestGuardian(this.me(req), body ?? {});
  }

  @Delete("guardian-requests/:id")
  cancelRequest(@Req() req: any, @Param("id") id: string) {
    return this.family.cancelOwnRequest(this.me(req), id);
  }

  @Post("guardian-requests/:id/:action")
  answerRequest(@Req() req: any, @Param("id") id: string, @Param("action") action: string) {
    if (!["accept", "decline"].includes(action)) throw new BadRequestException("Unknown action.");
    return this.family.respondAsGuardian(this.me(req), req, id, action === "accept");
  }

  @Patch("links/:id/restrictions")
  @Throttle({ default: { limit: 60, ttl: 3_600_000 } })
  restrictions(@Req() req: any, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.family.setRestrictions(this.me(req), id, body ?? {});
  }

  @Post("links/:id/revoke")
  revoke(@Req() req: any, @Param("id") id: string) {
    return this.family.revoke(this.me(req), req, id);
  }

  @Post("links/:id/report")
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  report(@Req() req: any, @Param("id") id: string, @Body() body: { message?: string }) {
    return this.family.report(this.me(req), id, String(body?.message ?? ""));
  }

  @Post("requests")
  @Throttle({ default: { limit: 20, ttl: 86_400_000 } })
  createRequest(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.family.createRequest(this.me(req), body ?? {});
  }

  @Post("requests/:id/decide")
  decide(@Req() req: any, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.family.decide(this.me(req), id, body ?? {});
  }

  @Patch("alerts")
  alerts(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.family.updateAlerts(this.me(req), body ?? {});
  }
}
