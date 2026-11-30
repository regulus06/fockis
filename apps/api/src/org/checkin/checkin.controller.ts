/**
 * Smart Check-in routes (prefixed /church by the church module).
 *
 *   Staff    /organizations/:organizationId/checkin/...       (permissions checked in the service)
 *   Member   /organizations/:organizationId/checkin/me/...    (signed in, active member)
 *   Public   /checkin/displays/:token[/stream]                (presentation screens, no sign-in)
 *            /checkin/scan|resume|code|verify|submit
 */

import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, Sse, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { mkdirSync, promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { join } from 'path';
import { Observable, from, switchMap } from 'rxjs';
import type { Request, Response } from 'express';

import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { userIdOf } from '../communities/communities.controller';
import { ChurchPermission } from '../enums/permission.enum';
import { ChurchMediaService, MEDIA_UPLOAD_ROOT } from '../media/services/church-media.service';
import { ChurchMediaType } from '../media/schemas/church-media.schema';
import { CheckinPublicService, type Client } from './checkin-public.service';
import { CheckinRealtime } from './checkin.realtime';
import { CheckinService } from './checkin.service';
import { CheckinStore } from './checkin.store';

type Body_ = Record<string, any>;
const INCOMING = join(MEDIA_UPLOAD_ROOT, '_incoming');
const IMAGE_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

function optionalUserId(req: Request): string | null {
  const u = req.user as { id?: string; _id?: string; userId?: string } | undefined;
  const id = u?.id ?? u?.userId ?? u?._id;
  return id ? String(id) : null;
}

/** Optional trusted-device token and anonymous browser id come in the body (or headers). */
function clientOf(req: Request, userId: string | null, body?: Body_): Client {
  const h = (k: string) => {
    const v = req.headers[k];
    return typeof v === 'string' ? v.slice(0, 100) : null;
  };
  const b = (k: string) => (typeof body?.[k] === 'string' ? String(body[k]).slice(0, 100) : null);
  return { userId, deviceToken: b('deviceToken') ?? h('x-checkin-device'), clientId: b('clientId') ?? h('x-checkin-client'), ip: req.ip ?? null, userAgent: h('user-agent') };
}

@Controller('organizations/:organizationId/checkin')
export class CheckinController {
  constructor(
    private readonly checkin: CheckinService,
    private readonly pub: CheckinPublicService,
    private readonly store: CheckinStore,
    private readonly media: ChurchMediaService,
  ) {}

  @Get('permissions')
  permissions(@Param('organizationId') o: string, @Req() req: Request) {
    return this.checkin.permissions(o, userIdOf(req));
  }

  @Get('overview')
  overview(@Param('organizationId') o: string, @Req() req: Request) {
    return this.checkin.overview(o, userIdOf(req));
  }

  /* ------------------------------------------------------------ sessions */

  @Get('sessions')
  sessions(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.sessions(o, userIdOf(req), q);
  }

  @Post('sessions/:occurrenceId/control')
  control(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.control(o, userIdOf(req), id, b);
  }

  @Get('sessions/:occurrenceId/live')
  live(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Req() req: Request) {
    return this.checkin.liveView(o, userIdOf(req), id);
  }

  @Get('sessions/:occurrenceId/members')
  members(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.members(o, userIdOf(req), id, q);
  }

  @Get('sessions/:occurrenceId/visitors')
  visitors(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Req() req: Request) {
    return this.checkin.visitors(o, userIdOf(req), id);
  }

  @Post('sessions/:occurrenceId/manual')
  manual(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.manual(o, userIdOf(req), id, b);
  }

  @Get('member-search')
  search(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.searchMembers(o, userIdOf(req), q);
  }

  @Get('members/:membershipId/history')
  memberHistory(@Param('organizationId') o: string, @Param('membershipId') id: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.memberHistory(o, userIdOf(req), id, q);
  }

  /* ---------------------------------------------------------- corrections */

  @Get('corrections')
  corrections(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.corrections(o, userIdOf(req), q);
  }

  @Post('corrections/:correctionId/review')
  review(@Param('organizationId') o: string, @Param('correctionId') id: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.reviewCorrection(o, userIdOf(req), id, b);
  }

  @Post('flagged/:entryId/review')
  reviewFlagged(@Param('organizationId') o: string, @Param('entryId') id: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.reviewFlagged(o, userIdOf(req), id, b);
  }

  /* ------------------------------------------------------------ displays */

  @Get('displays')
  displays(@Param('organizationId') o: string, @Req() req: Request) {
    return this.checkin.displays(o, userIdOf(req));
  }

  @Post('displays')
  createDisplay(@Param('organizationId') o: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.createDisplay(o, userIdOf(req), b);
  }

  @Post('displays/apply')
  apply(@Param('organizationId') o: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.applySettings(o, userIdOf(req), b);
  }

  @Patch('displays/:displayId')
  updateDisplay(@Param('organizationId') o: string, @Param('displayId') id: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.updateDisplay(o, userIdOf(req), id, b);
  }

  @Post('displays/:displayId/:action')
  displayAction(@Param('organizationId') o: string, @Param('displayId') id: string, @Param('action') a: string, @Req() req: Request) {
    return this.checkin.displayAction(o, userIdOf(req), id, a);
  }

  /* ------------------------------------------------------------- reports */

  @Get('reports')
  reports(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.checkin.reports(o, userIdOf(req), q);
  }

  @Get('reports/export')
  async exportReport(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request, @Res() res: Response) {
    const file = await this.checkin.exportReport(o, userIdOf(req), q);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  /* ------------------------------------------------------------ settings */

  @Get('settings')
  settings(@Param('organizationId') o: string, @Req() req: Request) {
    return this.checkin.getSettings(o, userIdOf(req));
  }

  @Patch('settings')
  updateSettings(@Param('organizationId') o: string, @Body() b: Body_, @Req() req: Request) {
    return this.checkin.updateSettings(o, userIdOf(req), b);
  }

  /* ------------------------------------------------------- My Attendance */

  @Get('me')
  mine(@Param('organizationId') o: string, @Req() req: Request) {
    return this.pub.mine(o, userIdOf(req));
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('me/submit')
  selfSubmit(@Param('organizationId') o: string, @Body() b: Body_, @Req() req: Request) {
    const u = userIdOf(req);
    return this.pub.selfSubmit(o, u, b, clientOf(req, u, b));
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('me/corrections')
  requestCorrection(@Param('organizationId') o: string, @Body() b: Body_, @Req() req: Request) {
    return this.pub.requestCorrection(o, userIdOf(req), b);
  }

  @Delete('me/corrections/:correctionId')
  cancelCorrection(@Param('organizationId') o: string, @Param('correctionId') id: string, @Req() req: Request) {
    return this.pub.cancelCorrection(o, userIdOf(req), id);
  }

  @Delete('me/devices/:deviceId')
  revokeDevice(@Param('organizationId') o: string, @Param('deviceId') id: string, @Req() req: Request) {
    return this.pub.revokeDevice(o, userIdOf(req), id);
  }

  /* -------------------------------------------------------------- upload */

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
    const ok = (await this.store.s.can(o, userId, ChurchPermission.ManageCheckinDisplays)) || (await this.store.s.can(o, userId, ChurchPermission.ControlCheckinDisplays)) || (await this.store.s.can(o, userId, ChurchPermission.ManageCheckinSettings));
    if (!ok) {
      if (file?.path) await fs.unlink(file.path).catch(() => undefined);
      throw new BadRequestException('Only people who manage check-in screens can upload images here.');
    }
    const stored = await this.media.storeAuthorizedUpload(o, file as any, ChurchMediaType.Photo);
    return { fileUrl: stored.fileUrl };
  }
}

/** Presentation screens and the shared QR code (no sign-in needed; members may be signed in). */
@Controller('checkin')
export class PublicCheckinController {
  constructor(
    private readonly pub: CheckinPublicService,
    private readonly live: CheckinRealtime,
  ) {}

  @Public()
  // Limits are per connection; a church network shares one address, so they stay generous.
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Get('displays/:token')
  display(@Param('token') token: string, @Query('org') org: string | undefined, @Req() req: Request) {
    return this.pub.displayState(token, clientOf(req, null), org);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Sse('displays/:token/stream')
  stream(@Param('token') token: string): Observable<{ data: unknown }> {
    return from(this.pub.displayByToken(token)).pipe(switchMap((d) => this.live.stream(String(d._id))));
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('scan')
  scan(@Body() b: Body_, @Req() req: Request) {
    return this.pub.scan(String(b?.qr ?? ''), clientOf(req, optionalUserId(req), b));
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('resume')
  resume(@Body() b: Body_, @Req() req: Request) {
    return this.pub.resume(b?.pass, clientOf(req, optionalUserId(req), b));
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 10 * 60_000 } })
  @Post('code')
  code(@Body() b: Body_) {
    return this.pub.requestCode(b);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 10 * 60_000 } })
  @Post('verify')
  verify(@Body() b: Body_, @Req() req: Request) {
    return this.pub.verifyCode(b, clientOf(req, null, b));
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('submit')
  submit(@Body() b: Body_, @Req() req: Request) {
    return this.pub.submit(b, clientOf(req, optionalUserId(req), b));
  }
}
