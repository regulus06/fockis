/**
 * ws.mailer.ts — sends Personal Workspace emails through the existing Fockis
 * email delivery settings (same environment variables as AuthService and the
 * event / support mailers): MAIL_FROM with RESEND_API_KEY, otherwise SMTP_*.
 *
 * Differences needed here: calendar attachments (ICS), Reply-To (the user's
 * own address — we never send FROM an unverified personal address), and an
 * idempotency key so a retried job is not delivered twice by Resend.
 *
 * The result distinguishes "rejected" (safe to report as failed) from
 * "uncertain" (the provider may have accepted it: never resent automatically).
 */

import { Injectable, Logger } from "@nestjs/common";
import * as nodemailer from "nodemailer";

import { headerSafe } from "./ws.template";

export interface WsMail {
  to: string;
  toName?: string;
  fromName: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  ics?: string;
  icsMethod?: "REQUEST" | "CANCEL";
  idempotencyKey: string;
  listUnsubscribeUrl?: string;
}

export type MailResult = { ok: true; providerId: string } | { ok: false; retryable: boolean; uncertain: boolean; error: string };

@Injectable()
export class WsMailer {
  private readonly logger = new Logger(WsMailer.name);

  configured(): boolean {
    return Boolean(process.env.MAIL_FROM && (process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)));
  }

  /** "Name via Fockis <noreply@verified-domain>" — the verified sender identity. */
  private from(name: string): string {
    const base = String(process.env.MAIL_FROM ?? "");
    const addr = base.match(/<([^>]+)>/)?.[1] ?? base;
    const display = headerSafe(name, 80).replace(/["<>]/g, "");
    return display ? `"${display} via Fockis" <${addr}>` : base;
  }

  async send(m: WsMail): Promise<MailResult> {
    if (!this.configured()) return { ok: false, retryable: false, uncertain: false, error: "Email delivery is not configured (MAIL_FROM with RESEND_API_KEY or SMTP)." };
    const subject = headerSafe(m.subject, 250);
    const to = headerSafe(m.to, 200);
    const headers: Record<string, string> = {};
    if (m.listUnsubscribeUrl) headers["List-Unsubscribe"] = `<${m.listUnsubscribeUrl}>`;
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey) {
      let res: Response;
      try {
        res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": m.idempotencyKey.slice(0, 256) },
          body: JSON.stringify({
            from: this.from(m.fromName),
            to: [to],
            reply_to: m.replyTo ? [headerSafe(m.replyTo)] : undefined,
            subject,
            html: m.html,
            text: m.text,
            headers,
            attachments: m.ics ? [{ filename: m.icsMethod === "CANCEL" ? "cancel.ics" : "invite.ics", content: Buffer.from(m.ics).toString("base64"), content_type: `text/calendar; method=${m.icsMethod ?? "REQUEST"}` }] : undefined,
          }),
        });
      } catch (e) {
        // Network failure: the request may or may not have reached Resend. The
        // idempotency key makes a retry safe, so it is retryable.
        return { ok: false, retryable: true, uncertain: false, error: `Network error: ${e instanceof Error ? e.message : String(e)}` };
      }
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { id?: string };
        return { ok: true, providerId: String(body.id ?? "") };
      }
      const text = await res.text().catch(() => "");
      return { ok: false, retryable: res.status === 429 || res.status >= 500, uncertain: false, error: `Resend ${res.status}: ${text.slice(0, 300)}` };
    }
    const host = process.env.SMTP_HOST as string;
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = String(process.env.SMTP_SECURE ?? (port === 465 ? "true" : "false")).toLowerCase() === "true";
    try {
      const info = await nodemailer.createTransport({ host, port, secure, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }).sendMail({
        from: this.from(m.fromName),
        to,
        replyTo: m.replyTo ? headerSafe(m.replyTo) : undefined,
        subject,
        html: m.html,
        text: m.text,
        headers: { ...headers, "X-Fockis-Idempotency": m.idempotencyKey },
        icalEvent: m.ics ? { method: m.icsMethod ?? "REQUEST", content: m.ics } : undefined,
      });
      return { ok: true, providerId: String(info.messageId ?? "") };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // SMTP has no idempotency: once the connection was made, a failure is
      // uncertain and must be retried by a person, not automatically.
      const beforeSend = /ECONNREFUSED|ENOTFOUND|EAUTH|Invalid login|ETIMEDOUT/i.test(msg);
      this.logger.warn(`Workspace email not sent: ${msg.slice(0, 200)}`);
      return { ok: false, retryable: beforeSend, uncertain: !beforeSend, error: msg.slice(0, 300) };
    }
  }
}
