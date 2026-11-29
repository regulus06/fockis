/**
 * Invite Someone — choose a purpose (worded for this organization's
 * category), the destination (this organization's own events, services,
 * programs, campaigns), optionally the guest's details and a personal
 * message, preview, then share the link / QR code or send it by email.
 */

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Eye, Loader2, Mail, Send, Sparkles } from "lucide-react";

import { Alert, Skeleton, errorMessage } from "../../ui/orgUi";
import InviteQrDialog from "../InviteQrDialog";
import { invitationsApi, type InviteLink, type MemberOptions } from "../invitationsApi";
import { ShareButtons, shareableUrl } from "./memberParts";

export default function InviteSomeone({ organizationId, organization, presetCampaignId, onCreated }: { organizationId: string; organization: { name: string; logoUrl: string | null }; presetCampaignId?: string; onCreated: () => void }) {
  const [opts, setOpts] = useState<MemberOptions | null>(null);
  const [error, setError] = useState("");
  const [purpose, setPurpose] = useState("");
  const [eventId, setEventId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [service, setService] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [campaignId, setCampaignId] = useState(presetCampaignId ?? "");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ link: InviteLink; url: string; personal: boolean; sent: boolean } | null>(null);
  const [qr, setQr] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .memberOptions(organizationId, c.signal)
      .then((o) => {
        if (c.signal.aborted) return;
        setOpts(o);
        const first = presetCampaignId ? o.purposes.find((p) => p.needs === "campaign") : o.purposes[0];
        if (first) setPurpose(first.key);
      })
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Invitation options could not be loaded.")));
    return () => c.abort();
  }, [organizationId, presetCampaignId]);

  const p = opts?.purposes.find((x) => x.key === purpose);
  useEffect(() => {
    if (p && !edited) setMessage(firstName ? p.message.replace(/^Hello!/, `Hello ${firstName}!`) : p.message);
  }, [p, firstName, edited]);

  const services = useMemo(() => {
    const b = opts?.branches.find((x) => x.id === branchId);
    return b ? b.services : Array.from(new Set((opts?.branches ?? []).flatMap((x) => x.services)));
  }, [opts, branchId]);
  const events = (opts?.events ?? []).filter((e) => (p?.needs === "online_event" ? e.online : true));

  if (error && !opts) return <Alert>{error}</Alert>;
  if (!opts) return <Skeleton height={360} />;
  if (!opts.memberLinksEnabled) return <Alert tone="info">This organization has turned off member invitation links.</Alert>;

  const ready = p && (p.needs !== "event" && p.needs !== "online_event" ? true : Boolean(eventId)) && (p.needs !== "service" || Boolean(service)) && (p.needs !== "campaign" || Boolean(campaignId));
  const ev = events.find((e) => e.id === eventId);
  const dest =
    p?.needs === "event" || p?.needs === "online_event"
      ? ev
        ? `${ev.title}${ev.startDate ? ` — ${new Date(ev.startDate).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}${ev.location ? ` · ${ev.location}` : ""}`
        : ""
      : p?.needs === "service"
        ? [opts.branches.find((b) => b.id === branchId)?.name, service].filter(Boolean).join(" · ")
        : p?.needs === "program"
          ? (opts.programs.find((x) => x.id === departmentId)?.name ?? "")
          : p?.needs === "campaign"
            ? (opts.campaigns.find((c) => c.id === campaignId)?.name ?? "")
            : organization.name;

  async function create(send: boolean) {
    setBusy(true);
    setError("");
    try {
      const out = await invitationsApi.memberCreate(organizationId, {
        purpose,
        eventId: eventId || undefined,
        branchId: branchId || undefined,
        service: service || undefined,
        departmentId: departmentId || undefined,
        campaignId: p?.needs === "campaign" ? campaignId : undefined,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        email: email || undefined,
        message,
        send,
      });
      setResult({ link: out.link, url: shareableUrl(out.url), personal: out.personal, sent: out.sent });
      onCreated();
    } catch (e) {
      setError(errorMessage(e, "The invitation could not be created."));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    const smsUrl = phone ? `sms:${encodeURIComponent(phone)}?&body=${encodeURIComponent(`${message}\n${result.url}`)}` : null;
    return (
      <section className="fir-card fmi-invite">
        <button type="button" className="fmm-back" onClick={() => setResult(null)}>
          <ArrowLeft aria-hidden="true" /> Invite someone else
        </button>
        {result.sent ? (
          <Alert tone="ok">
            Invitation emailed to {email}. It counts as a sent invitation; you'll be notified when they respond.
          </Alert>
        ) : (
          <Alert tone="ok">
            Your {result.personal ? `personal invitation${firstName ? ` for ${firstName}` : ""}` : "invitation link"} is ready. Share it — the organization will know you invited them.
          </Alert>
        )}
        {!result.sent && (
          <>
            <label className="fmm-invite__link">
              <span className="fo-sr">Invitation link</span>
              <input readOnly value={result.url} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <ShareButtons organizationId={organizationId} link={result.link} url={result.url} text={message} onQr={opts.qrEnabled ? () => setQr(true) : undefined} />
            {smsUrl && (
              <a className="fo-btn fo-btn--secondary fo-btn--sm" href={smsUrl} onClick={() => void invitationsApi.memberShared(organizationId, result.link.id, "sms").catch(() => undefined)}>
                <Send aria-hidden="true" /> Text {firstName || "them"} at {phone}
              </a>
            )}
            <p className="fmm-muted">Sharing through an app is not counted as a sent invitation — only responses and verified visits are.</p>
          </>
        )}
        {qr && (
          <InviteQrDialog
            link={{ ...result.link, path: new URL(result.url).pathname + new URL(result.url).search }}
            organization={organization}
            title={firstName ? `Invitation for ${firstName}` : "My invitation QR code"}
            onClose={() => setQr(false)}
          />
        )}
      </section>
    );
  }

  return (
    <section className="fir-card fmi-invite" aria-labelledby="fmi-invite-title">
      <h2 id="fmi-invite-title" className="fir-card__title">
        <Sparkles aria-hidden="true" /> Invite someone
      </h2>
      <div className="fir-form">
        <fieldset className="fir-fieldset">
          <legend>What are you inviting them to?</legend>
          <div className="fmi-purposes">
            {opts.purposes.map((x) => (
              <button type="button" key={x.key} className={"fir-template" + (purpose === x.key ? " is-on" : "")} aria-pressed={purpose === x.key} onClick={() => (setPurpose(x.key), setEdited(false))}>
                <strong>{x.label}</strong>
              </button>
            ))}
          </div>
        </fieldset>

        {(p?.needs === "event" || p?.needs === "online_event") && (
          <label className="fmm-field">
            <span>{p.needs === "online_event" ? "Online meeting" : "Event"}</span>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">Choose…</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                  {e.startDate ? ` — ${new Date(e.startDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {(p?.needs === "service" || p?.needs === "none") && p?.target !== "membership" && opts.branches.length > 1 && (
          <label className="fmm-field">
            <span>Location</span>
            <select value={branchId} onChange={(e) => (setBranchId(e.target.value), setService(""))}>
              <option value="">{p?.needs === "service" ? "Any location" : "They choose"}</option>
              {opts.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {p?.needs === "service" && (
          <label className="fmm-field">
            <span>Service</span>
            <select value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">Choose…</option>
              {services.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        )}
        {p?.needs === "program" && (
          <label className="fmm-field">
            <span>Program</span>
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Any program</option>
              {opts.programs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {p?.needs === "campaign" && (
          <label className="fmm-field">
            <span>Campaign</span>
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Choose…</option>
              {opts.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.joined ? "" : " (you'll join it)"}
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="fir-fieldset">
          <legend>Who are you inviting? (optional)</legend>
          <p className="fmm-muted">Leave empty to get a link you can share with anyone. A name helps you follow your invitations; it's only shown to you.</p>
          <div className="fmm-form__row">
            <label className="fmm-field">
              <span>First name</span>
              <input value={firstName} maxLength={60} onChange={(e) => setFirstName(e.target.value)} autoComplete="off" />
            </label>
            <label className="fmm-field">
              <span>Last name</span>
              <input value={lastName} maxLength={60} onChange={(e) => setLastName(e.target.value)} autoComplete="off" />
            </label>
          </div>
          <div className="fmm-form__row">
            <label className="fmm-field">
              <span>Email</span>
              <input type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            </label>
            <label className="fmm-field">
              <span>Phone (to text them; not saved)</span>
              <input type="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
            </label>
          </div>
        </fieldset>

        <label className="fmm-field">
          <span>Your message</span>
          <textarea rows={4} value={message} maxLength={500} onChange={(e) => (setMessage(e.target.value), setEdited(true))} />
          <small className="fmm-muted">The official details (organization, date, place) are added on the invitation page automatically.</small>
        </label>

        {preview && (
          <div className="fmi-preview" aria-label="Preview">
            <div className="fiv-org">
              {organization.logoUrl ? <img src={organization.logoUrl} alt="" /> : <span aria-hidden="true">{organization.name.charAt(0)}</span>}
              <strong>{organization.name}</strong>
            </div>
            <h3>{firstName ? `${firstName}, ` : ""}you're invited</h3>
            {message && <blockquote className="fiv-note">“{message}”</blockquote>}
            {dest && <p className="fmm-muted">{dest}</p>}
            <small className="fmm-muted">The guest is told that the organization will know you invited them, and can decline.</small>
          </div>
        )}

        {error && <Alert>{error}</Alert>}
        <div className="fmm-dialog__actions fir-wrap">
          <button type="button" className="fo-btn fo-btn--secondary" onClick={() => setPreview((v) => !v)} disabled={!ready}>
            <Eye aria-hidden="true" /> {preview ? "Hide preview" : "Preview"}
          </button>
          {email && (
            <button type="button" className="fo-btn fo-btn--secondary" disabled={busy || !ready || !/^\S+@\S+\.\S+$/.test(email)} onClick={() => void create(true)}>
              <Mail aria-hidden="true" /> Send by email
            </button>
          )}
          <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !ready} onClick={() => void create(false)}>
            {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Create link to share
          </button>
        </div>
      </div>
    </section>
  );
}
