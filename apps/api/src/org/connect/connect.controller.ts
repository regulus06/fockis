/**
 * connect.controller.ts — Fockis Connect endpoints.
 *
 * Public (no sign-in):
 *   GET  /organizations/:organizationId/connect/button   label / color for the public page
 *   GET  /organizations/:organizationId/connect/form     the published visitor form (?branch=&service=&source=)
 *   POST /organizations/:organizationId/connect/visits   send a registration (rate limited)
 *
 * Staff:
 *   GET   /organizations/:organizationId/connect/visits              view_members
 *   GET   /organizations/:organizationId/connect/visitors/:visitorId view_members
 *   GET   /organizations/:organizationId/connect/summary?year=       view_members
 *   GET   /organizations/:organizationId/connect/settings            view_members
 *   PATCH /organizations/:organizationId/connect/settings            manage_settings
 *
 * Contact details and sensitive answers are returned only to staff with
 * view_private_member_info.
 */

import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { userIdOf } from '../communities/communities.controller';
import { ConnectService } from './connect.service';

function optionalUserId(req: Request): string | undefined {
  const u = req.user as { id?: string; _id?: string; userId?: string } | undefined;
  const id = u?.id ?? u?.userId ?? u?._id;
  return id ? String(id) : undefined;
}

@Controller('organizations/:organizationId/connect')
export class ConnectController {
  constructor(private readonly connect: ConnectService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('button')
  button(@Param('organizationId') organizationId: string) {
    return this.connect.publicButton(organizationId);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('form')
  @Header('Cache-Control', 'no-store')
  form(
    @Param('organizationId') organizationId: string,
    @Query('branch') branch?: string,
    @Query('service') service?: string,
    @Query('source') source?: string,
    @Query('occurrence') occurrence?: string,
  ) {
    return this.connect.publicForm(organizationId, { branch, service, source, occurrence });
  }

  /** 20 registrations per hour per network (a kiosk shares one network: still plenty for a door). */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60 * 60 * 1000 } })
  @Post('visits')
  submit(@Param('organizationId') organizationId: string, @Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.connect.submit(organizationId, body ?? {}, { userId: optionalUserId(req), ip: req.ip });
  }

  @Get('visits')
  visits(@Param('organizationId') organizationId: string, @Query() query: Record<string, unknown>, @Req() req: Request) {
    return this.connect.listVisits(organizationId, userIdOf(req), query);
  }

  @Get('visitors/:visitorId')
  visitor(@Param('organizationId') organizationId: string, @Param('visitorId') visitorId: string, @Req() req: Request) {
    return this.connect.visitor(organizationId, userIdOf(req), visitorId);
  }

  @Get('summary')
  summary(@Param('organizationId') organizationId: string, @Query('year') year: string | undefined, @Req() req: Request) {
    return this.connect.summary(organizationId, userIdOf(req), year);
  }

  @Get('settings')
  settings(@Param('organizationId') organizationId: string, @Req() req: Request) {
    return this.connect.getSettings(organizationId, userIdOf(req));
  }

  @Patch('settings')
  updateSettings(@Param('organizationId') organizationId: string, @Body() body: Record<string, unknown>, @Req() req: Request) {
    return this.connect.updateSettings(organizationId, userIdOf(req), body ?? {});
  }
}
