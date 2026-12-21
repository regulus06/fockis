import {
  BadRequestException,
  Req,
  UnauthorizedException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
} from "@nestjs/common";

import { StoriesService } from "./stories.service";

/** ID of the signed-in user, taken from the verified login token. */
function callerIdOf(req: any): string {
  const id = req?.user?.userId ?? req?.user?.id ?? req?.user?.sub;
  if (!id) {
    throw new UnauthorizedException("Authentication required.");
  }
  return String(id);
}
@Controller("stories")
export class StoriesController {
  constructor(
    private readonly storiesService: StoriesService,
  ) {}

  // ==========================================================================
  // GET ACTIVE STORIES
  // GET /stories
  // ==========================================================================

  @Get()
  async getStories() {
    return this.storiesService.findAll();
  }

  // ==========================================================================
  // CREATE STORY
  // POST /stories
  // ==========================================================================

  @Post()
  async createStory(@Body() body: any, @Req() req: any) {
    // Stories are always created as the signed-in user.
    body.userId = callerIdOf(req);
    if (!body.media) {
      throw new BadRequestException(
        "Story media is required",
      );
    }

    const user = {
      userId: String(body.userId),

      username:
        body.username ||
        "User",

      avatar:
        body.avatar ||
        null,
    };

    return this.storiesService.create(
      body,
      user,
    );
  }

  // ==========================================================================
  // DELETE ALL CURRENT USER STORIES
  // DELETE /stories/user/all
  // ==========================================================================

  @Delete("user/all")
  async deleteAllStories(
    @Req() req: any,
  ) {
    return this.storiesService.deleteAll({
      userId: callerIdOf(req),
    });
  }

  // ==========================================================================
  // DELETE ONE STORY
  // DELETE /stories/:id
  // ==========================================================================

  @Delete(":id")
  async deleteStory(
    @Param("id") id: string,
    @Req() req: any,
  ) {
    return this.storiesService.delete(
      id,
      {
        userId: callerIdOf(req),
      },
    );
  }
}