import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { memoryStorage } from "multer";

import { Permission } from "../admin/rbac/permissions.enum";
import { Permissions } from "../admin/rbac/permissions.decorator";
import { RbacGuard } from "../admin/rbac/rbac.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt-auth.guard";
import { Public } from "../auth/public.decorator";
import { actorId, hasPermission, type Actor } from "../reports/utils/actor";
import { PortfolioAdminService } from "./portfolio-admin.service";
import { PortfolioFilesService } from "./portfolio-files.service";
import { PortfolioService } from "./portfolio.service";

const me = (req: any) => {
  const id = actorId(req?.user);
  if (!id) throw new BadRequestException("Sign in again to continue.");
  return id;
};

/** Owner API: everything is scoped to the signed-in account. */
@Controller("portfolio/me")
export class PortfolioOwnerController {
  constructor(
    private readonly portfolio: PortfolioService,
    private readonly files: PortfolioFilesService,
  ) {}

  @Get()
  status(@Req() req: any) {
    return this.portfolio.me(me(req));
  }

  @Get("username-available")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  available(@Req() req: any, @Query("u") u: string) {
    return this.portfolio.usernameAvailable(me(req), String(u ?? ""));
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  create(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.portfolio.create(me(req), body ?? {});
  }

  @Patch()
  update(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.portfolio.updateProfile(me(req), body ?? {});
  }

  @Post("publish")
  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  publish(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.portfolio.publish(me(req), body ?? {});
  }

  @Post("unpublish")
  unpublish(@Req() req: any) {
    return this.portfolio.unpublish(me(req));
  }

  @Post("visibility")
  visibility(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.portfolio.setVisibility(me(req), body ?? {});
  }

  @Get("preview")
  preview(@Req() req: any) {
    return this.portfolio.preview(me(req));
  }

  @Get("analytics")
  analytics(@Req() req: any, @Query("days") days: string) {
    return this.portfolio.analytics(me(req), Number(days) || 30);
  }

  @Get("export")
  exportData(@Req() req: any) {
    return this.portfolio.exportData(me(req));
  }

  @Post("delete")
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  remove(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.files.deleteAll(me(req), body ?? {});
  }

  /* ---------- items (projects, labs, certificates, education, experience, research, skills) */

  @Get("items/:kind")
  list(@Req() req: any, @Param("kind") kind: string, @Query() q: Record<string, string>) {
    return this.portfolio.listItems(me(req), kind, q ?? {});
  }

  @Post("items/:kind")
  @Throttle({ default: { limit: 120, ttl: 3_600_000 } })
  createItem(@Req() req: any, @Param("kind") kind: string, @Body() body: Record<string, unknown>) {
    return this.portfolio.createItem(me(req), kind, body ?? {});
  }

  @Post("items/:kind/reorder")
  reorder(@Req() req: any, @Param("kind") kind: string, @Body() body: { ids?: string[] }) {
    return this.portfolio.reorder(me(req), kind, body?.ids);
  }

  @Get("item/:id")
  getItem(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.getItem(me(req), id);
  }

  @Patch("item/:id")
  @Throttle({ default: { limit: 600, ttl: 3_600_000 } })
  updateItem(@Req() req: any, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.portfolio.updateItem(me(req), id, body ?? {});
  }

  @Delete("item/:id")
  deleteItem(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.deleteItem(me(req), id);
  }

  @Post("item/:id/duplicate")
  duplicate(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.duplicateItem(me(req), id);
  }

  @Post("item/:id/publish")
  publishItem(@Req() req: any, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.portfolio.publishItem(me(req), id, body ?? {});
  }

  @Get("item/:id/exposure")
  exposure(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.itemExposure(me(req), id);
  }

  @Post("item/:id/unpublish")
  unpublishItem(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.unpublishItem(me(req), id);
  }

  /* ---------- files */

  @Get("files")
  listFiles(@Req() req: any, @Query() q: Record<string, string>) {
    return this.files.list(me(req), q ?? {});
  }

  @Post("files")
  @Throttle({ default: { limit: 120, ttl: 3_600_000 } })
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 200 * 1024 * 1024, files: 1 } }))
  upload(@Req() req: any, @UploadedFile() file: any, @Body() body: Record<string, unknown>) {
    return this.files.upload(me(req), file, body ?? {});
  }

  @Patch("files/:id")
  updateFile(@Req() req: any, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.files.update(me(req), id, body ?? {});
  }

  @Delete("files/:id")
  deleteFile(@Req() req: any, @Param("id") id: string) {
    return this.files.remove(me(req), id);
  }

  @Get("files/:id/url")
  fileUrl(@Req() req: any, @Param("id") id: string, @Query("download") download: string) {
    return this.files.ownerUrl(me(req), id, download === "1");
  }
}

/** Public API: published portfolios, Explore, fields/templates. Never returns drafts to visitors. */
@Controller("portfolio/public")
export class PortfolioPublicController {
  constructor(
    private readonly portfolio: PortfolioService,
    private readonly files: PortfolioFilesService,
  ) {}

  @Public()
  @Get("catalog")
  catalog() {
    return this.portfolio.catalog();
  }

  /** Public portfolios (Discover Public Portfolios / Explore → Portfolios). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("explore")
  explore(@Query() q: Record<string, string>) {
    return this.portfolio.explore(q ?? {});
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("portfolios")
  portfolios(@Query() q: Record<string, string>) {
    return this.portfolio.explore(q ?? {});
  }

  /** Published projects: homepage, Explore → Projects, field pages, search. */
  @Public()
  @Throttle({ default: { limit: 90, ttl: 60_000 } })
  @Get("projects")
  projects(@Query() q: Record<string, string>) {
    return this.portfolio.publicProjects(q ?? {});
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("facets")
  facets() {
    return this.portfolio.facets();
  }

  /** Tiny version stamp; open pages poll it and refetch only when public results changed. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("changes")
  changes() {
    return this.portfolio.changes();
  }

  /** Portfolio section of a Fockis profile (only when the owner shows it and it's public). */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("by-user/:userId")
  byUser(@Param("userId") userId: string) {
    return this.portfolio.byUser(userId);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("p/:username")
  view(@Req() req: any, @Param("username") username: string) {
    return this.portfolio.publicView(username, actorId(req?.user) || null);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get("p/:username/projects/:slug")
  project(@Req() req: any, @Param("username") username: string, @Param("slug") slug: string) {
    return this.portfolio.publicProject(username, slug, actorId(req?.user) || null);
  }

  /** Redirects to a 10-minute link. Signed-out visitors work too (the page sends no credentials). */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("p/:username/files/:id")
  async file(@Req() req: any, @Res() res: Response, @Param("username") username: string, @Param("id") id: string, @Query("download") download: string) {
    const url = await this.files.publicUrl(username, id, actorId(req?.user) || null, download === "1");
    res.setHeader("Cache-Control", "private, no-store");
    return res.redirect(302, url);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post("p/:username/view")
  recordView(@Req() req: any, @Param("username") username: string, @Body() body: Record<string, unknown>) {
    return this.portfolio.recordView(username, body ?? {}, actorId(req?.user) || null, String(req?.headers?.["user-agent"] ?? ""), String(req?.ip ?? ""));
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post("p/:username/report")
  report(@Req() req: any, @Param("username") username: string, @Body() body: Record<string, unknown>) {
    return this.portfolio.report(username, body ?? {}, actorId(req?.user) || null);
  }
}

/** Saved projects (signed-in visitors). */
@Controller("portfolio/saved")
export class PortfolioSavedController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Get()
  list(@Req() req: any) {
    return this.portfolio.savedProjects(me(req));
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(":id")
  save(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.toggleSave(me(req), id, true);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Delete(":id")
  unsave(@Req() req: any, @Param("id") id: string) {
    return this.portfolio.toggleSave(me(req), id, false);
  }
}

/** Admin Center → Portfolio Management. */
@Controller("admin/portfolio")
@UseGuards(JwtAuthGuard, RbacGuard)
export class PortfolioAdminController {
  constructor(private readonly admin: PortfolioAdminService) {}

  /** Which Portfolio Management permissions the signed-in staff member has. */
  @Get("me")
  perms(@Req() req: any) {
    const actor = (req?.user ?? {}) as Actor;
    return { view: hasPermission(actor, Permission.PORTFOLIO_VIEW), moderate: hasPermission(actor, Permission.PORTFOLIO_MODERATE), feature: hasPermission(actor, Permission.PORTFOLIO_FEATURE), settings: hasPermission(actor, Permission.PORTFOLIO_SETTINGS_MANAGE) };
  }

  @Get("overview")
  @Permissions(Permission.PORTFOLIO_VIEW)
  overview() {
    return this.admin.overview();
  }

  @Get("analytics")
  @Permissions(Permission.PORTFOLIO_VIEW)
  analytics(@Query("days") days: string) {
    return this.admin.analytics(Number(days) || 30);
  }

  @Get("portfolios")
  @Permissions(Permission.PORTFOLIO_VIEW)
  portfolios(@Query() q: Record<string, string>) {
    return this.admin.portfolios(q ?? {});
  }

  @Get("projects")
  @Permissions(Permission.PORTFOLIO_VIEW)
  projects(@Query() q: Record<string, string>) {
    return this.admin.projects(q ?? {});
  }

  @Post("portfolios/:id/feature")
  @Permissions(Permission.PORTFOLIO_FEATURE)
  featurePortfolio(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.featurePortfolio(me(req), id, b?.featured !== false);
  }

  @Post("projects/:id/feature")
  @Permissions(Permission.PORTFOLIO_FEATURE)
  featureProject(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.featureProject(me(req), id, b?.featured !== false);
  }

  @Post("portfolios/:id/suspend")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  suspendPortfolio(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.suspendPortfolio(me(req), id, b ?? {});
  }

  @Post("portfolios/:id/restore")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  restorePortfolio(@Req() req: any, @Param("id") id: string) {
    return this.admin.restorePortfolio(me(req), id);
  }

  @Post("projects/:id/suspend")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  suspendProject(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.suspendProject(me(req), id, b ?? {});
  }

  @Post("projects/:id/restore")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  restoreProject(@Req() req: any, @Param("id") id: string) {
    return this.admin.restoreProject(me(req), id);
  }

  @Post("projects/:id/approve")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  approveProject(@Req() req: any, @Param("id") id: string) {
    return this.admin.approveProject(me(req), id);
  }

  @Post("projects/:id/difficulty")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  difficulty(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.correctDifficulty(me(req), id, b ?? {});
  }

  @Get("reports")
  @Permissions(Permission.PORTFOLIO_VIEW)
  reports(@Query() q: Record<string, string>) {
    return this.admin.reports(q ?? {});
  }

  @Post("reports/:id/resolve")
  @Permissions(Permission.PORTFOLIO_MODERATE)
  resolve(@Req() req: any, @Param("id") id: string, @Body() b: Record<string, unknown>) {
    return this.admin.resolveReport(me(req), id, b ?? {});
  }

  @Get("settings")
  @Permissions(Permission.PORTFOLIO_VIEW)
  settings() {
    return this.admin.settings();
  }

  @Patch("settings")
  @Permissions(Permission.PORTFOLIO_SETTINGS_MANAGE)
  updateSettings(@Req() req: any, @Body() b: Record<string, unknown>) {
    return this.admin.updateSettings(me(req), b ?? {});
  }

  @Get("fields")
  @Permissions(Permission.PORTFOLIO_VIEW)
  fields() {
    return this.admin.fields();
  }

  @Post("fields")
  @Permissions(Permission.PORTFOLIO_SETTINGS_MANAGE)
  createField(@Req() req: any, @Body() b: Record<string, unknown>) {
    return this.admin.createField(me(req), b ?? {});
  }

  @Patch("fields/:key")
  @Permissions(Permission.PORTFOLIO_SETTINGS_MANAGE)
  updateField(@Req() req: any, @Param("key") key: string, @Body() b: Record<string, unknown>) {
    return this.admin.updateField(me(req), key, b ?? {});
  }

  @Get("audit")
  @Permissions(Permission.PORTFOLIO_VIEW)
  audit(@Query() q: Record<string, string>) {
    return this.admin.auditLog(q ?? {});
  }
}
