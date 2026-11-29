/**
 * MyInvitationsPage — /organizations/:organizationId/my-invitations (members).
 *
 * A member's own invitations: personal links and QR codes (general or per
 * campaign), personal email invitations, campaigns they can join (with the
 * rules shown first), their own activity and rank, awards and certificates,
 * and their privacy / notification choices. No guest contact details.
 */

import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Award, FileText, Link2, Mail, QrCode, RefreshCw, Trophy } from "lucide-react";

import { ChurchAuthError } from "../api/organizationApi";
import { getOrganization } from "../api/organizationsApi";
import { membersApi, type MyMembershipResponse } from "../api/membersApi";
import type { Organization } from "../types/organization.types";
import OrgAppShell from "../ui/OrgAppShell";
import { Alert, EmptyState, Skeleton, errorMessage } from "../ui/orgUi";
import { SendInvitationDialog } from "../admin/invitations/InvitationRecordsTab";
import { Dialog, StatusPill, fmtDate, printCertificate } from "../admin/invitations/invitationParts";
import InviteQrDialog from "./InviteQrDialog";
import { invitationsApi, METRIC_LABEL, type InviteLink, type MyInvitations } from "./invitationsApi";
import "../styles/OrganizationMemberScreens.scss";
import "../styles/MemberManagement.scss";
import "../connect/connect.scss";
import "../admin/invitations/invitations.scss";
import "./invite.scss";

export default function MyInvitationsPage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<MyInvitations | null>(null);
  const [org, setOrg] = useState<Organization | null>(null);
  const [me, setMe] = useState<MyMembershipResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [qr, setQr] = useState<{ link: InviteLink; title: string } | null>(null);
  const [send, setSend] = useState(false);
  const [board, setBoard] = useState<{ name: string; items: { rank: number; score: number; me: boolean; name: string }[] } | null>(null);

  const load = useCallback(() => {
    return invitationsApi
      .my(organizationId)
      .then(setData)
      .catch((err) => {
        if (err instanceof ChurchAuthError) {
          navigate("/login?returnTo=" + encodeURIComponent(`/organizations/${organizationId}/my-invitations`), { replace: true });
          return;
        }
        setError(errorMessage(err, "Your invitations could not be loaded."));
      });
  }, [organizationId, navigate]);

  useEffect(() => {
    void load();
    getOrganization(organizationId).then(setOrg).catch(() => undefined);
    membersApi.getMyMembership(organizationId).then((m) => setMe(m ?? null)).catch(() => undefined);
  }, [organizationId, load]);

  async function linkFor(campaignId?: string, title = "My invitation link") {
    setError("");
    try {
      const link = await invitationsApi.myLink(organizationId, { campaignId });
      setQr({ link, title });
      void load();
    } catch (e) {
      setError(errorMessage(e, "The link could not be created."));
    }
  }

  async function regenerate(l: InviteLink) {
    if (!window.confirm("Replace this link? The old link and QR code stop working.")) return;
    try {
      const link = await invitationsApi.myRegenerate(organizationId, l.id);
      setQr({ link, title: "New invitation link" });
      void load();
    } catch (e) {
      setError(errorMessage(e, "The link could not be replaced."));
    }
  }

  async function prefs(body: { hideName?: boolean; notify?: boolean }) {
    try {
      const p = await invitationsApi.myPrefs(organizationId, body);
      setData((d) => (d ? { ...d, prefs: p } : d));
      setNotice("Saved.");
    } catch (e) {
      setError(errorMessage(e, "Your choice could not be saved."));
    }
  }

  async function showBoard(id: string, name: string) {
    try {
      setBoard({ name, items: (await invitationsApi.myLeaderboard(organizationId, id)).items });
    } catch (e) {
      setError(errorMessage(e, "The leaderboard is not available."));
    }
  }

  const shellOrg = org ? { id: organizationId, name: org.name, organizationType: org.organizationType ?? null, logoUrl: org.logoUrl } : null;
  const orgBrand = { name: org?.name ?? data?.organization?.name ?? "", logoUrl: org?.logoUrl ?? null };

  return (
    <OrgAppShell variant="member" organization={shellOrg} viewer={me ? { name: me.profile?.displayName ?? "", avatarUrl: me.profile?.avatarUrl, memberId: me.id, isAdmin: Boolean(me.isOwner || me.isAdmin) } : undefined}>
      <div className="fmi fir">
        <header className="fir-hero">
          <div>
            <span className="fir-hero__eyebrow">My invitations</span>
            <h1>Invite people you care about</h1>
            <p>Share your personal link or QR code. You'll see how many guests responded and attended — never their contact details.</p>
          </div>
          {data?.enabled && data.memberLinksEnabled && (
            <button type="button" className="fir-btn fir-btn--gold" onClick={() => void linkFor(undefined)}>
              <Link2 aria-hidden="true" /> My invitation link
            </button>
          )}
        </header>
        {notice && <Alert tone="ok">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}
        {!data ? (
          !error && <Skeleton height={300} />
        ) : !data.enabled ? (
          <EmptyState icon={Mail} title="Invitations are not available" text="This organization has not turned on invitations." />
        ) : (
          <>
            <div className="fmi-stats" role="list">
              {[
                ["invitationsSent", "Invitations emailed"],
                ["accepted", "Responded"],
                ["registrations", "Registered"],
                ["verifiedGuests", "Attended (verified)"],
                ["becameMembers", "Became members"],
              ].map(([k, l]) => (
                <div key={k} role="listitem">
                  <strong>{data.totals?.[k as keyof NonNullable<MyInvitations["totals"]>] ?? 0}</strong>
                  <span>{l}</span>
                </div>
              ))}
            </div>

            {data.memberLinksEnabled && (
              <section className="fir-card">
                <header className="fir-card__head">
                  <h2>
                    <Link2 aria-hidden="true" /> My links
                  </h2>
                  <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setSend(true)}>
                    <Mail aria-hidden="true" /> Email an invitation
                  </button>
                </header>
                {(data.links ?? []).length === 0 ? (
                  <p className="fmm-muted">You don't have a link yet. Create one with “My invitation link” or from a campaign below.</p>
                ) : (
                  <ul className="fcx-history">
                    {(data.links ?? []).map((l) => (
                      <li key={l.id}>
                        <strong>{l.campaign?.name ?? "General invitation"}</strong>{" "}
                        <span>
                          Code {l.code} · {l.opens} opens
                        </span>{" "}
                        <span className="fir-wrap">
                          <button type="button" className="fir-linkbtn" onClick={() => setQr({ link: l, title: l.campaign?.name ?? "My invitation link" })}>
                            <QrCode aria-hidden="true" /> Link &amp; QR
                          </button>
                          <button type="button" className="fir-linkbtn" onClick={() => void regenerate(l)}>
                            <RefreshCw aria-hidden="true" /> Replace
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {data.campaignsEnabled && (
              <section className="fir-card">
                <h2 className="fir-card__title">Campaigns</h2>
                {(data.campaigns ?? []).length === 0 ? (
                  <p className="fmm-muted">No campaigns right now.</p>
                ) : (
                  <div className="fir-form">
                    {(data.campaigns ?? []).map((c) => (
                      <div key={c.id} className="fmi-campaign">
                        <div>
                          <StatusPill status={c.status} />
                          <h3>{c.name}</h3>
                          <p className="fmm-muted">
                            {fmtDate(c.startAt)} – {fmtDate(c.endAt)} · ranked by {METRIC_LABEL[c.metric].toLowerCase()}
                          </p>
                          {c.description && <p>{c.description}</p>}
                          {c.me && (
                            <p>
                              <strong>
                                Your score: {c.me.score}
                                {c.individualGoal ? ` / ${c.individualGoal}` : ""}
                              </strong>{" "}
                              · position {c.me.rank} of {c.participants} · {c.me.accepted} responded · {c.me.verifiedGuests} attended
                            </p>
                          )}
                          <details open={c.canJoin}>
                            <summary>Rules</summary>
                            <ul className="fir-rules">
                              {c.rules.map((r) => (
                                <li key={r}>{r}</li>
                              ))}
                            </ul>
                          </details>
                        </div>
                        <div className="fmi-actions">
                          {["scheduled", "active"].includes(c.status) && (c.participating || c.canJoin) && data.memberLinksEnabled && (
                            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void linkFor(c.id, c.name)}>
                              <QrCode aria-hidden="true" /> {c.participating ? "My campaign link" : "Join & get my link"}
                            </button>
                          )}
                          {c.leaderboardVisible && c.participating && (
                            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void showBoard(c.id, c.name)}>
                              <Trophy aria-hidden="true" /> Leaderboard
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {data.rewardsEnabled && (
              <section className="fir-card">
                <h2 className="fir-card__title">
                  <Award aria-hidden="true" /> My distinctions
                </h2>
                {(data.awards ?? []).length === 0 ? (
                  <p className="fmm-muted">No distinctions yet.</p>
                ) : (
                  <ul className="fcx-history">
                    {(data.awards ?? []).map((a) => (
                      <li key={a.id}>
                        <strong>{a.title}</strong> <span>{[a.campaign?.name, fmtDate(a.awardedAt)].filter(Boolean).join(" · ")}</span>{" "}
                        <span className="fir-wrap">
                          <button
                            type="button"
                            className="fir-linkbtn"
                            onClick={() =>
                              void invitationsApi
                                .myCertificate(organizationId, a.id)
                                .then((c) => !printCertificate(c) && setError("Allow pop-ups to open the certificate."))
                                .catch((e) => setError(errorMessage(e, "The certificate could not be opened.")))
                            }
                          >
                            <FileText aria-hidden="true" /> Certificate
                          </button>
                          {a.status === "awarded" && (
                            <button type="button" className="fir-linkbtn" onClick={() => void invitationsApi.myAward(organizationId, a.id, { claim: true }).then(() => load())}>
                              Claim
                            </button>
                          )}
                          <label className="fir-check">
                            <input type="checkbox" checked={a.showOnProfile} onChange={(e) => void invitationsApi.myAward(organizationId, a.id, { showOnProfile: e.target.checked }).then(() => load())} /> Show on my profile
                          </label>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {(data.history ?? []).length > 0 && (
              <section className="fir-card">
                <h2 className="fir-card__title">By year</h2>
                <table className="fmm-table fir-compact">
                  <thead>
                    <tr>
                      <th>Year</th>
                      <th>Emailed</th>
                      <th>Responded</th>
                      <th>Registered</th>
                      <th>Attended</th>
                      <th>Became members</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.history ?? []).map((h) => (
                      <tr key={h.year}>
                        <td>{h.year}</td>
                        <td>{h.invitationsSent}</td>
                        <td>{h.accepted}</td>
                        <td>{h.registrations}</td>
                        <td>{h.verifiedGuests}</td>
                        <td>{h.becameMembers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section className="fir-card">
              <h2 className="fir-card__title">My choices</h2>
              <label className="fir-check">
                <input type="checkbox" checked={Boolean(data.prefs?.hideName)} onChange={(e) => void prefs({ hideName: e.target.checked })} /> Hide my name on leaderboards other members see
              </label>
              <label className="fir-check">
                <input type="checkbox" checked={data.prefs?.notify !== false} onChange={(e) => void prefs({ notify: e.target.checked })} /> Notify me about my guests and campaigns
              </label>
              <p className="fmm-muted">
                Taking part is voluntary. <Link to={`/organizations/${encodeURIComponent(organizationId)}`}>Back to the organization page</Link>
              </p>
            </section>
          </>
        )}
      </div>
      {qr && <InviteQrDialog link={qr.link} organization={orgBrand} title={qr.title} onClose={() => setQr(null)} />}
      {send && <SendInvitationDialog organizationId={organizationId} member campaigns={(data?.campaigns ?? []).filter((c) => c.status === "active" && c.participating).map((c) => ({ id: c.id, name: c.name }))} onClose={() => (setSend(false), void load())} />}
      {board && (
        <Dialog title={`${board.name} — leaderboard`} onClose={() => setBoard(null)}>
          <ol className="fir-lb fir-lb--full">
            {board.items.map((r) => (
              <li key={`${r.rank}-${r.name}`} style={{ gridTemplateColumns: "30px minmax(0,1fr) 40px" }}>
                <span className={`fir-rank fir-rank--${r.rank <= 3 ? ["gold", "silver", "bronze"][r.rank - 1] : "plain"}`}>{r.rank}</span>
                <span className="fir-lb__who">
                  <strong>{r.me ? `${r.name} (you)` : r.name}</strong>
                </span>
                <strong className="fir-lb__score">{r.score}</strong>
              </li>
            ))}
          </ol>
        </Dialog>
      )}
    </OrgAppShell>
  );
}
