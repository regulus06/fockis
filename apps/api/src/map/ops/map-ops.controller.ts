import { Body, Controller, Delete, ForbiddenException, Get, Injectable, Optional, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { Connection } from "mongoose";

import { RbacGuard } from "../../admin/rbac/rbac.guard";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../../auth/optional-jwt-auth.guard";
import { Public } from "../../auth/public.decorator";
import { hasPermission, isSuperAdmin, type Actor } from "../../reports/utils/actor";
import { MAP_STAFF_PERMISSION, MapAvailabilityService } from "./availability.service";
import { REPORTS_MODERATE, REPORTS_VIEW, RoadReportsService } from "./road-reports.service";
import { MAP_FEATURES } from "./map-ops.constants";
import type { Lean } from "./map-ops.schemas";
import { DeliveryService } from "../delivery/delivery.service";

const actorOf = (req: Request): Actor | null => ((req as any).user as Actor) ?? null;
const userIdOf = (req: Request) => {
  const u = (req as any).user ?? {};
  return String(u.id || u.userId || u._id || u.sub || "");
};
const num = (v?: string) => (v === undefined || v === "" ? NaN : Number(v));

/**
 * Public Maps operations:
 *   GET  /map/availability?cc=HT&department=&commune=   which features work here (for this viewer)
 *   GET  /map/road-reports?south=&west=&north=&east=    active reports in view (no reporter identity)
 *   GET  /map/road-reports/mine
 *   POST /map/road-reports                              report a problem (signed in)
 *   POST /map/road-reports/:id/confirm | /gone          still there / no longer there
 */
@Controller("map")
@UseGuards(JwtAuthGuard)
export class MapOpsController {
  constructor(
    private readonly availability: MapAvailabilityService,
    private readonly reports: RoadReportsService,
  ) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("availability")
  async features(@Req() req: Request, @Query("cc") cc: string, @Query("department") department?: string, @Query("commune") commune?: string) {
    const code = String(cc || "HT").toUpperCase();
    return { countryCode: code, features: await this.availability.resolve(code, { department, commune }, actorOf(req)) };
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("road-reports")
  inBounds(@Req() req: Request, @Query("south") south: string, @Query("west") west: string, @Query("north") north: string, @Query("east") east: string) {
    return this.reports.inBounds({ south: num(south), west: num(west), north: num(north), east: num(east) }, userIdOf(req));
  }

  @Get("road-reports/mine")
  mine(@Req() req: Request) {
    return this.reports.mine(userIdOf(req));
  }

  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @Post("road-reports")
  create(@Req() req: Request, @Body() body: Lean) {
    return this.reports.create(userIdOf(req), actorOf(req), body);
  }

  @Throttle({ default: { limit: 60, ttl: 60 * 60_000 } })
  @Post("road-reports/:id/:vote")
  vote(@Req() req: Request, @Param("id") id: string, @Param("vote") vote: string) {
    if (vote !== "confirm" && vote !== "gone") throw new ForbiddenException("Unknown action.");
    return this.reports.vote(userIdOf(req), id, vote);
  }
}

/** Real counts for the Maps admin overview (nothing estimated). */
@Injectable()
export class MapOpsOverviewService {
  constructor(
    private readonly reports: RoadReportsService,
    private readonly availability: MapAvailabilityService,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional() private readonly delivery?: DeliveryService,
  ) {}

  async overview(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, MAP_STAFF_PERMISSION) || hasPermission(a, REPORTS_VIEW) || hasPermission(a, "map.addresses.view"))) throw new ForbiddenException("You don't have access to Maps administration.");
    const m = (name: string) => this.connection?.models[name];
    const count = async (name: string, f: Lean) => {
      const model = m(name);
      return model ? Number(await model.countDocuments(f)) : null;
    };
    await this.reports.expire();
    const [addresses, addressesVerified, addressesPending, placesApproved, placesPending, placesRejected, savedRoutes, reports] = await Promise.all([
      count("SavedLocation", {}),
      count("SavedLocation", { verificationStatus: "verified" }),
      count("SavedLocation", { verificationStatus: { $in: ["pending", "needs_info"] } }),
      count("PublicPlace", { status: "approved" }),
      count("PublicPlace", { status: "pending" }),
      count("PublicPlace", { status: "rejected" }),
      count("SavedRoute", {}),
      this.reports.counts(),
    ]);
    const ht = await this.availability.resolve("HT", {}, null);
    const canDelivery = isSuperAdmin(a) || hasPermission(a, "map.delivery.view") || hasPermission(a, "map.delivery.manage") || hasPermission(a, "map.couriers.review");
    // Delivery figures (including revenue) only for staff with delivery access.
    const delivery = this.delivery && canDelivery ? await this.delivery.stats() : null;
    return {
      stats: { addresses, addressesVerified, addressesPending, placesApproved, placesPending, placesRejected, savedRoutes, reports },
      delivery,
      haiti: MAP_FEATURES.map((f) => ({ feature: f, label: ht[f].label, stage: ht[f].stage, stageLabel: ht[f].stageLabel, source: ht[f].source })),
      /** Things the platform does not record yet — shown as "not tracked", never as zero. */
      notTracked: ["Active map users", "Offline map downloads"],
      can: {
        reports: isSuperAdmin(a) || hasPermission(a, REPORTS_VIEW) || hasPermission(a, REPORTS_MODERATE),
        addresses: isSuperAdmin(a) || hasPermission(a, "map.addresses.view"),
        availability: isSuperAdmin(a) || hasPermission(a, MAP_STAFF_PERMISSION),
        manageAvailability: isSuperAdmin(a),
        delivery: canDelivery,
      },
    };
  }
}

/**
 * Admin Center → Maps (permissions checked again in the services):
 *   GET    /admin/map/overview
 *   GET    /admin/map/availability            (map.admin.view)
 *   PUT    /admin/map/availability            (Super Admin)
 *   DELETE /admin/map/availability/:id        (Super Admin)
 *   GET    /admin/map/reports, /admin/map/reports/:id      (map.reports.view)
 *   POST   /admin/map/reports/:id/review                   (map.reports.moderate)
 */
@Controller("admin/map")
@UseGuards(RbacGuard)
export class MapOpsAdminController {
  constructor(
    private readonly availability: MapAvailabilityService,
    private readonly reports: RoadReportsService,
    private readonly overviewSvc: MapOpsOverviewService,
  ) {}

  @Get("overview")
  overview(@Req() req: Request) {
    return this.overviewSvc.overview(actorOf(req));
  }

  @Get("availability")
  list(@Req() req: Request) {
    return this.availability.adminList(actorOf(req));
  }

  @Put("availability")
  set(@Req() req: Request, @Body() body: Lean) {
    return this.availability.set(actorOf(req), body);
  }

  @Delete("availability/:id")
  clear(@Req() req: Request, @Param("id") id: string) {
    return this.availability.clear(actorOf(req), id);
  }

  @Get("reports")
  reportsList(@Req() req: Request, @Query() q: Lean) {
    return this.reports.adminList(actorOf(req), q);
  }

  @Get("reports/:id")
  report(@Req() req: Request, @Param("id") id: string) {
    return this.reports.adminDetail(actorOf(req), id);
  }

  @Post("reports/:id/review")
  review(@Req() req: Request, @Param("id") id: string, @Body() body: Lean) {
    return this.reports.review(actorOf(req), id, body);
  }
}
