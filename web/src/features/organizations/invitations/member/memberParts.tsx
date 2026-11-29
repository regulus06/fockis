/**
 * Shared pieces of the member's My Invitations pages.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Award, CalendarDays, Check, Copy, Globe, Link2, Mail, MessageCircle, MessageSquare, QrCode, Send, Share2, Target, Trophy, UserCheck, UserPlus, Users } from "lucide-react";

import { siteOrigin } from "../../admin/members/InvitePanel";
import { Change, StagePill, fmtDate } from "../../admin/invitations/invitationParts";
import { Avatar, EmptyState, Skeleton } from "../../ui/orgUi";
import InviteQrDialog from "../InviteQrDialog";
import { invitationsApi, TARGET_LABEL, type Achievement, type InviteLink, type MemberCampaign, type MemberGuest, type MemberLeaderboard, type MemberStats, type Milestone } from "../invitationsApi";

/** The address to share: this site's origin in production; the live site when running locally. Never localhost for real users. */
export function shareableUrl(serverUrl: string): string {
  try {
    const u = new URL(serverUrl);
    return `${siteOrigin().origin}${u.pathname}${u.search}`;
  } catch {
    return serverUrl;
  }
}

const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Share buttons. Opening an app is recorded as a share — never as a confirmed invitation. */
export function ShareButtons({ organizationId, link, url, text, onQr }: { organizationId: string; link: InviteLink; url: string; text: string; onQr?: () => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const record = (channel: string) => void invitationsApi.memberShared(organizationId, link.id, channel).catch(() => undefined);
  const msg = `${text}\n${url}`;
  const channels: { key: string; label: string; href: string; icon: typeof Mail; mobileOnly?: boolean }[] = [
    { key: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${encodeURIComponent(msg)}`, icon: MessageCircle },
    { key: "sms", label: "SMS", href: `sms:?&body=${encodeURIComponent(msg)}`, icon: MessageSquare },
    { key: "email", label: "Email", href: `mailto:?subject=${encodeURIComponent("You're invited")}&body=${encodeURIComponent(msg)}`, icon: Mail },
    { key: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, icon: Globe },
    { key: "messenger", label: "Messenger", href: `fb-messenger://share/?link=${encodeURIComponent(url)}`, icon: Send, mobileOnly: true },
  ];
  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      record("copy");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy didn't work here. Select the link and copy it.");
    }
  }
  async function native() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: "Invitation", text, url });
      record("native");
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setError("Sharing didn't work here. Copy the link instead.");
    }
  }
  return (
    <>
      <div className="fmi-share">
        <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void native()}>
          <Share2 aria-hidden="true" /> Share link
        </button>
        <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy"}
        </button>
        {onQr && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={onQr}>
            <QrCode aria-hidden="true" /> QR code
          </button>
        )}
      </div>
      <div className="fmi-channels" aria-label="Share with">
        {channels
          .filter((c) => !c.mobileOnly || isMobile())
          .map((c) => (
            <a key={c.key} href={c.href} target={c.key === "facebook" || c.key === "whatsapp" ? "_blank" : undefined} rel="noopener noreferrer" onClick={() => record(c.key)} className="fmi-channel">
              <c.icon aria-hidden="true" /> {c.label}
            </a>
          ))}
      </div>
      {error && (
        <small className="fmm-error" role="alert">
          {error}
        </small>
      )}
    </>
  );
}

/** "My Invitation Link" panel: the member's general link. */
export function LinkPanel({ organizationId, link, organization, defaultText, onCreate, qrEnabled }: { organizationId: string; link: InviteLink | null; organization: { name: string; logoUrl: string | null }; defaultText: string; onCreate: () => void; qrEnabled: boolean }) {
  const [qr, setQr] = useState(false);
  const url = link ? shareableUrl(link.url) : "";
  return (
    <section className="fir-card fmi-linkpanel" aria-labelledby="fmi-link-title">
      <h2 id="fmi-link-title" className="fir-card__title">
        <Link2 aria-hidden="true" /> My Invitation Link
      </h2>
      <p className="fmm-muted">Share your personal invitation link with friends, family and colleagues.</p>
      {!link ? (
        <button type="button" className="fo-btn fo-btn--primary" onClick={onCreate}>
          <Link2 aria-hidden="true" /> Create my link
        </button>
      ) : (
        <>
          <label className="fmm-invite__link">
            <span className="fo-sr">Personal invitation link</span>
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <p className="fmi-code">
            Code <strong>{link.code}</strong> · {link.opens} opens
          </p>
          <ShareButtons organizationId={organizationId} link={link} url={url} text={defaultText} onQr={qrEnabled ? () => setQr(true) : undefined} />
        </>
      )}
      {qr && link && <InviteQrDialog link={link} organization={organization} title="My invitation QR code" onClose={() => setQr(false)} />}
    </section>
  );
}

const CARDS = [
  { key: "invitationsSent", label: "Invitations Sent", icon: Send, tone: "blue", status: "sent", hint: "Emails delivered through Fockis" },
  { key: "accepted", label: "Accepted Invitations", icon: Mail, tone: "green", status: "accepted", hint: "Guests who responded" },
  { key: "guestsAttended", label: "Guests Attended", icon: Users, tone: "violet", status: "attended", hint: "Attendance verified" },
  { key: "becameMembers", label: "Became Members", icon: UserCheck, tone: "teal", status: "membership_approved", hint: "Membership approved" },
] as const;

export function StatCards({ stats, guestsHref }: { stats: MemberStats | null; guestsHref: (status: string) => string }) {
  return (
    <div className="fir-stats fmi-stats4" role="list">
      {CARDS.map((c) => {
        const card = stats?.cards[c.key];
        return (
          <Link key={c.key} role="listitem" to={guestsHref(c.status)} className={`fir-stat fir-stat--${c.tone}`} title={c.hint}>
            <span className="fir-stat__icon" aria-hidden="true">
              <c.icon />
            </span>
            <span>
              <strong>{card ? card.value.toLocaleString() : <Skeleton height={24} width={40} />}</strong>
              <span className="fir-stat__label">{c.label}</span>
              {card && <Change value={card.change} label={stats?.period.comparedWith?.label} />}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function CampaignBanner({ campaign, onInvite, campaignsHref }: { campaign: MemberCampaign | null | undefined; onInvite: () => void; campaignsHref: string }) {
  if (campaign === undefined) return <Skeleton height={180} />;
  if (!campaign) {
    return (
      <section className="fir-banner" aria-label="Campaign">
        <div className="fir-banner__empty">
          <Target aria-hidden="true" />
          <div>
            <h2>No campaign right now</h2>
            <p>You can still invite people any time with your personal link.</p>
          </div>
          <button type="button" className="fir-btn fir-btn--gold" onClick={onInvite}>
            <UserPlus aria-hidden="true" /> Invite Someone
          </button>
        </div>
      </section>
    );
  }
  const p = campaign.progress;
  return (
    <section className="fir-banner" aria-label="Active campaign" style={campaign.coverUrl ? ({ "--fir-cover": `url("${campaign.coverUrl.replace(/"/g, "%22")}")` } as React.CSSProperties) : undefined}>
      <div className="fir-banner__main">
        <span className="fir-banner__badge">{campaign.status === "active" ? "Active campaign" : campaign.status}</span>
        <h2>{campaign.name}</h2>
        <p className="fir-banner__dates">
          <CalendarDays aria-hidden="true" /> {fmtDate(campaign.startAt, { month: "short", day: "numeric" })} – {fmtDate(campaign.endAt)}
        </p>
        {campaign.description && <p className="fir-banner__desc">{campaign.description}</p>}
      </div>
      <div className="fir-banner__side">
        <h3>
          <Target aria-hidden="true" /> My progress
        </h3>
        {p ? (
          <>
            <p className="fir-banner__count">
              <strong>{p.score}</strong>
              {p.goal > 0 && <> / {p.goal}</>} {campaign.metric === "verified_guests" ? "verified guests" : "qualifying guests"}
            </p>
            {p.percent !== null && (
              <div className="fir-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent} aria-label="My progress">
                <span style={{ width: `${p.percent}%` }} />
                <em>{Math.round(p.percent)}%</em>
              </div>
            )}
          </>
        ) : (
          <p>Join the campaign to track your progress.</p>
        )}
        <ul>
          {campaign.ranking && (
            <li>
              <Trophy aria-hidden="true" /> My ranking: #{campaign.ranking.rank} of {campaign.ranking.of}
              {campaign.final ? "" : " (provisional)"}
            </li>
          )}
          {campaign.daysRemaining !== null && (
            <li>
              <CalendarDays aria-hidden="true" /> {campaign.daysRemaining} day{campaign.daysRemaining === 1 ? "" : "s"} remaining
            </li>
          )}
        </ul>
        <div className="fir-wrap">
          <button type="button" className="fir-btn fir-btn--gold" onClick={onInvite}>
            <UserPlus aria-hidden="true" /> Invite Someone
          </button>
          <Link to={campaignsHref} className="fir-btn fir-btn--ghost-light">
            Campaign details
          </Link>
        </div>
      </div>
    </section>
  );
}

export function GuestRows({ items, empty }: { items: MemberGuest[] | null; empty: React.ReactNode }) {
  if (!items) return <Skeleton height={160} />;
  if (!items.length) return <>{empty}</>;
  return (
    <ul className="fmi-guests">
      {items.map((g) => (
        <li key={g.reference}>
          <span className="fmi-initials" aria-hidden="true">
            {g.initials}
          </span>
          <span className="fmi-guests__who">
            <strong>{g.guest}</strong>
            <small>{g.event ?? g.service ?? g.campaign ?? TARGET_LABEL[g.purpose] ?? g.purpose}</small>
          </span>
          <StagePill stage={g.stage} />
          <small className="fmi-guests__date">{fmtDate(g.lastActivityAt)}</small>
        </li>
      ))}
    </ul>
  );
}

export function RankingPanel({ board, href }: { board: MemberLeaderboard | null | undefined; href: string }) {
  return (
    <section className="fir-card" aria-labelledby="fmi-rank-title">
      <header className="fir-card__head">
        <h2 id="fmi-rank-title">
          <Trophy aria-hidden="true" /> My Campaign Ranking
        </h2>
        <Link to={href} className="fir-more">
          View leaderboard
        </Link>
      </header>
      {board === undefined ? (
        <Skeleton height={160} />
      ) : !board ? (
        <p className="fmm-muted">The leaderboard isn't shared with members for this campaign.</p>
      ) : board.items.length === 0 ? (
        <EmptyState icon={Trophy} title="No ranking yet" text="Rankings appear once guests' attendance is verified." />
      ) : (
        <>
          {!board.final && <small className="fmm-muted">Provisional — final after the organization reviews the results.</small>}
          <ol className="fir-lb">
            {board.items.slice(0, 6).map((r) => (
              <li key={`${r.rank}-${r.name}-${r.me}`} className={r.me ? "fmi-me" : ""} style={{ gridTemplateColumns: "30px 36px minmax(0,1fr) auto" }}>
                <span className={`fir-rank fir-rank--${r.rank <= 3 ? ["gold", "silver", "bronze"][r.rank - 1] : "plain"}`}>{r.rank}</span>
                <Avatar name={r.name} url={r.avatarUrl} />
                <span className="fir-lb__who">
                  <strong>{r.me ? `${r.name} (you)` : r.name}</strong>
                </span>
                <strong className="fir-lb__score">
                  {r.score} {board.campaign.metric === "verified_guests" ? "guests" : ""}
                </strong>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export function AchievementTile({ a }: { a: Achievement }) {
  const pct = a.progress && !a.progress.rank && a.progress.target ? Math.min(100, (a.progress.value / a.progress.target) * 100) : null;
  return (
    <div className={`fir-award fir-award--${a.tier} fmi-ach fmi-ach--${a.status}`}>
      {a.imageUrl ? <img src={a.imageUrl} alt="" /> : <Award aria-hidden="true" className="fir-award__icon" />}
      <strong>{a.name}</strong>
      {a.requirement && <span>{a.requirement}</span>}
      {pct !== null && (
        <span className="fir-progress fir-progress--sm" aria-label={`${a.progress!.value} of ${a.progress!.target}`}>
          <span style={{ width: `${pct}%` }} />
        </span>
      )}
      <small className={`fmi-achstatus fmi-achstatus--${a.status}`}>
        {a.status === "earned" ? `Earned ${fmtDate(a.awardedAt)}` : a.status === "pending" ? "Pending approval" : a.status === "in_progress" ? `In progress${a.progress && !a.progress.rank ? ` · ${a.progress.value}/${a.progress.target}` : ""}` : "Locked"}
      </small>
    </div>
  );
}

export function NextMilestonePanel({ m, onInvite }: { m: Milestone | null | undefined; onInvite: () => void }) {
  return (
    <section className="fir-card" aria-labelledby="fmi-next-title">
      <h2 id="fmi-next-title" className="fir-card__title">
        <Target aria-hidden="true" /> Next Milestone
      </h2>
      {m === undefined ? (
        <Skeleton height={90} />
      ) : !m ? (
        <p className="fmm-muted">No milestone in progress. Join a campaign to work toward a distinction.</p>
      ) : (
        <>
          <p>
            <strong>{m.name}</strong>
            <br />
            <span className="fmm-muted">
              {m.requirement} · {m.campaign}
            </span>
          </p>
          <div className="fmi-next">
            <span className="fir-progress fir-progress--sm" role="progressbar" aria-valuemin={0} aria-valuemax={m.target} aria-valuenow={m.value}>
              <span style={{ width: `${Math.min(100, (m.value / m.target) * 100)}%` }} />
            </span>
            <strong>
              {m.value} / {m.target}
            </strong>
          </div>
          <p className="fmm-muted">
            {m.remaining} more to go.{" "}
            <button type="button" className="fir-linkbtn" onClick={onInvite}>
              Invite someone
            </button>
          </p>
        </>
      )}
    </section>
  );
}
