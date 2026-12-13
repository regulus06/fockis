import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";

import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Permission } from "../admin/rbac/permissions.enum";
import { Permissions } from "../admin/rbac/permissions.decorator";
import { RbacGuard } from "../admin/rbac/rbac.guard";

import {
  GiftsService,
} from "./gifts.service";

import {
  CreateGiftDto,
} from "./dto/create-gift.dto";



@Controller("gifts")
export class GiftsController {

  constructor(
    private readonly giftsService:
      GiftsService,
  ) {}


  // ============================================================
  // GET ALL AVAILABLE GIFTS
  //
  // GET /gifts
  // ============================================================

  @Get()
  async getGifts() {

    return this.giftsService.getGifts();

  }


  // ============================================================
  // GET POST GIFT SENDERS
  //
  // GET /gifts/post/:postId/senders
  //
  // Returns every gift transaction for a post, newest first,
  // with sender username/avatar populated. Powers the "who
  // sent this" popover when a viewer taps the gift count on
  // a post's action bar.
  //
  // IMPORTANT:
  // This MUST be declared BEFORE the generic GET /:id route
  // below. NestJS matches routes in declaration order, so if
  // GET /:id came first, a request to /gifts/post/123/senders
  // would incorrectly match /:id with id="post" instead.
  // ============================================================

  @Get("post/:postId/senders")
  async getPostGiftSenders(
    @Param("postId")
    postId: string,
  ) {

    return this.giftsService.getPostGiftSenders(
      postId,
    );

  }


  // ============================================================
  // GET SINGLE GIFT
  //
  // GET /gifts/:id
  //
  // IMPORTANT: keep this AFTER /post/:postId/senders above.
  // ============================================================

  @Get(":id")
  async getGift(
    @Param("id")
    id: string,
  ) {

    return this.giftsService.getGift(
      id,
    );

  }


  // ============================================================
  // CREATE GIFT
  //
  // ADMIN ONLY (gifts.catalog.manage). The Admin Center's
  // Gifts & Coins → Gift Catalog is the full editor.
  //
  // POST /gifts/create
  // ============================================================

  @Post("create")
  @UseGuards(JwtAuthGuard, RbacGuard)
  @Permissions(Permission.GIFTS_CATALOG_MANAGE)
  async createGift(
    @Body()
    dto: CreateGiftDto,
  ) {

    return this.giftsService.createGift(
      dto,
    );

  }


  // POST /gifts/send is handled by Gifts & Coins
  // (gifts-coins/gc.controller.ts): the sender comes from the
  // sign-in, never from the request body.

}