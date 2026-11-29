/**
 * Invitations & Recognition routes (prefixed /church by the church module).
 *
 *   Staff   /organizations/:organizationId/invitations/...   (permission-checked in the services)
 *   Member  /organizations/:organizationId/my-invitations/...
 *   Public  /invite/:token, /invite-certificates/:token       (no sign-in; throttled)
 */

import { BadRequestException, Body, Controller, Get, Header, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { join } from 'path';
import type { Request, Response } from 'express';
import { promises as fs } from 'fs';

import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { userIdOf } from '../communities/communities.controller';
import { ChurchPermission } from '../enums/permission.enum';
import { ChurchMediaService, MEDIA_UPLOAD_ROOT } from '../media/services/church-media.service';
import { ChurchMediaType } from '../media/schemas/church-media.schema';
import { InvitationsService } from './invitations.service';
import { InviteCampaignsService } from './invite-campaigns.service';
import { InviteReportsService } from './invite-reports.service';
import { InviteRewardsService } from './invite-rewards.service';
import { InviteMemberService } from './invite-member.service';
import { PublicInvitationService } from './invite-public.service';
import { InviteStore } from './invitations.store';

type Body_ = Record<string, unknown>;
const INCOMING = join(MEDIA_UPLOAD_ROOT, '_incoming');
const IMAGE_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

function optionalUserId(req: Request): string | undefined {
  const u = req.user as { id?: string; _id?: string; userId?: string } | undefined;
  const id = u?.id ?? u?.userId ?? u?._id;
  return id ? String(id) : undefined;
}

@Controller('organizations/:organizationId/invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly campaigns: InviteCampaignsService,
    private readonly rewards: InviteRewardsService,
    private readonly reports: InviteReportsService,
    private readonly store: InviteStore,
    private readonly media: ChurchMediaService,
  ) {}

  /* ------------------------------------------------------------ overview */

  @Get('overview')
  overview(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.reports.overview(o, userIdOf(req), q);
  }

  @Get('chart')
  chart(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.reports.chart(o, userIdOf(req), q);
  }

  @Get('compare')
  compare(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.reports.compare(o, userIdOf(req), q);
  }

  @Get('leaderboard')
  leaderboard(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.reports.leaderboard(o, userIdOf(req), q);
  }

  @Get('annual')
  annual(@Param('organizationId') o: string, @Query('year') year: string | undefined, @Req() req: Request) {
    return this.reports.annual(o, userIdOf(req), year);
  }

  @Get('export')
  async export(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request, @Res() res: Response) {
    const file = await this.reports.export(o, userIdOf(req), q);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  @Get('options')
  options(@Param('organizationId') o: string, @Req() req: Request) {
    return this.campaigns.options(o, userIdOf(req));
  }

  @Get('members')
  members(@Param('organizationId') o: string, @Query('search') search: string | undefined, @Req() req: Request) {
    return this.campaigns.searchMembers(o, userIdOf(req), search ?? '');
  }

  /* ------------------------------------------------------------- settings */

  @Get('settings')
  settings(@Param('organizationId') o: string, @Req() req: Request) {
    return this.reports.getSettings(o, userIdOf(req));
  }

  @Patch('settings')
  saveSettings(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.reports.updateSettings(o, userIdOf(req), body ?? {});
  }

  /* ---------------------------------------------------------------- links */

  @Get('links')
  links(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.invitations.listLinks(o, userIdOf(req), q);
  }

  @Post('links')
  createLink(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.createLink(o, userIdOf(req), body ?? {});
  }

  @Post('links/:linkId/revoke')
  revokeLink(@Param('organizationId') o: string, @Param('linkId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.revokeLink(o, userIdOf(req), id, body ?? {});
  }

  @Post('links/:linkId/regenerate')
  regenerateLink(@Param('organizationId') o: string, @Param('linkId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.revokeLink(o, userIdOf(req), id, body ?? {}, true);
  }

  /* -------------------------------------------------------------- records */

  @Get('records')
  records(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.invitations.list(o, userIdOf(req), q);
  }

  @Get('records/:id')
  record(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.invitations.detail(o, userIdOf(req), id);
  }

  @Post('records/:id/attendance')
  verify(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.verifyAttendance(o, userIdOf(req), id, body ?? {});
  }

  @Post('records/:id/attendance/remove')
  unverify(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.removeAttendance(o, userIdOf(req), id, body ?? {});
  }

  @Post('records/:id/attribution')
  attribution(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.correctAttribution(o, userIdOf(req), id, body ?? {});
  }

  @Post('records/:id/review')
  review(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.reviewFlag(o, userIdOf(req), id, body ?? {});
  }

  @Post('records/:id/revoke')
  revoke(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.revoke(o, userIdOf(req), id, body ?? {});
  }

  @Post('records/:id/archive')
  archive(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.invitations.archive(o, userIdOf(req), id, true);
  }

  @Post('records/:id/restore')
  restore(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.invitations.archive(o, userIdOf(req), id, false);
  }

  /** Personal email invitation (staff, as themselves). */
  @Throttle({ default: { limit: 30, ttl: 60 * 60 * 1000 } })
  @Post('send')
  send(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.sendEmail(o, userIdOf(req), body ?? {});
  }

  /* ------------------------------------------------------------ campaigns */

  @Get('campaigns')
  campaignList(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.campaigns.list(o, userIdOf(req), q);
  }

  @Post('campaigns')
  createCampaign(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.create(o, userIdOf(req), body ?? {});
  }

  @Get('campaigns/:id')
  campaign(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.campaigns.get(o, userIdOf(req), id);
  }

  @Patch('campaigns/:id')
  updateCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.update(o, userIdOf(req), id, body ?? {});
  }

  @Post('campaigns/:id/duplicate')
  duplicate(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.campaigns.duplicate(o, userIdOf(req), id);
  }

  @Post('campaigns/:id/publish')
  publish(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.campaigns.publish(o, userIdOf(req), id);
  }

  @Post('campaigns/:id/pause')
  pauseCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.transition(o, userIdOf(req), id, 'pause', body ?? {});
  }

  @Post('campaigns/:id/resume')
  resumeCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.transition(o, userIdOf(req), id, 'resume', body ?? {});
  }

  @Post('campaigns/:id/end')
  endCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.transition(o, userIdOf(req), id, 'end', body ?? {});
  }

  @Post('campaigns/:id/cancel')
  cancelCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.transition(o, userIdOf(req), id, 'cancel', body ?? {});
  }

  @Post('campaigns/:id/archive')
  archiveCampaign(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.transition(o, userIdOf(req), id, 'archive', body ?? {});
  }

  @Get('campaigns/:id/results')
  results(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.campaigns.results(o, userIdOf(req), id);
  }

  @Post('campaigns/:id/finalize')
  finalize(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.finalize(o, userIdOf(req), id, body ?? {});
  }

  @Post('campaigns/:id/corrections')
  correction(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.campaigns.addCorrection(o, userIdOf(req), id, body ?? {});
  }

  /* -------------------------------------------------------------- rewards */

  @Get('rewards')
  rewardList(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.rewards.listRewards(o, userIdOf(req), q);
  }

  @Post('rewards')
  createReward(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.rewards.createReward(o, userIdOf(req), body ?? {});
  }

  @Patch('rewards/:id')
  updateReward(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.rewards.updateReward(o, userIdOf(req), id, body ?? {});
  }

  @Get('awards')
  awards(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.rewards.listAwards(o, userIdOf(req), q);
  }

  @Post('awards')
  grant(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.rewards.grant(o, userIdOf(req), body ?? {});
  }

  @Post('awards/:id/status')
  awardStatus(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.rewards.setAwardStatus(o, userIdOf(req), id, body ?? {});
  }

  @Get('awards/:id/certificate')
  certificate(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.rewards.certificate(o, userIdOf(req), id);
  }

  /* --------------------------------------------------------------- upload */

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          try {
            mkdirSync(INCOMING, { recursive: true });
            cb(null, INCOMING);
          } catch (error) {
            cb(error as Error, INCOMING);
          }
        },
        filename: (req, file, cb) => {
          const orgId = String((req.params as Record<string, string>).organizationId ?? '');
          const ext = IMAGE_EXT[String(file.mimetype ?? '').toLowerCase()];
          if (!/^[a-f0-9]{24}$/i.test(orgId) || !ext) {
            cb(new BadRequestException('This image cannot be uploaded.'), '');
            return;
          }
          cb(null, `${orgId.toLowerCase()}-${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`);
        },
      }),
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
      fileFilter: (_req, file, cb) => {
        if (!IMAGE_EXT[String(file.mimetype ?? '').toLowerCase()]) {
          cb(new BadRequestException('Choose a JPG, PNG, WebP or GIF image.'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async upload(@Param('organizationId') o: string, @UploadedFile() file: Express.Multer.File, @Req() req: Request) {
    const userId = userIdOf(req);
    const ok = (await this.store.can(o, userId, ChurchPermission.ManageCampaigns)) || (await this.store.can(o, userId, ChurchPermission.ManageRewards));
    if (!ok) {
      if (file?.path) await fs.unlink(file.path).catch(() => undefined);
      throw new BadRequestException('Only people who manage campaigns or rewards can upload images here.');
    }
    const stored = await this.media.storeAuthorizedUpload(o, file as any, ChurchMediaType.Photo);
    return { fileUrl: stored.fileUrl };
  }
}

/* ======================================================================= member */

@Controller('organizations/:organizationId/my-invitations')
export class MyInvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly rewards: InviteRewardsService,
    private readonly member: InviteMemberService,
  ) {}

  @Get()
  summary(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.summary(o, userIdOf(req));
  }

  @Get('stats')
  stats(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.member.stats(o, userIdOf(req), q);
  }

  @Get('options')
  options(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.options(o, userIdOf(req));
  }

  @Get('guests')
  guests(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.member.guests(o, userIdOf(req), q);
  }

  @Throttle({ default: { limit: 60, ttl: 60 * 60 * 1000 } })
  @Post('invitations')
  create(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.member.createInvitation(o, userIdOf(req), body ?? {});
  }

  @Post('links')
  link(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.member.link(o, userIdOf(req), body ?? {});
  }

  @Throttle({ default: { limit: 120, ttl: 60 * 60 * 1000 } })
  @Post('links/:linkId/shared')
  shared(@Param('organizationId') o: string, @Param('linkId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.member.shared(o, userIdOf(req), id, body ?? {});
  }

  @Post('links/:linkId/regenerate')
  regenerate(@Param('organizationId') o: string, @Param('linkId') id: string, @Req() req: Request) {
    return this.invitations.revokeLink(o, userIdOf(req), id, { reason: 'Regenerated by the member' }, true);
  }

  @Throttle({ default: { limit: 20, ttl: 60 * 60 * 1000 } })
  @Post('send')
  send(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.sendEmail(o, userIdOf(req), body ?? {});
  }

  @Get('campaigns')
  campaigns(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.campaignCards(o, userIdOf(req));
  }

  @Post('campaigns/:id/join')
  join(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.member.join(o, userIdOf(req), id);
  }

  @Get('campaigns/:id/leaderboard')
  leaderboard(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.member.leaderboard(o, userIdOf(req), id);
  }

  @Get('achievements')
  achievements(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.achievements(o, userIdOf(req));
  }

  @Get('rewards')
  rewardList(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.rewards(o, userIdOf(req));
  }

  @Post('awards/:id/claim')
  claimReward(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.member.claim(o, userIdOf(req), id);
  }

  @Get('history')
  history(@Param('organizationId') o: string, @Req() req: Request) {
    return this.member.history(o, userIdOf(req));
  }

  @Get('export')
  async export(@Param('organizationId') o: string, @Req() req: Request, @Res() res: Response) {
    const file = await this.member.export(o, userIdOf(req));
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  @Patch('prefs')
  prefs(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.member.prefs(o, userIdOf(req), body ?? {});
  }

  /** Show / hide a distinction on the member's profile. */
  @Patch('awards/:id')
  award(@Param('organizationId') o: string, @Param('id') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.rewards.updateMyAward(o, userIdOf(req), id, { showOnProfile: body?.showOnProfile });
  }

  @Get('awards/:id/certificate')
  certificate(@Param('organizationId') o: string, @Param('id') id: string, @Req() req: Request) {
    return this.rewards.certificate(o, userIdOf(req), id);
  }

  /** A signed-in guest who came through an invitation (e.g. before requesting membership). */
  @Throttle({ default: { limit: 20, ttl: 60 * 60 * 1000 } })
  @Post('claim')
  claim(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.claim(o, userIdOf(req), body ?? {});
  }
}

/* ======================================================================= public */

@Controller()
export class PublicInvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly rewards: InviteRewardsService,
    private readonly publicInvites: PublicInvitationService,
  ) {}

  /** The invitation page (signed-in visitors get their own name prefilled). */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('invite/:token')
  @Header('Cache-Control', 'no-store')
  page(@Param('token') token: string, @Query('r') r: string | undefined, @Req() req: Request) {
    return this.publicInvites.page(token, r, optionalUserId(req));
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('invite/:token/open')
  open(@Param('token') token: string, @Body() body: Body_, @Req() req: Request) {
    return this.invitations.open(token, req.ip, typeof body?.r === 'string' ? body.r : undefined);
  }

  /** Accept or quick-register (same workflow). 10 per hour per network. */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @Post('invite/:token/respond')
  respond(@Param('token') token: string, @Body() body: Body_, @Req() req: Request) {
    return this.publicInvites.respond(token, body ?? {}, { ip: req.ip, userId: optionalUserId(req) });
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('invite/:token/decline')
  decline(@Param('token') token: string, @Body() body: Body_, @Req() req: Request) {
    return this.publicInvites.decline(token, body ?? {}, req.ip);
  }

  /** Returning visitors: email a one-time code (same answer whether or not the email is known). */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  @Post('invite/:token/verify')
  verify(@Param('token') token: string, @Body() body: Body_) {
    return this.publicInvites.verifyStart(token, body ?? {});
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 10 * 60_000 } })
  @Post('invite/:token/verify/confirm')
  verifyConfirm(@Param('token') token: string, @Body() body: Body_) {
    return this.publicInvites.verifyConfirm(token, body ?? {});
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('invite-certificates/:token')
  certificate(@Param('token') token: string) {
    return this.rewards.verify(token);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('organizations/:organizationId/members/:membershipId/distinctions')
  distinctions(@Param('organizationId') o: string, @Param('membershipId') m: string) {
    return this.rewards.publicDistinctions(o, m);
  }
}
