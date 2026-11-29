/**
 * Leaderboard — one campaign, or a historical period (the filters' year or
 * dates, ranked with the organization's default measure).
 */

import { useEffect, useMemo, useState } from "react";
import { Trophy } from "lucide-react";

import { invitationsApi, METRIC_LABEL, type Standing } from "../../invitations/invitationsApi";
import { Alert, Avatar, EmptyState, Skeleton, errorMessage } from "../../ui/orgUi";
import { toQuery, tierOf, type Filters } from "./invitationParts";

export default function InvitationLeaderboardTab({ organizationId, filters, campaigns, onCampaign }: { organizationId: string; filters: Filters; campaigns: { id: string; name: string }[]; onCampaign: (id: string) => void }) {
  const [data, setData] = useState<{ standings: Standing[]; leaderboardEnabled: boolean; final?: boolean; metric?: string; kind: string } | null>(null);
  const [error, setError] = useState("");
  const q = useMemo(() => (filters.campaignId ? { campaignId: filters.campaignId } : toQuery(filters)), [filters]);
  const key = JSON.stringify(q);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError("");
    invitationsApi
      .leaderboard(organizationId, q, c.signal)
      .then((d) => !c.signal.aborted && setData({ ...d, metric: d.metric ?? d.campaign?.goal.metric }))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "The leaderboard could not be loaded.")));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key]);
  const max = Math.max(1, ...(data?.standings ?? []).map((s) => s.score));
  return (
    <section className="fmm-card fmm-card--pad">
      <div className="fir-lbhead">
        <label className="fmm-field">
          <span>Leaderboard for</span>
          <select value={filters.campaignId} onChange={(e) => onCampaign(e.target.value)}>
            <option value="">The selected period (all invitations)</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {data?.metric && <p className="fmm-muted">Ranked by {METRIC_LABEL[data.metric as keyof typeof METRIC_LABEL]?.toLowerCase()}. Flagged and self-referred guests do not count until reviewed.{data.final ? " Final results." : ""}</p>}
      </div>
      {data && !data.leaderboardEnabled && <Alert tone="info">The leaderboard is turned off for members. Administrators still see the ranking here.</Alert>}
      {error && <Alert>{error}</Alert>}
      {!data ? (
        !error && <Skeleton height={260} />
      ) : data.standings.length === 0 ? (
        <EmptyState icon={Trophy} title="No ranking yet" text="Members appear once guests respond to their invitations." />
      ) : (
        <ol className="fir-lb fir-lb--full">
          {data.standings.map((s) => (
            <li key={s.inviterId}>
              <span className={`fir-rank fir-rank--${tierOf(s.rank) || "plain"}`}>{s.rank}</span>
              <Avatar name={s.member.name} url={s.member.avatarUrl} />
              <span className="fir-lb__who">
                <strong>
                  {s.member.name}
                  {s.member.hideName && <small className="fir-tag">hidden from members</small>}
                </strong>
                <small>
                  {s.verifiedGuests} verified guests · {s.accepted} accepted · {s.registrations} registrations
                  {s.excludedRecords ? ` · ${s.excludedRecords} not counted` : ""}
                  {s.eligible ? "" : " · below minimum"}
                </small>
              </span>
              <span className="fir-lb__bar" aria-hidden="true">
                <span style={{ width: `${(s.score / max) * 100}%` }} />
              </span>
              <strong className="fir-lb__score">{s.score}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
