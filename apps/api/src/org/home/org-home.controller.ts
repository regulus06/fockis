/**
 * org-home.controller.ts — public endpoints of the Fockis Organizations homepage.
 * Mounted under /church (ChurchModule router prefix):
 *   GET /church/org-home?category=            all homepage sections in one request
 *   GET /church/org-home/media?filter&q&page   Community Media & Resources (paginated)
 *   GET /church/org-home/media/:id             one public media item + related
 *   GET /church/org-home/organizations?q&category&location&type&page
 * Anonymous visitors are welcome; a signed-in visitor also gets follow state.
 */

import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { getRequestUser } from '../../website-studio/common/request-user';
import { OrgHomeService } from './org-home.service';

const maybeUid = (req: Request) => getRequestUser(req, false)?.id ?? null;

@Public()
@UseGuards(OptionalJwtAuthGuard)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller('org-home')
export class OrgHomeController {
  constructor(private readonly home: OrgHomeService) {}

  @Get()
  get(@Query('category') category: string | undefined, @Req() req: Request) {
    return this.home.home(category, maybeUid(req));
  }

  @Get('media')
  media(@Query() query: Record<string, string>, @Req() req: Request) {
    return this.home.mediaList(query, maybeUid(req));
  }

  @Get('media/:id')
  mediaItem(@Param('id') id: string) {
    return this.home.mediaDetail(id);
  }

  @Get('organizations')
  organizations(@Query() query: Record<string, string>, @Req() req: Request) {
    return this.home.organizations(
      { q: query.q, category: query.category, location: query.location, type: query.type, page: Number(query.page) },
      maybeUid(req),
      12,
    );
  }
}
