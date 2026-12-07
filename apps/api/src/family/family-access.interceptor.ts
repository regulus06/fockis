import { CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor } from "@nestjs/common";
import { PATH_METADATA } from "@nestjs/common/constants";
import type { Observable } from "rxjs";

import { actorId } from "../reports/utils/actor";
import { featureForPath, isBlocked } from "./family.rules";
import { FamilyService } from "./family.service";

/**
 * Applies a guardian's restrictions to every API call made by a supervised
 * teen — not just the screens. Runs after sign-in is checked, so it only
 * acts for signed-in users who have an active guardian connection.
 * Safety, security, support, policy, account and family routes are never
 * mapped to a feature, so they always stay reachable.
 */
@Injectable()
export class FamilyAccessInterceptor implements NestInterceptor {
  constructor(private readonly family: FamilyService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== "http") return next.handle();
    const req = context.switchToHttp().getRequest();
    const userId = actorId(req?.user);
    if (!userId) return next.handle();
    const path = Reflect.getMetadata(PATH_METADATA, context.getClass());
    const feature = featureForPath(Array.isArray(path) ? String(path[0] ?? "") : String(path ?? ""));
    if (!feature) return next.handle();
    const access = await this.family.accessFor(userId);
    if (access && isBlocked(access[feature])) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "FAMILY_RESTRICTED",
        feature,
        state: access[feature],
        message: access[feature] === "requires_approval" ? "Ask your guardian for approval to use this feature." : "Your guardian has turned off this feature for your account.",
      });
    }
    return next.handle();
  }
}
