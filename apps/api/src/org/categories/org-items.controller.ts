/**
 * org-items.controller.ts — category records of an organization.
 *   GET    /church/organizations/:organizationId/category-items?kind=   (public; drafts for administrators)
 *   GET    /church/organizations/:organizationId/category-items/config
 *   GET    /church/organizations/:organizationId/category-items/counts   (administrators)
 *   POST   /church/organizations/:organizationId/category-items           (administrators)
 *   PATCH  /church/organizations/:organizationId/category-items/:itemId   (administrators)
 *   DELETE /church/organizations/:organizationId/category-items/:itemId   (administrators)
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { getRequestUser } from '../../website-studio/common/request-user';
import { OrgItemsService, type OrgItemInput } from './org-items.service';

const maybeUid = (req: Request) => getRequestUser(req, false)?.id ?? null;
const uid = (req: Request) => {
  const id = maybeUid(req);
  if (!id) throw new UnauthorizedException('Sign in to continue.');
  return id;
};

@Controller('organizations/:organizationId/category-items')
export class OrgItemsController {
  constructor(private readonly items: OrgItemsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  list(@Param('organizationId') organizationId: string, @Query('kind') kind: string | undefined, @Req() req: Request) {
    return this.items.list(organizationId, { kind: kind || undefined }, maybeUid(req));
  }

  @Public()
  @Get('config')
  config(@Param('organizationId') organizationId: string) {
    return this.items.config(organizationId);
  }

  @Get('counts')
  counts(@Param('organizationId') organizationId: string, @Req() req: Request) {
    return this.items.counts(organizationId, uid(req));
  }

  @Post()
  create(@Param('organizationId') organizationId: string, @Body() body: OrgItemInput, @Req() req: Request) {
    return this.items.create(organizationId, body ?? {}, uid(req));
  }

  @Patch(':itemId')
  update(@Param('organizationId') organizationId: string, @Param('itemId') itemId: string, @Body() body: OrgItemInput, @Req() req: Request) {
    return this.items.update(organizationId, itemId, body ?? {}, uid(req));
  }

  @Delete(':itemId')
  remove(@Param('organizationId') organizationId: string, @Param('itemId') itemId: string, @Req() req: Request) {
    return this.items.remove(organizationId, itemId, uid(req));
  }
}
