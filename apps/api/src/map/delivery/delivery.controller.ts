import { Body, Controller, Get, Param, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { memoryStorage } from "multer";
import type { Request } from "express";

import { RbacGuard } from "../../admin/rbac/rbac.guard";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { Public } from "../../auth/public.decorator";
import type { Actor } from "../../reports/utils/actor";
import type { UploadedSupportFile } from "../../support/services/support-attachments.service";
import { DeliveryService } from "./delivery.service";
import { DeliveryIdentityService } from "./delivery-identity.service";

type Body_ = Record<string, any>;
const actorOf = (req: Request): Actor | null => ((req as any).user as Actor) ?? null;
const uid = (req: Request) => {
  const u = (req as any).user ?? {};
  return String(u.id || u.userId || u._id || u.sub || "");
};
const UPLOAD = { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } };

/**
 * Fockis Delivery for customers and couriers (signed in), plus the public
 * tracking link:
 *   GET  /delivery/options
 *   POST /delivery/quote                    price before confirming (road distance, zone pricing)
 *   POST /delivery/orders                   create (idempotencyKey + expectedTotal)
 *   GET  /delivery/orders, /delivery/orders/:id
 *   POST /delivery/orders/:id/cancel | /tracking-link
 *   GET  /delivery/track/:token             public, time-limited, no phone numbers
 *   GET/PUT /delivery/courier               my application;  POST /delivery/courier/documents/:kind, /submit
 *   POST /delivery/courier/online           { online }
 *   GET  /delivery/courier/jobs | /active | /earnings
 *   POST /delivery/courier/jobs/:id/accept | /decline | /status | /proof
 *   POST /delivery/courier/location
 *   GET  /delivery/face                    which steps need a face photo, notice, consent
 *   POST /delivery/face/consent             { version }
 *   POST /delivery/face/start?step=…        the app opened the camera (photo must follow within 2 min)
 *   POST /delivery/face?step=order|accept|pickup|deliver   live photo (multipart "photo" + challengeId)
 */
@Controller("delivery")
@UseGuards(JwtAuthGuard)
export class DeliveryController {
  constructor(
    private readonly d: DeliveryService,
    private readonly faces: DeliveryIdentityService,
  ) {}

  @Get("face")
  faceStatus(@Req() req: Request) {
    return this.faces.status(uid(req));
  }

  @Post("face/consent")
  faceConsent(@Req() req: Request, @Body() b: Body_) {
    return this.faces.consent(uid(req), String(b?.version ?? ""));
  }

  @Throttle({ default: { limit: 40, ttl: 60 * 60_000 } })
  @Post("face/start")
  faceStart(@Req() req: Request, @Query("step") step: string) {
    return this.faces.start(uid(req), String(step ?? ""));
  }

  @Throttle({ default: { limit: 40, ttl: 60 * 60_000 } })
  @Post("face")
  @UseInterceptors(FileInterceptor("photo", { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  faceCapture(@Req() req: Request, @Query("step") step: string, @Body() b: Body_, @UploadedFile() file: UploadedSupportFile) {
    return this.faces.capture(uid(req), String(step ?? ""), b?.challengeId, file);
  }

  @Get("options")
  options() {
    return this.d.options();
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("quote")
  async quote(@Req() req: Request, @Body() b: Body_) {
    const { inputs: _i, ...q } = await this.d.quote(uid(req), actorOf(req), b);
    return q;
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("orders")
  create(@Req() req: Request, @Body() b: Body_) {
    return this.d.create(uid(req), actorOf(req), b);
  }

  @Get("orders")
  mine(@Req() req: Request) {
    return this.d.mine(uid(req));
  }

  @Get("orders/:id")
  one(@Req() req: Request, @Param("id") id: string) {
    return this.d.getMine(uid(req), id);
  }

  @Post("orders/:id/cancel")
  cancel(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.cancel(uid(req), id, b);
  }

  @Post("orders/:id/tracking-link")
  link(@Req() req: Request, @Param("id") id: string) {
    return this.d.newTrackingLink(uid(req), id);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("track/:token")
  track(@Param("token") token: string) {
    return this.d.track(token);
  }

  @Get("courier")
  courier(@Req() req: Request) {
    return this.d.myCourier(uid(req));
  }

  @Put("courier")
  saveCourier(@Req() req: Request, @Body() b: Body_) {
    return this.d.saveApplication(uid(req), actorOf(req), b);
  }

  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @Post("courier/documents/:kind")
  @UseInterceptors(FileInterceptor("file", UPLOAD))
  document(@Req() req: Request, @Param("kind") kind: string, @UploadedFile() file: UploadedSupportFile) {
    return this.d.uploadDocument(uid(req), kind, file);
  }

  @Post("courier/submit")
  submit(@Req() req: Request) {
    return this.d.submitApplication(uid(req), actorOf(req));
  }

  @Post("courier/online")
  online(@Req() req: Request, @Body() b: Body_) {
    return this.d.setOnline(uid(req), b?.online === true);
  }

  @Get("courier/jobs")
  jobs(@Req() req: Request) {
    return this.d.available(uid(req));
  }

  @Get("courier/active")
  active(@Req() req: Request) {
    return this.d.activeJobs(uid(req));
  }

  @Get("courier/earnings")
  earnings(@Req() req: Request) {
    return this.d.earnings(uid(req));
  }

  @Post("courier/jobs/:id/accept")
  accept(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.accept(uid(req), id, b ?? {});
  }

  @Post("courier/jobs/:id/decline")
  decline(@Req() req: Request, @Param("id") id: string) {
    return this.d.decline(uid(req), id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("courier/jobs/:id/status")
  status(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.advance(uid(req), id, b);
  }

  @Post("courier/jobs/:id/proof")
  @UseInterceptors(FileInterceptor("file", UPLOAD))
  proof(@Req() req: Request, @Param("id") id: string, @UploadedFile() file: UploadedSupportFile) {
    return this.d.proofPhoto(uid(req), id, file);
  }

  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post("courier/location")
  location(@Req() req: Request, @Body() b: Body_) {
    return this.d.location(uid(req), b);
  }
}

/** Admin Center → Maps → Delivery (permissions checked in the service). */
@Controller("admin/map/delivery")
@UseGuards(RbacGuard)
export class DeliveryAdminController {
  constructor(
    private readonly d: DeliveryService,
    private readonly faces: DeliveryIdentityService,
  ) {}

  @Get("face-settings")
  faceSettings(@Req() req: Request) {
    return this.faces.adminSettings(actorOf(req));
  }

  @Put("face-settings")
  saveFaceSettings(@Req() req: Request, @Body() b: Body_) {
    return this.faces.saveSettings(actorOf(req), b);
  }

  @Get("orders/:id/faces")
  orderFaces(@Req() req: Request, @Param("id") id: string) {
    return this.faces.forOrder(actorOf(req), id);
  }

  @Get("orders/:id/faces/:photoId")
  openFace(@Req() req: Request, @Param("id") id: string, @Param("photoId") photoId: string) {
    return this.faces.open(actorOf(req), id, photoId);
  }

  @Post("orders/:id/faces/:photoId/hold")
  holdFace(@Req() req: Request, @Param("id") id: string, @Param("photoId") photoId: string, @Body() b: Body_) {
    return this.faces.hold(actorOf(req), id, photoId, b);
  }

  @Get("stats")
  stats(@Req() req: Request) {
    return this.d.adminStats(actorOf(req));
  }

  @Get("zones")
  zones(@Req() req: Request) {
    return this.d.adminZones(actorOf(req));
  }

  @Post("zones")
  createZone(@Req() req: Request, @Body() b: Body_) {
    return this.d.saveZone(actorOf(req), null, b);
  }

  @Put("zones/:id")
  updateZone(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.saveZone(actorOf(req), id, b);
  }

  @Get("orders")
  orders(@Req() req: Request, @Query() q: Body_) {
    return this.d.adminOrders(actorOf(req), q);
  }

  @Get("orders/:id")
  order(@Req() req: Request, @Param("id") id: string) {
    return this.d.adminOrder(actorOf(req), id);
  }

  @Get("orders/:id/proof-photo")
  proofPhoto(@Req() req: Request, @Param("id") id: string) {
    return this.d.adminProofPhoto(actorOf(req), id);
  }

  @Post("orders/:id/action")
  orderAction(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.adminOrderAction(actorOf(req), id, b);
  }

  @Get("couriers")
  couriers(@Req() req: Request, @Query() q: Body_) {
    return this.d.adminCouriers(actorOf(req), q);
  }

  @Get("couriers/:id")
  courier(@Req() req: Request, @Param("id") id: string) {
    return this.d.adminCourier(actorOf(req), id);
  }

  @Get("couriers/:id/document")
  document(@Req() req: Request, @Param("id") id: string, @Query("key") key: string) {
    return this.d.courierDocument(actorOf(req), id, key);
  }

  @Post("couriers/:id/review")
  review(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.d.reviewCourier(actorOf(req), id, b);
  }
}
