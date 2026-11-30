/**
 * Live updates for presentation screens (Server-Sent Events).
 *
 * Each connected screen subscribes to its own channel; any change that
 * affects it (settings, remote control, session opened / closed, a new
 * check-in) publishes a small "changed" event and the screen fetches its
 * state again. Screens also poll, so a lost connection or a second server
 * instance only delays an update by a few seconds — nothing is lost.
 */

import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject, interval, map, merge } from 'rxjs';

export interface DisplayEvent {
  type: 'changed' | 'command' | 'ping';
  version?: number;
  command?: 'refresh' | 'fullscreen' | 'reload';
  at: string;
}

@Injectable()
export class CheckinRealtime implements OnModuleDestroy {
  private channels = new Map<string, { subject: Subject<DisplayEvent>; listeners: number }>();

  private channel(displayId: string) {
    let c = this.channels.get(displayId);
    if (!c) {
      c = { subject: new Subject<DisplayEvent>(), listeners: 0 };
      this.channels.set(displayId, c);
    }
    return c;
  }

  /** Stream for one screen: its events plus a heartbeat every 25 s (keeps proxies from closing it). */
  stream(displayId: string): Observable<{ data: DisplayEvent }> {
    return new Observable<{ data: DisplayEvent }>((sub) => {
      const c = this.channel(displayId);
      c.listeners++;
      const s = merge(c.subject, interval(25_000).pipe(map((): DisplayEvent => ({ type: 'ping', at: new Date().toISOString() }))))
        .pipe(map((data) => ({ data })))
        .subscribe(sub);
      return () => {
        s.unsubscribe();
        c.listeners--;
        if (c.listeners <= 0) this.channels.delete(displayId);
      };
    });
  }

  publish(displayIds: unknown[], event: Omit<DisplayEvent, 'at'>) {
    const at = new Date().toISOString();
    for (const id of new Set(displayIds.map(String))) this.channels.get(id)?.subject.next({ ...event, at });
  }

  connected(displayId: string): number {
    return this.channels.get(displayId)?.listeners ?? 0;
  }

  onModuleDestroy() {
    for (const c of this.channels.values()) c.subject.complete();
    this.channels.clear();
  }
}
