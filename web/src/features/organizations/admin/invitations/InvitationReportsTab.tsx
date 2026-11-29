/**
 * Reports — annual report (year-over-year), activity by day / week / month /
 * year, comparison by campaign or location, and exports (Excel, CSV, PDF via
 * print). Earlier years are never reset or deleted.
 */

import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Printer } from "lucide-react";

import { invitationsApi, downloadInvitationExport, type Annual, type Chart } from "../../invitations/invitationsApi";
import { Alert, Skeleton, errorMessage } from "../../ui/orgUi";
import { ActivityChart, Change, StatusPill, fmtDate, toQuery, type Filters } from "./invitationParts";

type Can = (p: string) => boolean;
const ROWS: [string, string][] = [
  ["invitationsSent", "Confirmed invitations sent"],
  ["uniqueGuests", "Unique invited guests"],
  ["accepted", "Accepted invitations"],
  ["registrations", "Guest registrations"],
  ["guestsAttended", "Verified guest attendance"],
  ["firstTimeGuests", "First-time visitors"],
  ["membershipRequests", "Membership requests"],
  ["becameMembers", "Approved memberships"],
  ["completedCampaigns", "Completed campaigns"],
  ["campaignWinners", "Campaign winners"],
  ["awardedDistinctions", "Awarded distinctions"],
  ["distributedRewards", "Distributed rewards"],
];

export default function InvitationReportsTab({ organizationId, filters, can }: { organizationId: string; filters: Filters; can: Can }) {
  const [year, setYear] = useState(filters.year || String(new Date().getFullYear()));
  const [annual, setAnnual] = useState<Annual | null>(null);
  const [unit, setUnit] = useState<"day" | "week" | "month" | "year">("week");
  const [chart, setChart] = useState<Chart | null>(null);
  const [by, setBy] = useState<"campaign" | "branch">("campaign");
  const [compare, setCompare] = useState<({ id: string; name: string } & Record<string, number | string>)[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const q = useMemo(() => toQuery(filters), [filters]);
  const key = JSON.stringify(q);

  useEffect(() => {
    const c = new AbortController();
    setAnnual(null);
    invitationsApi
      .annual(organizationId, year, c.signal)
      .then((d) => !c.signal.aborted && setAnnual(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "The annual report could not be loaded.")));
    return () => c.abort();
  }, [organizationId, year]);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .chart(organizationId, { ...q, unit }, c.signal)
      .then((d) => !c.signal.aborted && setChart(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Activity could not be loaded.")));
    invitationsApi
      .compare(organizationId, { ...q, by }, c.signal)
      .then((d) => !c.signal.aborted && setCompare(d.items))
      .catch(() => undefined);
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key, unit, by]);

  async function exportFile(type: "annual" | "records", format: "csv" | "xlsx") {
    setBusy(`${type}-${format}`);
    setError("");
    try {
      await downloadInvitationExport(organizationId, type === "annual" ? { type, format, year } : { ...q, type, format });
    } catch (e) {
      setError(errorMessage(e, "The export failed."));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      {error && <Alert>{error}</Alert>}
      <section className="fmm-card fmm-card--pad fir-report" id="fir-annual">
        <header className="fir-card__head">
          <h2>
            <BarChart3 aria-hidden="true" /> Annual report
          </h2>
          <span className="fir-wrap fir-noprint">
            <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
              {(annual?.years ?? [Number(year)]).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            {can("export_invitations") && (
              <>
                <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void exportFile("annual", "xlsx")}>
                  <Download aria-hidden="true" /> Excel
                </button>
                <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void exportFile("annual", "csv")}>
                  <Download aria-hidden="true" /> CSV
                </button>
              </>
            )}
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print / PDF
            </button>
          </span>
        </header>
        {!annual ? (
          <Skeleton height={300} />
        ) : (
          <>
            <div className="fmm-tablewrap">
              <table className="fmm-table fir-compact">
                <thead>
                  <tr>
                    <th>Measure</th>
                    <th>{annual.year}</th>
                    <th>{annual.year - 1}</th>
                    <th>Change</th>
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(([k, label]) => (
                    <tr key={k}>
                      <td>{label}</td>
                      <td>
                        <strong>{(annual.totals[k] ?? 0).toLocaleString()}</strong>
                      </td>
                      <td>{annual.previous ? (annual.previous[k] ?? 0).toLocaleString() : "—"}</td>
                      <td>
                        <Change value={annual.change[k] ?? null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="fcx-sub">By month</h3>
            <ActivityChart chart={annual.chart} />
            <h3 className="fcx-sub">Campaigns in {annual.year}</h3>
            {annual.campaigns.length === 0 ? (
              <p className="fmm-muted">No campaigns this year.</p>
            ) : (
              <ul className="fcx-history">
                {annual.campaigns.map((c) => (
                  <li key={c.id}>
                    <strong>{c.name}</strong> <StatusPill status={c.status} />{" "}
                    <span>
                      {fmtDate(c.startAt)} – {fmtDate(c.endAt)} · {c.totals.verifiedGuests} verified guests · {c.totals.accepted} accepted
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="fcx-sub">Top inviters</h3>
            {annual.topInviters.length === 0 ? (
              <p className="fmm-muted">No ranking for this year.</p>
            ) : (
              <ol className="fir-toplist">
                {annual.topInviters.map((s) => (
                  <li key={s.inviterId}>
                    {s.member.name} — {s.score} verified guests
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      <section className="fmm-card fmm-card--pad fir-noprint">
        <header className="fir-card__head">
          <h2>Activity for the selected filters</h2>
          <span className="fir-wrap">
            <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Group by">
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
            {can("export_invitations") && (
              <>
                <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void exportFile("records", "xlsx")}>
                  <Download aria-hidden="true" /> Records (Excel)
                </button>
                <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void exportFile("records", "csv")}>
                  <Download aria-hidden="true" /> Records (CSV)
                </button>
              </>
            )}
          </span>
        </header>
        {chart ? <ActivityChart chart={chart} /> : <Skeleton height={230} />}
      </section>

      <section className="fmm-card fir-noprint">
        <div className="fmm-toolbar">
          <h2 className="fir-card__title">Comparison</h2>
          <select value={by} onChange={(e) => setBy(e.target.value as typeof by)} aria-label="Compare by">
            <option value="campaign">By campaign</option>
            <option value="branch">By location</option>
          </select>
        </div>
        {!compare ? (
          <div className="fmm-card--pad">
            <Skeleton height={120} />
          </div>
        ) : compare.length === 0 ? (
          <p className="fmm-card--pad fmm-muted">No activity for these filters.</p>
        ) : (
          <div className="fmm-tablewrap">
            <table className="fmm-table fir-compact">
              <thead>
                <tr>
                  <th>{by === "campaign" ? "Campaign" : "Location"}</th>
                  <th>Sent</th>
                  <th>Accepted</th>
                  <th>Registrations</th>
                  <th>Verified attendance</th>
                  <th>Member requests</th>
                  <th>Became members</th>
                </tr>
              </thead>
              <tbody>
                {compare.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.invitationsSent}</td>
                    <td>{r.accepted}</td>
                    <td>{r.registrations}</td>
                    <td>{r.guestsAttended}</td>
                    <td>{r.membershipRequests}</td>
                    <td>{r.becameMembers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
