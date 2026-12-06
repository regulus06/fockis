/**
 * ws.errors.ts — turns "the database cannot hold more collections" into a
 * clear 503 for the workspace endpoints (everything else is untouched and
 * handled by the app's normal error handling). MongoDB Atlas shared/free
 * clusters allow 500 collections in total.
 */

import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor, ServiceUnavailableException } from "@nestjs/common";
import { catchError, throwError, type Observable } from "rxjs";

export function isCollectionLimit(e: unknown): boolean {
  const msg = String((e as { message?: string })?.message ?? e ?? "");
  return /cannot create a new collection|already using \d+ collections/i.test(msg);
}

export const COLLECTION_LIMIT_MESSAGE = "The Personal Workspace cannot store data yet: the database has reached its limit on collections. A Fockis administrator must free space or upgrade the database. Nothing was lost.";

@Injectable()
export class WsDbLimitInterceptor implements NestInterceptor {
  private readonly logger = new Logger("PersonalWorkspace");

  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((e: unknown) => {
        if (!isCollectionLimit(e)) return throwError(() => e);
        this.logger.error("Database collection limit reached — workspace collections cannot be created.");
        return throwError(() => new ServiceUnavailableException({ code: "DATABASE_COLLECTION_LIMIT", message: COLLECTION_LIMIT_MESSAGE }));
      }),
    );
  }
}
