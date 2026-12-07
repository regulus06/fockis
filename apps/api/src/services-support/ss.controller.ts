/**
 * Official Fockis Services & Support Center — routes.
 *
 *   /services-support/...        public page, forms, tracking, My Services & Support
 *   /admin/services-support/...  App Admin Center (RbacGuard + platform permissions)
 *
 * The existing Help & Support routes (/support/..., /admin/support/...) are unchanged.
 */

import { BadRequestException, Body, ForbiddenException, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req, Res, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor, FilesInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { memoryStorage } from "multer";

import { Permissions } from "../admin/rbac/permissions.decorator";
import { Permission } from "../admin/rbac/permissions.enum";
import { RbacGuard } from "../admin/rbac/rbac.guard";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt-auth.guard";
import { Public } from "../auth/public.decorator";
import { actorId, hasPermission, type Actor } from "../reports/utils/actor";
import { SupportAttachmentsService, type UploadedSupportFile } from "../support/services/support-attachments.service";
import { ATTACHMENT_MAX_BYTES, HELP_IMAGE_MAX_BYTES } from "../support/support.constants";
import { SsAdminService } from "./ss-admin.service";
import { SsBookingService } from "./ss-booking.service";
import { SsDeskService, type ReqInfo } from "./ss-desk.service";
import { SsPublicService } from "./ss-public.service";
import { SsRemoteService } from "./ss-remote.service";

type Body_ = Record<string, any>;
const files = () => FilesInterceptor("files", 8, { storage: memoryStorage(), limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 8 } });
const actorOf = (req: Request): Actor | null => ((req as any).user as Actor) ?? null;

/** Multipart forms send their fields as JSON in "data". */
function bodyOf(b: Body_): Body_ {
  if (typeof b?.data === "string") {
    try {
      const parsed = JSON.parse(b.data);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      throw new BadRequestException("The form could not be read.");
    }
  }
  return b ?? {};
}
const fileList = (f: unknown) => (Array.isArray(f) ? (f as UploadedSupportFile[]) : []);

@Controller("services-support")
export class SsPublicController {
  constructor(private readonly pub: SsPublicService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get("page")
  page(@Query("preview") preview: string | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (preview) res.setHeader("X-Robots-Tag", "noindex");
    return this.pub.page(actorOf(req), preview === "1");
  }

  @Public()
  @Get("services")
  services() {
    return this.pub.serviceList();
  }

  /** Public service catalog (visible services only) with server-side filters. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("catalog")
  catalog(@Query() q: Body_) {
    return this.pub.catalog(q);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("catalog/:slug")
  catalogService(@Param("slug") slug: string) {
    return this.pub.serviceBySlug(slug);
  }

  /** Help & Support home: availability, hours, categories; own counts when signed in. */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("hub")
  hub(@Req() req: Request) {
    const a = actorOf(req);
    return this.pub.hub(a ? actorId(a) : null);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("search")
  search(@Query("q") q: string, @Query("category") category: string) {
    return this.pub.search(q, category);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("entities")
  entities(@Query("q") q: string) {
    return this.pub.findEntities(q);
  }

  @Get("prefill")
  prefill(@Req() req: Request) {
    return this.pub.prefill(actorId(actorOf(req)));
  }

  /** kind: service_request | ticket | consultation | contact */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @Post("submit/:kind")
  @UseInterceptors(files())
  submit(@Param("kind") kind: string, @Body() b: Body_, @UploadedFiles() f: unknown, @Req() req: Request) {
    const a = actorOf(req);
    return this.pub.submit(kind, bodyOf(b), fileList(f), { userId: a ? actorId(a) : null, ip: req.ip ?? null });
  }

  /* ---------------------------------------------------------- tracking */

  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  @Post("track/request")
  trackRequest(@Body() b: Body_) {
    return this.pub.requestCode(b);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 15 * 60_000 } })
  @Post("track/verify")
  trackVerify(@Body() b: Body_) {
    return this.pub.verifyCode(b);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("track/case")
  tracked(@Headers("x-track-token") token: string, @Res({ passthrough: true }) res: Response) {
    res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader("Cache-Control", "no-store");
    return this.pub.tracked(token);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 10 * 60_000 } })
  @Post("track/case/reply")
  @UseInterceptors(files())
  trackedReply(@Headers("x-track-token") token: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.pub.trackedReply(token, bodyOf(b), fileList(f));
  }

  @Public()
  @Get("track/case/file")
  trackedFile(@Headers("x-track-token") token: string, @Query("key") key: string) {
    return this.pub.trackedFile(token, key);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @Post("track/case/:action")
  trackedAction(@Headers("x-track-token") token: string, @Param("action") action: string, @Body() b: Body_) {
    return this.pub.trackedAction(token, action, b);
  }

  /* ------------------------------------------ My Services & Support (signed in) */

  @Get("mine")
  mine(@Req() req: Request, @Query() q: Body_) {
    return this.pub.mine(actorId(actorOf(req)), q);
  }

  @Get("mine/:id")
  mineOne(@Req() req: Request, @Param("id") id: string) {
    return this.pub.mineOne(actorId(actorOf(req)), id);
  }

  @Get("mine/:id/file")
  mineFile(@Req() req: Request, @Param("id") id: string, @Query("key") key: string) {
    return this.pub.mineFile(actorId(actorOf(req)), id, key);
  }

  @Throttle({ default: { limit: 30, ttl: 10 * 60_000 } })
  @Post("mine/:id/reply")
  @UseInterceptors(files())
  mineReply(@Req() req: Request, @Param("id") id: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.pub.mineReply(actorId(actorOf(req)), id, bodyOf(b), fileList(f));
  }

  @Post("mine/:id/:action")
  mineAction(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: Body_) {
    return this.pub.mineAction(actorId(actorOf(req)), id, action, b);
  }
}

const P = Permission;

@Controller("admin/services-support")
@UseGuards(RbacGuard)
export class SsAdminController {
  constructor(
    private readonly admin: SsAdminService,
    private readonly attachments: SupportAttachmentsService,
    private readonly desk: SsDeskService,
  ) {}

  /** Which Services & Support permissions the signed-in person has (all false for non-staff). */
  @Get("me")
  me(@Req() req: Request) {
    return this.admin.me(actorOf(req)!);
  }

  @Get("overview")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  overview(@Req() req: Request, @Query() q: Body_) {
    return this.admin.overview(actorOf(req)!, q);
  }

  @Get("cases")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  list(@Req() req: Request, @Query() q: Body_) {
    return this.admin.list(actorOf(req)!, q);
  }

  @Get("cases/export")
  @Permissions(P.SERVICES_SUPPORT_EXPORT)
  async export(@Req() req: Request, @Query() q: Body_, @Res() res: Response) {
    const file = await this.admin.exportCsv(actorOf(req)!, q);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(file.body);
  }

  @Post("cases/bulk")
  @Permissions(P.SERVICES_SUPPORT_MANAGE)
  bulk(@Req() req: Request, @Body() b: Body_) {
    return this.admin.bulk(actorOf(req)!, b);
  }

  @Post("cases/new/:kind")
  @Permissions(P.SERVICES_SUPPORT_MANAGE)
  @UseInterceptors(files())
  create(@Req() req: Request, @Param("kind") kind: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.admin.create(actorOf(req)!, kind, bodyOf(b), fileList(f));
  }

  @Get("cases/:id")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  async get(@Req() req: Request, @Param("id") id: string) {
    const out = await this.admin.get(actorOf(req)!, id);
    await this.desk.viewed(actorOf(req)!, id);
    return out;
  }

  @Patch("cases/:id")
  @Permissions(P.SERVICES_SUPPORT_MANAGE)
  update(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.admin.update(actorOf(req)!, id, b);
  }

  @Post("cases/:id/submit")
  @Permissions(P.SERVICES_SUPPORT_MANAGE)
  submitDraft(@Req() req: Request, @Param("id") id: string) {
    return this.admin.submitDraft(actorOf(req)!, id);
  }

  @Post("cases/:id/replies")
  @Permissions(P.SERVICES_SUPPORT_REPLY)
  @UseInterceptors(files())
  reply(@Req() req: Request, @Param("id") id: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.admin.reply(actorOf(req)!, id, bodyOf(b), fileList(f));
  }

  @Post("cases/:id/notes")
  @Permissions(P.SERVICES_SUPPORT_NOTES)
  note(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.admin.note(actorOf(req)!, id, b);
  }

  @Post("cases/:id/files")
  @Permissions(P.SERVICES_SUPPORT_MANAGE)
  @UseInterceptors(files())
  addFiles(@Req() req: Request, @Param("id") id: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.admin.addFiles(actorOf(req)!, id, fileList(f), bodyOf(b)?.visibleToCustomer === true);
  }

  @Get("cases/:id/file")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  file(@Req() req: Request, @Param("id") id: string, @Query("key") key: string) {
    return this.admin.file(actorOf(req)!, id, key);
  }

  /* --------------------------------------------------------- customers */

  @Get("customers")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  customers(@Req() req: Request, @Query() q: Body_) {
    return this.admin.customers(actorOf(req)!, q);
  }

  @Post("customers")
  @Permissions(P.SERVICES_SUPPORT_CUSTOMERS)
  @UseInterceptors(files())
  createCustomer(@Req() req: Request, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.admin.saveCustomer(actorOf(req)!, null, bodyOf(b), fileList(f));
  }

  @Get("customers/:id")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  customer(@Req() req: Request, @Param("id") id: string) {
    return this.admin.customer(actorOf(req)!, id);
  }

  @Patch("customers/:id")
  @Permissions(P.SERVICES_SUPPORT_CUSTOMERS)
  @UseInterceptors(files())
  updateCustomer(@Req() req: Request, @Param("id") id: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.admin.saveCustomer(actorOf(req)!, id, bodyOf(b), fileList(f));
  }

  @Get("customers/:id/file")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  customerFile(@Req() req: Request, @Param("id") id: string, @Query("key") key: string) {
    return this.admin.customerFile(actorOf(req)!, id, key);
  }

  @Post("customers/:id/merge")
  @Permissions(P.SERVICES_SUPPORT_CUSTOMERS)
  merge(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.admin.mergeCustomer(actorOf(req)!, id, b);
  }

  /* -------------------------------------------------------------- page */

  @Get("page")
  @Permissions(P.SERVICES_SUPPORT_PAGE_EDIT)
  pageGet(@Req() req: Request) {
    return this.admin.pageGet(actorOf(req)!);
  }

  @Patch("page/draft")
  @Permissions(P.SERVICES_SUPPORT_PAGE_EDIT)
  pageSave(@Req() req: Request, @Body() b: Body_) {
    return this.admin.pageSave(actorOf(req)!, b);
  }

  @Post("page/publish")
  @Permissions(P.SERVICES_SUPPORT_PAGE_PUBLISH)
  pagePublish(@Req() req: Request, @Body() b: Body_) {
    return this.admin.pagePublish(actorOf(req)!, b);
  }

  @Post("page/discard")
  @Permissions(P.SERVICES_SUPPORT_PAGE_EDIT)
  pageDiscard(@Req() req: Request) {
    return this.admin.pageDiscard(actorOf(req)!);
  }

  @Get("page/versions")
  @Permissions(P.SERVICES_SUPPORT_PAGE_EDIT)
  pageVersions(@Req() req: Request) {
    return this.admin.pageVersions(actorOf(req)!);
  }

  @Post("page/restore")
  @Permissions(P.SERVICES_SUPPORT_PAGE_PUBLISH)
  pageRestore(@Req() req: Request, @Body() b: Body_) {
    return this.admin.pageRestore(actorOf(req)!, b);
  }

  /** Public image for the page or a service (served from /uploads/media). */
  @Post("images")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: HELP_IMAGE_MAX_BYTES, files: 1 } }))
  image(@Req() req: Request, @UploadedFile() file: UploadedSupportFile | undefined) {
    const a = actorOf(req);
    // Either permission is enough (RbacGuard would require both if both were listed).
    if (!hasPermission(a, P.SERVICES_SUPPORT_PAGE_EDIT) && !hasPermission(a, P.SERVICES_SUPPORT_CATALOG)) throw new ForbiddenException("You do not have permission to upload images here.");
    return this.attachments.uploadHelpImage(file);
  }

  /* ----------------------------------------------------------- catalog */

  @Get("services")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  catalog(@Req() req: Request) {
    return this.admin.catalog(actorOf(req)!);
  }

  @Post("services")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  createService(@Req() req: Request, @Body() b: Body_) {
    return this.admin.saveService(actorOf(req)!, null, b);
  }

  @Post("services/reorder")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  reorder(@Req() req: Request, @Body() b: Body_) {
    return this.admin.reorderServices(actorOf(req)!, b);
  }

  @Patch("services/:id")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  updateService(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.admin.saveService(actorOf(req)!, id, b);
  }

  @Post("services/:id/duplicate")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  duplicateService(@Req() req: Request, @Param("id") id: string) {
    return this.admin.duplicateService(actorOf(req)!, id);
  }

  @Post("categories")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  createCategory(@Req() req: Request, @Body() b: Body_) {
    return this.admin.saveCategory(actorOf(req)!, null, b);
  }

  @Post("categories/reorder")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  reorderCategories(@Req() req: Request, @Body() b: Body_) {
    return this.admin.reorderCategories(actorOf(req)!, b);
  }

  @Patch("categories/:id")
  @Permissions(P.SERVICES_SUPPORT_CATALOG)
  updateCategory(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.admin.saveCategory(actorOf(req)!, id, b);
  }
}

/** Request details needed for privileged actions (reauthentication, audit). */
function reqInfo(req: Request, desk: SsDeskService): ReqInfo {
  const fwd = req.headers?.["x-forwarded-for"];
  return {
    reauthenticated: desk.reauthenticated(req, actorId(actorOf(req))),
    ip: (typeof fwd === "string" && fwd.split(",")[0]?.trim()) || req.ip || null,
    userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : null,
  };
}

/**
 * New Service Request / New Support Ticket (drafts, submission, searches),
 * team collaboration, the live queue and specialist access. Each method also
 * checks its own permission in the service (some accept one of several).
 */
@Controller("admin/services-support")
@UseGuards(RbacGuard)
export class SsDeskController {
  constructor(private readonly desk: SsDeskService) {}

  @Get("desk/options")
  options(@Req() req: Request) {
    return this.desk.options(actorOf(req)!);
  }

  @Get("desk/customers")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  customers(@Req() req: Request, @Query("q") q: string) {
    return this.desk.searchCustomers(actorOf(req)!, q);
  }

  @Get("desk/accounts")
  @Permissions(P.SERVICES_SUPPORT_ACCOUNTS_SEARCH)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  accounts(@Req() req: Request, @Query("q") q: string, @Query("type") type: string) {
    return this.desk.searchAccounts(actorOf(req)!, q, type);
  }

  @Get("desk/drafts")
  drafts(@Req() req: Request, @Query() q: Body_) {
    return this.desk.drafts(actorOf(req)!, q);
  }

  @Get("desk/drafts/:id")
  draft(@Req() req: Request, @Param("id") id: string) {
    return this.desk.getDraft(actorOf(req)!, id);
  }

  @Post("desk/drafts/:kind")
  @UseInterceptors(files())
  createDraft(@Req() req: Request, @Param("kind") kind: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.desk.saveDraft(actorOf(req)!, kind, null, bodyOf(b), fileList(f));
  }

  @Post("desk/drafts/:kind/:id")
  @UseInterceptors(files())
  updateDraft(@Req() req: Request, @Param("kind") kind: string, @Param("id") id: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.desk.saveDraft(actorOf(req)!, kind, id, bodyOf(b), fileList(f));
  }

  @Delete("desk/drafts/:id")
  deleteDraft(@Req() req: Request, @Param("id") id: string) {
    return this.desk.deleteDraft(actorOf(req)!, id);
  }

  @Post("desk/submit/:kind")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(files())
  submit(@Req() req: Request, @Param("kind") kind: string, @Body() b: Body_, @UploadedFiles() f: unknown) {
    return this.desk.submit(actorOf(req)!, kind, bodyOf(b), fileList(f));
  }

  @Get("desk/confirmation/:id")
  confirmation(@Req() req: Request, @Param("id") id: string) {
    return this.desk.confirmation(actorOf(req)!, id);
  }

  @Get("live")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  live(@Req() req: Request, @Query() q: Body_) {
    return this.desk.live(actorOf(req)!, q);
  }

  @Post("cases/:id/ack")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  ack(@Req() req: Request, @Param("id") id: string) {
    return this.desk.acknowledge(actorOf(req)!, id);
  }

  @Post("cases/:id/claim")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  claim(@Req() req: Request, @Param("id") id: string) {
    return this.desk.claim(actorOf(req)!, id);
  }

  @Get("cases/:id/team")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  team(@Param("id") id: string) {
    return this.desk.team(id);
  }

  @Post("cases/:id/collaborators")
  collaborators(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.desk.collaborators(actorOf(req)!, id, b);
  }

  @Post("cases/:id/notify-team")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  notifyTeam(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.desk.notifyTeam(actorOf(req)!, id, b);
  }

  @Post("cases/:id/escalate")
  @Permissions(P.SERVICES_SUPPORT_ESCALATE)
  escalate(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.desk.escalate(actorOf(req)!, id, b);
  }

  @Get("cases/:id/account")
  account(@Req() req: Request, @Param("id") id: string) {
    return this.desk.accountSummary(actorOf(req)!, id, reqInfo(req, this.desk));
  }

  @Get("cases/:id/access")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  grants(@Req() req: Request, @Param("id") id: string) {
    return this.desk.grants(actorOf(req)!, id);
  }

  @Post("cases/:id/access")
  @Permissions(P.SERVICES_SUPPORT_ACCESS_GRANT)
  grant(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.desk.grantAccess(actorOf(req)!, id, b, reqInfo(req, this.desk));
  }

  @Post("access/:grantId/decide")
  @Permissions(P.SERVICES_SUPPORT_ACCESS_GRANT)
  decide(@Req() req: Request, @Param("grantId") grantId: string, @Body() b: Body_) {
    return this.desk.decideAccess(actorOf(req)!, grantId, b, reqInfo(req, this.desk));
  }

  @Post("access/:grantId/revoke")
  revoke(@Req() req: Request, @Param("grantId") grantId: string, @Body() b: Body_) {
    return this.desk.revokeAccess(actorOf(req)!, grantId, b, reqInfo(req, this.desk));
  }

  @Get("access/mine")
  @Permissions(P.SERVICES_SUPPORT_VIEW)
  mine(@Req() req: Request) {
    return this.desk.myAccess(actorOf(req)!);
  }
}

/**
 * Appointments — public availability, calendar, slots and short holds.
 * Customers only ever see free / not free, never other people's bookings.
 */
@Controller("services-support/availability")
export class SsBookingPublicController {
  constructor(private readonly booking: SsBookingService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get()
  status() {
    return this.booking.publicStatus();
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("calendar")
  calendar(@Query("month") month: string) {
    return this.booking.calendar(month);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("slots")
  slots(@Query("date") date: string) {
    return this.booking.slots(date);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @Post("hold")
  hold(@Body() b: Body_, @Req() req: Request) {
    const a = actorOf(req);
    return this.booking.hold(b, req.ip ?? null, a ? actorId(a) : null);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 10 * 60_000 } })
  @Post("release")
  release(@Body() b: Body_) {
    return this.booking.releaseHold(b?.holdToken);
  }
}

/** Availability & Schedule and Appointments in the Admin Center (permissions checked in the service). */
@Controller("admin/services-support")
@UseGuards(RbacGuard)
export class SsBookingAdminController {
  constructor(private readonly booking: SsBookingService) {}

  @Get("availability")
  settings(@Req() req: Request) {
    return this.booking.adminSettings(actorOf(req));
  }

  @Patch("availability")
  save(@Req() req: Request, @Body() b: Body_) {
    return this.booking.saveSettings(actorOf(req), b);
  }

  @Post("availability/closure")
  closure(@Req() req: Request, @Body() b: Body_) {
    return this.booking.setClosure(actorOf(req), b);
  }

  @Get("availability/month")
  month(@Req() req: Request, @Query("month") month: string) {
    return this.booking.adminMonth(actorOf(req), month);
  }

  @Get("availability/day")
  day(@Req() req: Request, @Query("date") date: string) {
    return this.booking.adminDay(actorOf(req), date);
  }

  @Post("availability/days")
  days(@Req() req: Request, @Body() b: Body_) {
    return this.booking.changeDays(actorOf(req), b);
  }

  @Post("availability/copy-week")
  copyWeek(@Req() req: Request, @Body() b: Body_) {
    return this.booking.copyWeek(actorOf(req), b);
  }

  @Get("appointments")
  list(@Req() req: Request, @Query() q: Body_) {
    return this.booking.list(actorOf(req), q);
  }

  @Post("appointments/:id/:action")
  act(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: Body_) {
    return this.booking.action(actorOf(req), id, action, b);
  }

  @Post("cases/:id/appointment")
  book(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.booking.bookForCase(actorOf(req), id, b);
  }
}

/**
 * Fockis Remote Assist — customer side (Help & Support). Own records only:
 * the user ID always comes from the sign-in token.
 */
@Controller("services-support/remote")
export class SsRemoteController {
  constructor(private readonly remote: SsRemoteService) {}

  /** Card data: eligibility, counts, platforms and released downloads (none yet). */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("info")
  info(@Req() req: Request) {
    const a = actorOf(req);
    return this.remote.info(a ? actorId(a) : null);
  }

  @Get("devices")
  devices(@Req() req: Request) {
    return this.remote.devices(actorId(actorOf(req)));
  }

  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @Post("devices")
  register(@Req() req: Request, @Body() b: Body_) {
    return this.remote.registerDevice(actorId(actorOf(req)), b);
  }

  @Patch("devices/:id")
  rename(@Req() req: Request, @Param("id") id: string, @Body() b: Body_) {
    return this.remote.renameDevice(actorId(actorOf(req)), id, b);
  }

  @Delete("devices/:id")
  remove(@Req() req: Request, @Param("id") id: string) {
    return this.remote.removeDevice(actorId(actorOf(req)), id);
  }

  @Get("access-requests")
  access(@Req() req: Request) {
    return this.remote.accessRequests(actorId(actorOf(req)));
  }

  /** action: approve | decline | request_info | report | revoke */
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  @Post("access-requests/:id/:action")
  decide(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: Body_) {
    return this.remote.decide(actorId(actorOf(req)), id, action, b);
  }
}
