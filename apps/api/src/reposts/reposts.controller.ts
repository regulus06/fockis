import { Controller, Post, Body, Get, Param, Req, UnauthorizedException } from '@nestjs/common';
import { RepostsService } from './reposts.service';

/** ID of the signed-in user, taken from the verified login token. */
function callerIdOf(req: any): string {
  const id = req?.user?.userId ?? req?.user?.id ?? req?.user?.sub;
  if (!id) {
    throw new UnauthorizedException("Authentication required.");
  }
  return String(id);
}
@Controller('reposts')
export class RepostsController {
  constructor(private readonly repostsService: RepostsService) {}

  // CREATE REPOST
  @Post()
  create(@Body() body: any, @Req() req: any) {
    // Reposts are always made as the signed-in user.
    body.userId = callerIdOf(req);
    return this.repostsService.createRepost(body);
  }

  // GET FEED
  @Get('feed')
  feed() {
    return this.repostsService.getFeedReposts();
  }

  // USER REPOSTS
  @Get('user/:userId')
  user(@Param('userId') userId: string) {
    return this.repostsService.getUserReposts(userId);
  }
}