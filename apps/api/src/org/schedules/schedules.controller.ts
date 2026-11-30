/**
 * Services & Schedules routes (prefixed /church by the church module).
 *
 *   Staff   /organizations/:organizationId/schedules/...        (permissions checked in the services)
 *   Member  /organizations/:organizationId/schedules/occurrences/:id/register | check-in
 *   Public  /organizations/:organizationId/schedule[/calendar|/services/:id|/choices]   (no sign-in)
 */

import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { mkdirSync, promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { join } from 'path';
import type { Request, Response } from 'express';

import { Public } from '../../auth/public.decorator';
import { OptionalJwtAuthGuard } from '../../auth/optional-jwt-auth.guard';
import { userIdOf } from '../communities/communities.controller';
import { ChurchPermission } from '../enums/permission.enum';
import { ChurchMediaService, MEDIA_UPLOAD_ROOT } from '../media/services/church-media.service';
import { ChurchMediaType } from '../media/schemas/church-media.schema';
import { PublicScheduleService } from './schedules-public.service';
import { SchedulesService } from './schedules.service';
import { ScheduleStore } from './schedules.store';

type Body_ = Record<string, any>;
const INCOMING = join(MEDIA_UPLOAD_ROOT, '_incoming');
const IMAGE_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

function optionalUserId(req: Request): string | null {
  const u = req.user as { id?: string; _id?: string; userId?: string } | undefined;
  const id = u?.id ?? u?.userId ?? u?._id;
  return id ? String(id) : null;
}

@Controller('organizations/:organizationId/schedules')
export class SchedulesController {
  constructor(
    private readonly schedules: SchedulesService,
    private readonly store: ScheduleStore,
    private readonly media: ChurchMediaService,
  ) {}

  @Get('options')
  options(@Param('organizationId') o: string, @Req() req: Request) {
    return this.schedules.options(o, userIdOf(req));
  }

  @Get('overview')
  overview(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.overview(o, userIdOf(req), q);
  }

  /* ------------------------------------------------------------ services */

  @Get('services')
  services(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.listServices(o, userIdOf(req), q);
  }

  @Post('services')
  create(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.createService(o, userIdOf(req), body);
  }

  @Get('services/:serviceId')
  service(@Param('organizationId') o: string, @Param('serviceId') id: string, @Req() req: Request) {
    return this.schedules.getService(o, userIdOf(req), id);
  }

  @Patch('services/:serviceId')
  update(@Param('organizationId') o: string, @Param('serviceId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.updateService(o, userIdOf(req), id, body);
  }

  @Post('services/:serviceId/duplicate')
  duplicate(@Param('organizationId') o: string, @Param('serviceId') id: string, @Req() req: Request) {
    return this.schedules.duplicate(o, userIdOf(req), id);
  }

  @Post('services/:serviceId/:action')
  action(@Param('organizationId') o: string, @Param('serviceId') id: string, @Param('action') action: string, @Req() req: Request) {
    if (!['publish', 'unpublish', 'pause', 'resume', 'archive', 'restore'].includes(action)) throw new BadRequestException('Unknown action.');
    return this.schedules.serviceAction(o, userIdOf(req), id, action);
  }

  /* --------------------------------------------------------- occurrences */

  @Get('occurrences')
  occurrences(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.occurrences(o, userIdOf(req), q);
  }

  @Get('week')
  week(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.week(o, userIdOf(req), q);
  }

  @Get('occurrences/:occurrenceId')
  occurrence(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Req() req: Request) {
    return this.schedules.occurrenceDetail(o, userIdOf(req), id);
  }

  @Patch('occurrences/:occurrenceId')
  editOccurrence(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.editOccurrence(o, userIdOf(req), id, body);
  }

  @Post('occurrences/:occurrenceId/attendance')
  record(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.recordMember(o, userIdOf(req), id, body);
  }

  @Post('occurrences/:occurrenceId/visits/:visitId/verify')
  verify(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Param('visitId') visitId: string, @Req() req: Request) {
    return this.schedules.verifyVisitor(o, userIdOf(req), id, visitId);
  }

  /** Member: register / unregister. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('occurrences/:occurrenceId/register')
  register(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.register(o, userIdOf(req), id, body?.cancel === true);
  }

  /** Member: QR / online self check-in. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('occurrences/:occurrenceId/check-in')
  checkIn(@Param('organizationId') o: string, @Param('occurrenceId') id: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.selfCheckIn(o, userIdOf(req), id, body);
  }

  /* -------------------------------------------------------------- hours */

  @Get('hours')
  hours(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.getHours(o, userIdOf(req), q);
  }

  @Post('hours')
  saveHours(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.saveHours(o, userIdOf(req), body);
  }

  @Delete('hours/:hoursId')
  deleteHours(@Param('organizationId') o: string, @Param('hoursId') id: string, @Req() req: Request) {
    return this.schedules.deleteHours(o, userIdOf(req), id);
  }

  @Post('exceptions')
  createException(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.createException(o, userIdOf(req), body);
  }

  @Post('exceptions/:exceptionId/end')
  endException(@Param('organizationId') o: string, @Param('exceptionId') id: string, @Req() req: Request) {
    return this.schedules.cancelException(o, userIdOf(req), id);
  }

  /* ----------------------------------------------------------- settings */

  @Get('settings')
  settings(@Param('organizationId') o: string, @Req() req: Request) {
    return this.schedules.getSettings(o, userIdOf(req));
  }

  @Patch('settings')
  saveSettings(@Param('organizationId') o: string, @Body() body: Body_, @Req() req: Request) {
    return this.schedules.updateSettings(o, userIdOf(req), body);
  }

  /* ------------------------------------------------------------ history */

  @Get('history')
  history(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.schedules.history(o, userIdOf(req), q);
  }

  @Get('history/export')
  async exportHistory(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request, @Res() res: Response) {
    const file = await this.schedules.exportHistory(o, userIdOf(req), q);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  /* ------------------------------------------------------------- upload */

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
    const ok =
      (await this.store.can(o, userId, ChurchPermission.CreateServices)) ||
      (await this.store.can(o, userId, ChurchPermission.EditServices)) ||
      (await this.store.can(o, userId, ChurchPermission.ManageScheduleSettings));
    if (!ok) {
      if (file?.path) await fs.unlink(file.path).catch(() => undefined);
      throw new BadRequestException('Only people who manage services can upload images here.');
    }
    const stored = await this.media.storeAuthorizedUpload(o, file as any, ChurchMediaType.Photo);
    return { fileUrl: stored.fileUrl };
  }
}

/** Public schedule (no sign-in; members also see members-only services). */
@Controller('organizations/:organizationId/schedule')
export class PublicScheduleController {
  constructor(private readonly pub: PublicScheduleService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get()
  schedule(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.pub.schedule(o, optionalUserId(req), q);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('calendar')
  calendar(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.pub.calendar(o, optionalUserId(req), q);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('choices')
  choices(@Param('organizationId') o: string, @Query() q: Body_, @Req() req: Request) {
    return this.pub.choosable(o, optionalUserId(req), { date: q?.date, branch: q?.branch, upcoming: q?.upcoming === '1' || q?.upcoming === 'true' });
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('services/:serviceId')
  service(@Param('organizationId') o: string, @Param('serviceId') id: string, @Query() q: Body_, @Req() req: Request) {
    return this.pub.service(o, id, optionalUserId(req), q);
  }
}
