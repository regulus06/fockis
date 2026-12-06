/**
 * Personal Workspace API.
 *
 *   /workspace/...                              the signed-in user's own workspace (JWT)
 *   /workspace/public/r/:token                  recipient links (opt-out, reschedule request, decline)
 *   /admin/personal-workspace/...               App Admin Center (RbacGuard + personal_workspace.* permissions)
 *
 * The owner is always the authenticated user from the JWT; ids in the body
 * are never trusted as owners. Admin endpoints return operational metadata only.
 */

import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, Res, UseInterceptors } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { Permissions } from "../admin/rbac/permissions.decorator";
import { Permission as P } from "../admin/rbac/permissions.enum";
import { Public } from "../auth/public.decorator";
import { actorId, hasPermission, type Actor } from "../reports/utils/actor";
import { WsAccessService } from "./ws.access.service";
import { WsDbLimitInterceptor } from "./ws.errors";
import { WsAdminService } from "./ws.admin.service";
import { WsJobsService } from "./ws.jobs.service";
import { WsMailService } from "./ws.mail.service";
import { WsMeetingsService } from "./ws.meetings.service";
import { contactOut, WsRecordsService } from "./ws.records.service";

type B = Record<string, any>;

function who(req: Request): { actor: Actor; id: string } {
  const actor = ((req as any).user ?? null) as Actor | null;
  const id = actorId(actor);
  if (!actor || !id) throw new BadRequestException("Sign in to use your Personal Workspace.");
  return { actor, id };
}

@UseInterceptors(WsDbLimitInterceptor)
@Controller("workspace")
export class WsController {
  constructor(
    private readonly access: WsAccessService,
    private readonly records: WsRecordsService,
    private readonly meetings: WsMeetingsService,
    private readonly mail: WsMailService,
    private readonly jobs: WsJobsService,
  ) {}

  /* --------------------------------------------------------- access, home */

  @Get("access")
  async accessSummary(@Req() req: Request) {
    const u = who(req);
    return { ...(await this.access.summary(u.actor, u.id)), me: await this.records.me(u.id) };
  }

  /** Eligible existing Fockis plans for the features a form needs (prices from the plan configuration). */
  @Get("plans")
  async plans(@Req() req: Request, @Query("features") features = "") {
    const u = who(req);
    const list = String(features).split(",").filter(Boolean) as never[];
    return { plans: await this.access.eligiblePlans(list.length ? list : (["meetings"] as never[])), subscription: await this.access.subscription(u.id) };
  }

  @Get("dashboard")
  async dashboard(@Req() req: Request) {
    const u = who(req);
    await this.access.require(u.actor, u.id, [], "view");
    return this.records.dashboard(u.actor, u.id);
  }

  @Get("lists")
  lists(@Req() req: Request, @Query("all") all?: string) {
    return this.records.lists(who(req).id, { includeInactive: all === "1" });
  }

  @Put("lists/:list")
  saveListItem(@Req() req: Request, @Param("list") list: string, @Body() b: B) {
    return this.records.saveListItem(who(req).id, list, b);
  }

  @Post("lists/:list/reorder")
  reorderList(@Req() req: Request, @Param("list") list: string, @Body() b: B) {
    return this.records.reorderList(who(req).id, list as never, Array.isArray(b.keys) ? b.keys : []);
  }

  @Get("calendar")
  async calendar(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["calendar"], "view");
    return this.records.calendar(u.id, q.from, q.to, String(q.types ?? "").split(",").filter(Boolean));
  }

  /* -------------------------------------------------------------- contacts */

  @Get("contacts")
  async contacts(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["contacts"], "view");
    return this.records.listContacts(u.id, q);
  }

  @Get("contacts/export")
  async exportContacts(@Req() req: Request, @Res() res: Response) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["contacts"], "view");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="fockis-contacts.csv"');
    res.send("﻿" + (await this.records.exportContacts(u.id)));
  }

  /** Duplicate detection while typing (owner's own contacts only). */
  @Get("contacts/lookup")
  async lookup(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    const m = await this.records.findMatches(u.id, String(q.email ?? ""), String(q.phone ?? ""));
    return { byEmail: m.byEmail.map(contactOut), byPhone: m.byPhone.map(contactOut) };
  }

  @Post("contacts")
  createContact(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.records.createContact(u.actor, u.id, b);
  }

  @Get("contacts/:id")
  async contact(@Req() req: Request, @Param("id") id: string) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["contacts"], "view");
    return this.records.contactDetail(u.id, id);
  }

  @Patch("contacts/:id")
  updateContact(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    if ("archived" in b && Object.keys(b).length === 1) return this.records.archiveContact(u.actor, u.id, id, Boolean(b.archived));
    return this.records.updateContact(u.actor, u.id, id, b);
  }

  @Delete("contacts/:id")
  deleteContact(@Req() req: Request, @Param("id") id: string, @Query("mode") mode?: string) {
    const u = who(req);
    return this.records.deleteContact(u.actor, u.id, id, mode === "erase" ? "erase" : "keep_history");
  }

  @Get("consents")
  consents(@Req() req: Request, @Query("email") email: string) {
    return this.records.consentsFor(who(req).id, email);
  }

  @Put("consents")
  setConsent(@Req() req: Request, @Body() b: B) {
    return this.records.setConsent(who(req).id, { contactId: b.contactId, email: b.email, purpose: b.purpose, granted: b.granted === true, method: b.method, notes: b.notes });
  }

  /* -------------------------------------------------------------- meetings */

  @Get("meetings")
  async meetingList(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["meetings"], "view");
    return this.meetings.list(u.id, q);
  }

  /** Save Meeting Record — the complete authorized workflow. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("meetings")
  saveMeeting(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.meetings.save(u.actor, u.id, b);
  }

  @Get("meetings/export")
  async exportMeetings(@Req() req: Request) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["meetings"], "view");
    return this.meetings.exportMeetings(u.id);
  }

  @Get("meetings/:id")
  async meeting(@Req() req: Request, @Param("id") id: string) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["meetings"], "view");
    return this.meetings.detail(u.id, id);
  }

  @Patch("meetings/:id")
  updateMeeting(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.meetings.update(u.actor, u.id, id, b);
  }

  @Post("meetings/:id/retry/:op")
  retry(@Req() req: Request, @Param("id") id: string, @Param("op") op: string) {
    const u = who(req);
    return this.meetings.retry(u.actor, u.id, id, op);
  }

  @Post("meetings/:id/reschedule")
  reschedule(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.meetings.reschedule(u.actor, u.id, id, b);
  }

  @Post("meetings/:id/cancel")
  cancelMeeting(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.meetings.cancel(u.actor, u.id, id, b);
  }

  @Post("meetings/:id/follow-up")
  followUp(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.meetings.scheduleFollowUp(u.actor, u.id, id, b);
  }

  /* ----------------------------------------------------------- notes, tasks */

  @Get("notes")
  async notes(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["notes"], "view");
    return this.records.listNotes(u.id, q);
  }

  @Post("notes")
  createNote(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.records.createNote(u.actor, u.id, b);
  }

  @Patch("notes/:id")
  updateNote(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.records.updateNote(u.actor, u.id, id, b);
  }

  @Post("notes/:id/duplicate")
  duplicateNote(@Req() req: Request, @Param("id") id: string) {
    const u = who(req);
    return this.records.duplicateNote(u.actor, u.id, id);
  }

  @Post("notes/:id/to-task")
  noteToTask(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.records.noteToTask(u.actor, u.id, id, b);
  }

  @Delete("notes/:id")
  deleteNote(@Req() req: Request, @Param("id") id: string) {
    const u = who(req);
    return this.records.deleteNote(u.actor, u.id, id);
  }

  @Get("tasks")
  async tasks(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["tasks"], "view");
    return this.records.listTasks(u.id, q);
  }

  @Post("tasks")
  createTask(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.records.createTask(u.actor, u.id, b);
  }

  @Patch("tasks/:id")
  updateTask(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    const u = who(req);
    return this.records.updateTask(u.actor, u.id, id, b);
  }

  @Delete("tasks/:id")
  deleteTask(@Req() req: Request, @Param("id") id: string) {
    const u = who(req);
    return this.records.deleteTask(u.actor, u.id, id);
  }

  /* -------------------------------------------------------------- reminders */

  @Get("reminders")
  async reminders(@Req() req: Request, @Query() q: B) {
    const u = who(req);
    await this.access.require(u.actor, u.id, ["reminders"], "view");
    return this.jobs.listReminders(u.id, q);
  }

  @Post("reminders")
  createReminder(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.jobs.createReminder(u.actor, u.id, b);
  }

  @Post("reminders/:id/:action")
  reminderAction(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: B) {
    const u = who(req);
    return this.jobs.actOnReminder(u.actor, u.id, id, action, b);
  }

  /* --------------------------------------------------------------- templates */

  @Get("templates")
  templates(@Req() req: Request, @Query("category") category?: string) {
    return this.mail.listTemplates(who(req).id, category);
  }

  /** Live preview: renders only, never sends. */
  @Post("templates/preview")
  preview(@Req() req: Request, @Body() b: B) {
    return this.mail.preview(who(req).id, b);
  }

  @Get("templates/:id")
  template(@Req() req: Request, @Param("id") id: string) {
    return this.mail.getTemplate(who(req).id, id);
  }

  @Post("templates")
  saveTemplate(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.mail.saveTemplate(u.actor, u.id, b);
  }

  @Post("templates/:id/restore")
  restoreTemplate(@Req() req: Request, @Param("id") id: string) {
    return this.mail.restoreTemplate(who(req).id, id);
  }

  @Delete("templates/:id")
  deleteTemplate(@Req() req: Request, @Param("id") id: string) {
    return this.mail.deleteTemplate(who(req).id, id);
  }

  /* ------------------------------------------------------------------ emails */

  @Get("emails")
  emails(@Req() req: Request, @Query() q: B) {
    return this.mail.listEmails(who(req).id, q);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("emails")
  createEmail(@Req() req: Request, @Body() b: B) {
    const u = who(req);
    return this.mail.createScheduled(u.actor, u.id, b);
  }

  @Get("emails/:id")
  email(@Req() req: Request, @Param("id") id: string) {
    return this.mail.getEmail(who(req).id, id);
  }

  @Post("emails/:id/:action")
  emailAction(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: B) {
    const u = who(req);
    return this.mail.actOnEmail(u.actor, u.id, id, action, b);
  }

  /* ---------------------------------------------- signatures, prefs, drafts */

  @Get("signatures")
  signatures(@Req() req: Request) {
    return this.records.listSignatures(who(req).id);
  }

  @Post("signatures")
  createSignature(@Req() req: Request, @Body() b: B) {
    return this.records.saveSignature(who(req).id, null, b);
  }

  @Put("signatures/:id")
  updateSignature(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    return this.records.saveSignature(who(req).id, id, b);
  }

  @Delete("signatures/:id")
  deleteSignature(@Req() req: Request, @Param("id") id: string) {
    return this.records.deleteSignature(who(req).id, id);
  }

  @Get("preferences")
  prefs(@Req() req: Request) {
    return this.records.getPrefs(who(req).id);
  }

  @Put("preferences")
  savePrefs(@Req() req: Request, @Body() b: B) {
    return this.records.savePrefs(who(req).id, b);
  }

  @Get("drafts")
  drafts(@Req() req: Request) {
    return this.records.listDrafts(who(req).id);
  }

  @Get("drafts/:id")
  draft(@Req() req: Request, @Param("id") id: string) {
    return this.records.getDraft(who(req).id, id);
  }

  @Put("drafts")
  saveDraft(@Req() req: Request, @Body() b: B) {
    return this.records.saveDraft(who(req).id, b.id ? String(b.id) : null, String(b.kind ?? "meeting"), b.data);
  }

  @Delete("drafts/:id")
  deleteDraft(@Req() req: Request, @Param("id") id: string) {
    return this.records.deleteDraft(who(req).id, id);
  }

  /** Everything the user owns, as JSON (notes, contacts, meetings, tasks). */
  @Get("export")
  async exportAll(@Req() req: Request) {
    const u = who(req);
    const [all, contactsCsv, meetings] = await Promise.all([this.records.exportAll(u.id), this.records.exportContacts(u.id), this.meetings.exportMeetings(u.id)]);
    return { exportedAt: new Date().toISOString(), ...all, contactsCsv, meetings };
  }

  /* ----------------------------------------------------------- public links */

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get("public/r/:token")
  recipientInfo(@Param("token") token: string) {
    return this.mail.recipientAction(token, false);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("public/r/:token")
  recipientConfirm(@Param("token") token: string) {
    return this.mail.recipientAction(token, true);
  }
}

/* =========================================================== App Admin Center */

@UseInterceptors(WsDbLimitInterceptor)
@Controller("admin/personal-workspace")
export class WsAdminController {
  constructor(private readonly admin: WsAdminService) {}

  private adminId(req: Request) {
    return who(req).id;
  }

  @Permissions(P.WORKSPACE_VIEW)
  @Get("overview")
  overview() {
    return this.admin.overview();
  }

  @Permissions(P.WORKSPACE_VIEW)
  @Get("config")
  config() {
    return this.admin.getConfig();
  }

  @Permissions(P.WORKSPACE_VIEW)
  @Post("config/impact")
  impact(@Body() b: B) {
    return this.admin.impact(b);
  }

  /** Availability, access policy, features, limits, pauses. Each area checks its own permission. */
  @Permissions(P.WORKSPACE_VIEW)
  @Put("config")
  updateConfig(@Req() req: Request, @Body() b: B) {
    const actor = (req as any).user as Actor;
    const need: [string[], P][] = [
      [["availability", "activateAt", "restrictFrom", "restrictUntil", "maintenanceMessage"], P.WORKSPACE_AVAILABILITY],
      [["mode", "trialDays", "freeActivities", "expiredPolicy"], P.WORKSPACE_POLICIES],
      [["features"], P.WORKSPACE_FEATURES],
      [["defaultLimits", "trialLimits", "dailyEmailLimitPerUser"], P.WORKSPACE_LIMITS],
      [["emailPaused", "emailPausedCategories"], P.WORKSPACE_EMAIL_OPS],
      [["remindersPaused"], P.WORKSPACE_REMINDERS],
    ];
    for (const [keys, perm] of need) if (keys.some((k) => k in b) && !hasPermission(actor, perm)) throw new BadRequestException(`You do not have the "${perm}" permission.`);
    return this.admin.updateConfig(this.adminId(req), b);
  }

  @Permissions(P.WORKSPACE_VIEW)
  @Get("plans")
  plans() {
    return this.admin.plans();
  }

  @Permissions(P.WORKSPACE_ENTITLEMENTS)
  @Put("plans/:plan")
  updatePlan(@Req() req: Request, @Param("plan") plan: string, @Body() b: B) {
    return this.admin.updatePlan(this.adminId(req), plan, b);
  }

  @Permissions(P.WORKSPACE_USERS)
  @Get("users")
  users(@Query() q: B) {
    return this.admin.searchUsers(q);
  }

  @Permissions(P.WORKSPACE_USERS)
  @Get("users/:id")
  user(@Param("id") id: string) {
    return this.admin.userAccess(id);
  }

  @Permissions(P.WORKSPACE_USERS)
  @Put("users/:id")
  setUser(@Req() req: Request, @Param("id") id: string, @Body() b: B) {
    return this.admin.setUserAccess(this.adminId(req), id, b);
  }

  @Permissions(P.WORKSPACE_EMAIL_OPS)
  @Get("emails")
  emails(@Query() q: B) {
    return this.admin.emailOps(q);
  }

  @Permissions(P.WORKSPACE_RETRY_JOBS)
  @Post("emails/:id/:action")
  emailJob(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: B) {
    return this.admin.emailJobAction(this.adminId(req), id, action, String(b.reason ?? ""));
  }

  @Permissions(P.WORKSPACE_REMINDERS)
  @Get("reminders")
  reminders() {
    return this.admin.reminderOps();
  }

  @Permissions(P.WORKSPACE_RETRY_JOBS)
  @Post("reminders/:id/:action")
  reminderJob(@Req() req: Request, @Param("id") id: string, @Param("action") action: string, @Body() b: B) {
    return this.admin.reminderJobAction(this.adminId(req), id, action, String(b.reason ?? ""));
  }

  @Permissions(P.WORKSPACE_TEMPLATES)
  @Get("templates")
  templates() {
    return this.admin.systemTemplates();
  }

  @Permissions(P.WORKSPACE_TEMPLATES)
  @Post("templates/preview")
  previewTemplate(@Body() b: B) {
    return this.admin.previewSystemTemplate(b);
  }

  @Permissions(P.WORKSPACE_TEMPLATES)
  @Put("templates/:key")
  saveTemplate(@Req() req: Request, @Param("key") key: string, @Body() b: B) {
    return this.admin.saveSystemTemplate(this.adminId(req), key === "new" ? "" : key, b);
  }

  @Permissions(P.WORKSPACE_SELECTIONS)
  @Get("lists")
  lists() {
    return this.admin.defaultLists();
  }

  @Permissions(P.WORKSPACE_SELECTIONS)
  @Put("lists/:list")
  saveListItem(@Req() req: Request, @Param("list") list: string, @Body() b: B) {
    return this.admin.saveDefaultListItem(this.adminId(req), list, b);
  }

  @Permissions(P.WORKSPACE_SELECTIONS)
  @Post("lists/:list/reorder")
  reorder(@Req() req: Request, @Param("list") list: string, @Body() b: B) {
    return this.admin.reorderDefaultList(this.adminId(req), list, Array.isArray(b.keys) ? b.keys : []);
  }

  @Permissions(P.WORKSPACE_AUDIT)
  @Get("audit")
  audit(@Query() q: B) {
    return this.admin.auditLog(q);
  }
}
