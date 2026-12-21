import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UploadedFiles,
  UseInterceptors,
  Req,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

import { PropertyService } from '../services/property.service';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';

/** ID of the signed-in user, taken from the verified login token. */
function callerIdOf(req: any): string {
  const id = req?.user?.userId ?? req?.user?.id ?? req?.user?.sub;
  if (!id) {
    throw new UnauthorizedException("Authentication required.");
  }
  return String(id);
}

/** Platform admins may manage any listing and its moderation fields. */
function isPlatformAdmin(req: any): boolean {
  const role = String(req?.user?.role ?? '').toLowerCase();
  return role === 'admin' || role === 'super_admin' || req?.user?.isSuperAdmin === true;
}

/** Fields only an admin may set (moderation state and ownership). */
const ADMIN_ONLY_FIELDS = ['agent', 'status', 'featured', '_id', 'createdAt', 'updatedAt'];

function stripAdminOnlyFields(body: any) {
  const clean = { ...(body ?? {}) };
  for (const field of ADMIN_ONLY_FIELDS) delete clean[field];
  return clean;
}

/** Image types allowed for listing photos; the extension comes from here. */
const PROPERTY_IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
@Controller('realestate/properties')
export class PropertyController {
  constructor(private readonly propertyService: PropertyService) {}

  @Get()
  findAll(@Query() query: any) {
    return this.propertyService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.propertyService.findOne(id);
  }

  @Post()
  create(@Body() body: any, @Req() req: any) {
    const data = isPlatformAdmin(req) ? { ...body } : stripAdminOnlyFields(body);
    // The listing belongs to whoever creates it.
    if (!isPlatformAdmin(req) || !data.agent) {
      data.agent = callerIdOf(req);
    }
    return this.propertyService.create(data);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    await this.assertCanManage(id, req);
    const data = isPlatformAdmin(req) ? body : stripAdminOnlyFields(body);
    return this.propertyService.update(id, data);
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: any) {
    await this.assertCanManage(id, req);
    return this.propertyService.delete(id);
  }

  /** Only the listing's owner or a platform admin may change or remove it. */
  private async assertCanManage(id: string, req: any) {
    if (isPlatformAdmin(req)) return;
    const property: any = await this.propertyService.findOne(id);
    if (!property?.agent || String(property.agent) !== callerIdOf(req)) {
      throw new ForbiddenException('You can only manage your own listings.');
    }
  }

  // 🟣 IMAGE UPLOAD ENDPOINT — writes real files to disk with
  // real generated filenames, instead of relying on Multer's
  // default in-memory storage (which never sets file.filename,
  // producing "/uploads/undefined").
  @Post('upload')
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      storage: diskStorage({
        destination: './uploads',
        filename: (req, file, callback) => {
          const uniqueSuffix =
            Date.now() + '-' + Math.round(Math.random() * 1e9);
          const ext = PROPERTY_IMAGE_EXTENSIONS[file.mimetype] ?? '.bin';
          callback(null, `${uniqueSuffix}${ext}`);
        },
      }),
      limits: { fileSize: 15 * 1024 * 1024 },
      fileFilter: (_req, file, callback) => {
        if (!PROPERTY_IMAGE_EXTENSIONS[file.mimetype]) {
          callback(new BadRequestException('Only JPEG, PNG, WebP and GIF images can be uploaded.'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  uploadFiles(@UploadedFiles() files: Express.Multer.File[]) {
    return this.propertyService.uploadImages(files);
  }
}