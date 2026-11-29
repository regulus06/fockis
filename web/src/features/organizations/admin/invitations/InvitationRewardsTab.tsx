/**
 * Rewards & Distinctions — rewards the organization defines, and the awards
 * given to members (review → awarded → claimed → distributed). Certificates
 * print (or save as PDF) with a verification QR code. Nothing here charges or
 * transfers money: values are informational and distribution is recorded.
 */

import { useEffect, useState } from "react";
import { Award as AwardIcon, CheckCircle2, FileText, Gift, ImagePlus, Loader2, Pencil, Plus, XCircle } from "lucide-react";

import { invitationsApi, type Award, type Reward } from "../../invitations/invitationsApi";
import { Alert, Avatar, EmptyState, Skeleton, errorMessage } from "../../ui/orgUi";
import { Dialog, fmtDate, printCertificate } from "./invitationParts";

type Can = (p: string) => boolean;
const KINDS: [string, string][] = [
  ["digital_distinction", "Digital distinction"],
  ["badge", "Achievement badge"],
  ["certificate", "Certificate"],
  ["trophy", "Trophy"],
  ["medal", "Medal"],
  ["gift_card", "Gift card"],
  ["physical_prize", "Physical prize"],
  ["ticket_discount", "Event ticket discount"],
  ["membership_benefit", "Membership benefit"],
  ["custom", "Custom reward"],
  ["none", "No reward (recognition only)"],
];
const AWARD_STATUS: Record<Award["status"], string> = { pending_review: "Pending review", awarded: "Awarded", claimed: "Claimed", distributed: "Distributed", cancelled: "Cancelled" };

export default function InvitationRewardsTab({ organizationId, can, campaigns }: { organizationId: string; can: Can; campaigns: { id: string; name: string }[] }) {
  const [rewards, setRewards] = useState<{ items: Reward[]; suggestions: { name: string; description: string; kind: string; position: number }[]; canManage: boolean; canApprove: boolean } | null>(null);
  const [awards, setAwards] = useState<Award[] | null>(null);
  const [awardStatus, setAwardStatus] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [edit, setEdit] = useState<Partial<Reward> | null>(null);
  const [grant, setGrant] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi.rewards(organizationId, {}, c.signal).then((d) => !c.signal.aborted && setRewards(d)).catch((e) => !c.signal.aborted && setError(errorMessage(e, "Rewards could not be loaded.")));
    invitationsApi.awards(organizationId, { status: awardStatus || undefined }, c.signal).then((d) => !c.signal.aborted && setAwards(d.items)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId, awardStatus, reload]);

  async function setStatus(a: Award, status: string) {
    let note: string | undefined;
    if (status === "cancelled") {
      note = window.prompt("Why cancel this award?") ?? undefined;
      if (!note) return;
    } else if (status === "distributed" && !window.confirm(`Mark "${a.title}" as distributed to ${a.member.name}? No payment is made by Fockis.`)) return;
    try {
      await invitationsApi.awardStatus(organizationId, a.id, status, note);
      setNotice(`${a.title}: ${AWARD_STATUS[status as Award["status"]].toLowerCase()}.`);
      setReload((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, "The award could not be changed."));
    }
  }

  async function certificate(a: Award) {
    try {
      const c = await invitationsApi.certificate(organizationId, a.id);
      if (!printCertificate(c)) setError("Allow pop-ups to print the certificate (or save it as PDF).");
    } catch (e) {
      setError(errorMessage(e, "The certificate could not be opened."));
    }
  }

  const manage = can("manage_rewards");
  const approve = can("approve_rewards");

  return (
    <>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      <section className="fmm-card fmm-card--pad">
        <header className="fir-card__head">
          <h2>
            <AwardIcon aria-hidden="true" /> Rewards &amp; distinctions
          </h2>
          <span className="fir-wrap">
            {approve && (
              <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setGrant(true)} disabled={!rewards?.items.some((r) => r.status === "available")}>
                <Gift aria-hidden="true" /> Award a member
              </button>
            )}
            {manage && (
              <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => setEdit({ kind: "digital_distinction", certificate: true, status: "available", design: { color: "", icon: "award", tier: "none" } })}>
                <Plus aria-hidden="true" /> New reward
              </button>
            )}
          </span>
        </header>
        {!rewards ? (
          <Skeleton height={180} />
        ) : rewards.items.length === 0 ? (
          <>
            <EmptyState icon={AwardIcon} title="No rewards yet" text="Recognition can be as simple as a digital distinction with a certificate." />
            {manage && rewards.suggestions.length > 0 && (
              <div className="fir-chips fir-center">
                {rewards.suggestions.map((s) => (
                  <button key={s.name} type="button" className="fir-chip" onClick={() => setEdit({ name: s.name, description: s.description, kind: s.kind, position: s.position, certificate: true, status: "available", design: { color: "", icon: "award", tier: (["gold", "silver", "bronze"][s.position - 1] ?? "none") as Reward["design"]["tier"] } })}>
                    <Plus aria-hidden="true" /> {s.name}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="fir-awards fir-awards--grid">
            {rewards.items.map((r) => (
              <div key={r.id} className={`fir-award fir-award--${r.design.tier}` + (r.status !== "available" ? " fir-dim" : "")}>
                {r.imageUrl ? <img src={r.imageUrl} alt="" /> : <AwardIcon aria-hidden="true" className="fir-award__icon" />}
                <strong>{r.name}</strong>
                {r.description && <span>{r.description}</span>}
                <small>
                  {KINDS.find(([k]) => k === r.kind)?.[1]}
                  {r.value ? ` · ${(r.value.amountMinor / 100).toLocaleString(undefined, { style: "currency", currency: r.value.currency })}` : ""}
                  {r.quantity ? ` · ${r.remaining} of ${r.quantity} left` : ""} · {r.awarded} awarded
                  {r.status !== "available" ? ` · ${r.status}` : ""}
                </small>
                {r.eligibility && <small>{r.eligibility}</small>}
                {manage && (
                  <button type="button" className="fir-linkbtn" onClick={() => setEdit(r)}>
                    <Pencil aria-hidden="true" /> Edit
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="fmm-card">
        <div className="fmm-toolbar">
          <h2 className="fir-card__title">Awarded distinctions</h2>
          <select value={awardStatus} onChange={(e) => setAwardStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {Object.entries(AWARD_STATUS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {!awards ? (
          <div className="fmm-card--pad">
            <Skeleton height={140} />
          </div>
        ) : awards.length === 0 ? (
          <EmptyState icon={Gift} title="No awards yet" text="Awards are created when campaign winners are approved, or when you award a member directly." />
        ) : (
          <div className="fmm-tablewrap">
            <table className="fmm-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Distinction</th>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Certificate</th>
                  <th>Date</th>
                  <th className="fmm-table__actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {awards.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <span className="fir-who">
                        <Avatar name={a.member.name} url={a.member.avatarUrl} /> {a.member.name}
                      </span>
                    </td>
                    <td>
                      {a.title}
                      {a.position > 0 && <small className="fmm-person__sub">Position {a.position}</small>}
                    </td>
                    <td>{a.campaign?.name ?? "—"}</td>
                    <td>
                      <span className={`fir-astatus fir-astatus--${a.status}`}>{AWARD_STATUS[a.status]}</span>
                    </td>
                    <td>
                      <code className="fir-ref">{a.certificateNumber}</code>
                    </td>
                    <td>{fmtDate(a.distributedAt ?? a.awardedAt ?? a.createdAt)}</td>
                    <td className="fmm-table__actions">
                      <span className="fir-wrap">
                        {["awarded", "claimed", "distributed"].includes(a.status) && (
                          <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => void certificate(a)} aria-label="Certificate">
                            <FileText aria-hidden="true" />
                          </button>
                        )}
                        {approve && a.status === "pending_review" && (
                          <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void setStatus(a, "awarded")}>
                            <CheckCircle2 aria-hidden="true" /> Approve
                          </button>
                        )}
                        {approve && (a.status === "awarded" || a.status === "claimed") && (
                          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void setStatus(a, "distributed")}>
                            Distributed
                          </button>
                        )}
                        {approve && !["distributed", "cancelled"].includes(a.status) && (
                          <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => void setStatus(a, "cancelled")} aria-label="Cancel award">
                            <XCircle aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {edit && <RewardDialog organizationId={organizationId} reward={edit} campaigns={campaigns} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), setReload((n) => n + 1))} />}
      {grant && rewards && <GrantDialog organizationId={organizationId} rewards={rewards.items.filter((r) => r.status === "available")} campaigns={campaigns} onClose={() => setGrant(false)} onDone={() => (setGrant(false), setReload((n) => n + 1))} />}
    </>
  );
}

function RewardDialog({ organizationId, reward, campaigns, onClose, onSaved }: { organizationId: string; reward: Partial<Reward>; campaigns: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [r, setR] = useState({
    name: reward.name ?? "",
    description: reward.description ?? "",
    kind: reward.kind ?? "digital_distinction",
    imageUrl: reward.imageUrl ?? "",
    tier: reward.design?.tier ?? "none",
    eligibility: reward.eligibility ?? "",
    campaignId: reward.campaignId ?? "",
    position: reward.position ?? 0,
    amount: reward.value ? String(reward.value.amountMinor / 100) : "",
    currency: reward.value?.currency ?? "",
    quantity: reward.quantity ?? 0,
    expiresAt: reward.expiresAt ? reward.expiresAt.slice(0, 10) : "",
    instructions: reward.instructions ?? "",
    certificate: reward.certificate !== false,
    status: reward.status ?? "available",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof r, v: unknown) => setR({ ...r, [k]: v });

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body = {
        name: r.name,
        description: r.description,
        kind: r.kind,
        imageUrl: r.imageUrl,
        design: { tier: r.tier, icon: "award", color: "" },
        eligibility: r.eligibility,
        campaignId: r.campaignId || null,
        position: r.position,
        value: { amount: Number(r.amount) || 0, currency: r.currency },
        quantity: r.quantity,
        expiresAt: r.expiresAt || null,
        instructions: r.instructions,
        certificate: r.certificate,
        status: r.status,
      };
      if (reward.id) await invitationsApi.updateReward(organizationId, reward.id, body);
      else await invitationsApi.createReward(organizationId, body);
      onSaved();
    } catch (e) {
      setError(errorMessage(e, "The reward could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    try {
      set("imageUrl", (await invitationsApi.upload(organizationId, file)).fileUrl);
    } catch (e) {
      setError(errorMessage(e, "The image could not be uploaded."));
    }
  }

  return (
    <Dialog title={reward.id ? "Edit reward" : "New reward or distinction"} onClose={onClose}>
      <div className="fir-form">
        <label className="fmm-field">
          <span>Name</span>
          <input value={r.name} maxLength={80} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Community Ambassador" />
        </label>
        <label className="fmm-field">
          <span>Description</span>
          <input value={r.description} maxLength={500} onChange={(e) => set("description", e.target.value)} />
        </label>
        <div className="fmm-form__row">
          <label className="fmm-field">
            <span>Kind</span>
            <select value={r.kind} onChange={(e) => set("kind", e.target.value)}>
              {KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="fmm-field">
            <span>Badge style</span>
            <select value={r.tier} onChange={(e) => set("tier", e.target.value)}>
              <option value="none">Standard</option>
              <option value="gold">Gold</option>
              <option value="silver">Silver</option>
              <option value="bronze">Bronze</option>
              <option value="blue">Blue</option>
            </select>
          </label>
        </div>
        <div className="fir-cover">
          {r.imageUrl ? <img src={r.imageUrl} alt="" /> : <span className="fir-cover__empty">No image</span>}
          <label className="fo-btn fo-btn--secondary fo-btn--sm">
            <ImagePlus aria-hidden="true" /> {r.imageUrl ? "Change image" : "Upload image"}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          </label>
        </div>
        <label className="fmm-field">
          <span>Eligibility</span>
          <input value={r.eligibility} maxLength={500} onChange={(e) => set("eligibility", e.target.value)} placeholder="e.g. Top inviter of the campaign" />
        </label>
        <div className="fmm-form__row">
          <label className="fmm-field">
            <span>Campaign (optional)</span>
            <select value={r.campaignId} onChange={(e) => set("campaignId", e.target.value)}>
              <option value="">Any campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="fmm-field">
            <span>Winning position (optional)</span>
            <input type="number" min={0} max={100} value={r.position} onChange={(e) => set("position", Number(e.target.value) || 0)} />
          </label>
        </div>
        <div className="fmm-form__row">
          <label className="fmm-field">
            <span>Value (optional)</span>
            <input type="number" min={0} step="0.01" value={r.amount} onChange={(e) => set("amount", e.target.value)} />
          </label>
          <label className="fmm-field">
            <span>Currency</span>
            <input value={r.currency} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase())} placeholder="USD" />
          </label>
          <label className="fmm-field">
            <span>Quantity (0 = no limit)</span>
            <input type="number" min={0} value={r.quantity} onChange={(e) => set("quantity", Number(e.target.value) || 0)} />
          </label>
        </div>
        <div className="fmm-form__row">
          <label className="fmm-field">
            <span>Expires (optional)</span>
            <input type="date" value={r.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} />
          </label>
          <label className="fmm-field">
            <span>Status</span>
            <select value={r.status} onChange={(e) => set("status", e.target.value)}>
              <option value="draft">Draft</option>
              <option value="available">Available</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
        </div>
        <label className="fmm-field">
          <span>Distribution instructions</span>
          <textarea rows={2} value={r.instructions} maxLength={1000} onChange={(e) => set("instructions", e.target.value)} />
        </label>
        <label className="fir-check">
          <input type="checkbox" checked={r.certificate} onChange={(e) => set("certificate", e.target.checked)} /> Includes a certificate with a verification QR code
        </label>
        <p className="fmm-muted">Fockis never charges the organization or sends money when a reward is created or awarded.</p>
        {error && <Alert>{error}</Alert>}
        <div className="fmm-dialog__actions">
          <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !r.name.trim()} onClick={() => void save()}>
            {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function GrantDialog({ organizationId, rewards, campaigns, onClose, onDone }: { organizationId: string; rewards: Reward[]; campaigns: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [rewardId, setRewardId] = useState(rewards[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [membershipId, setMembershipId] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    const t = window.setTimeout(() => {
      invitationsApi
        .members(organizationId, search, c.signal)
        .then((d) => !c.signal.aborted && setMembers(d.items))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [organizationId, search]);
  async function save() {
    setBusy(true);
    setError("");
    try {
      await invitationsApi.grant(organizationId, { rewardId, membershipId, campaignId: campaignId || undefined, title: title || undefined });
      onDone();
    } catch (e) {
      setError(errorMessage(e, "The award could not be given."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Award a member" onClose={onClose}>
      <div className="fir-form">
        <label className="fmm-field">
          <span>Reward</span>
          <select value={rewardId} onChange={(e) => setRewardId(e.target.value)}>
            {rewards.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fmm-field">
          <span>Find member</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type a name" />
        </label>
        <label className="fmm-field">
          <span>Member</span>
          <select value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
            <option value="">Choose…</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fmm-field">
          <span>Campaign (optional)</span>
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">None</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fmm-field">
          <span>Title on the certificate (optional)</span>
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Volunteer Recognition 2026" />
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="fmm-dialog__actions">
          <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !rewardId || !membershipId} onClick={() => void save()}>
            {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Award
          </button>
        </div>
      </div>
    </Dialog>
  );
}
