import {
  Body,
  Controller,
  Get,
  Patch,
} from '@nestjs/common';

import { FockisIdAdminService } from '../services/fockis-id-admin.service';

import { UpdateFockisIdPricingDto } from '../dto/update-fockis-id-pricing.dto';
import { UpdateFockisIdSettingsDto } from '../dto/update-fockis-id-settings.dto';

import { Roles } from '../../admin/rbac/roles.decorator';
import { Role } from '../../admin/rbac/roles.enum';

// Platform administrators only (super admins pass automatically).
@Roles(Role.ADMIN)
@Controller('admin/messages/fockis-id')
export class FockisIdAdminController {
  constructor(
    private readonly fockisIdAdminService: FockisIdAdminService,
  ) {}

  @Get()
  async getSettings() {
    return this.fockisIdAdminService.getSettings();
  }

  // Empty override: any signed-in user may read prices; changing them stays admin-only.
  @Roles()
  @Get('pricing')
  async getPricing() {
    return this.fockisIdAdminService.getPublicPricing();
  }

  @Patch('pricing')
  async updatePricing(
    @Body() dto: UpdateFockisIdPricingDto,
  ) {
    return this.fockisIdAdminService.updatePricing(
      dto,
    );
  }

  @Patch('settings')
  async updateSettings(
    @Body() dto: UpdateFockisIdSettingsDto,
  ) {
    return this.fockisIdAdminService.updateSettings(
      dto,
    );
  }
}