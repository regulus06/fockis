/**
 * Create / edit campaign — 7 steps: information, schedule, participants,
 * invitation target, goals & ranking rules, rewards, preview & publish.
 * The server validates everything again (dates, IDs of this organization's
 * own records, permissions).
 */

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, Plus, Trash2, X } from "lucide-react";

import { invitationsApi, METRIC_LABEL, TARGET_LABEL, type CampaignDetail, type Metric, type Options, type TargetType } from "../../invitations/invitationsApi";
import { Alert, Skeleton, errorMessage } from "../../ui/orgUi";

const STEPS = ["Campaign information", "Schedule", "Participants", "Invitation target", "Goals & ranking", "Rewards", "Preview & publish"];
const TYPES: [string, string][] = [
  ["general", "General organization invitation"],
  ["event", "Event invitation"],
  ["service", "Service / gathering invitation"],
  ["program", "Program invitation"],
  ["membership", "Membership invitation"],
  ["outreach", "Community outreach"],
  ["custom", "Custom campaign"],
];
const ROLE_LABEL: Record<string, string> = { administrator: "Administrators", pastor_director: "Pastors / Directors", leader: "Leaders", department_manager: "Department managers", group_leader: "Group leaders", member: "Members", guest: "Guests" };

interface Draft {
  name: string;
  description: string;
  coverUrl: string;
  templateKey: string;
  type: string;
  branchId: string;
  departmentId: string;
  visibility: "members" | "public" | "private";
  schedule: { startDate: string; startTime: string; endDate: string; endTime: string; timeZone: string; recurrence: "none" | "weekly" | "monthly" | "yearly"; until: string };
  participants: { mode: "all" | "selected"; membershipIds: string[]; branchIds: string[]; departmentIds: string[]; groupIds: string[]; roles: string[]; voluntary: boolean };
  target: { type: TargetType; eventId: string; branchId: string; service: string; departmentId: string; url: string };
  goal: { metric: Metric; target: number; individualGoal: number; minimum: number; tieBreak: string; repeatVisitsCount: boolean; membersCountAsGuests: boolean; onlineQualifies: boolean; manualConfirmation: boolean };
  rules: string;
  prizes: { kind: "position" | "milestone" | "participation"; position: number; milestone: number; label: string; rewardId: string }[];
}

const day = (d: Date) => d.toISOString().slice(0, 10);
function blank(tz: string): Draft {
  const start = new Date();
  const end = new Date(Date.now() + 30 * 86_400_000);
  return {
    name: "",
    description: "",
    coverUrl: "",
    templateKey: "",
    type: "general",
    branchId: "",
    departmentId: "",
    visibility: "members",
    schedule: { startDate: day(start), startTime: "00:00", endDate: day(end), endTime: "23:59", timeZone: tz, recurrence: "none", until: "" },
    participants: { mode: "all", membershipIds: [], branchIds: [], departmentIds: [], groupIds: [], roles: [], voluntary: true },
    target: { type: "visitor_form", eventId: "", branchId: "", service: "", departmentId: "", url: "" },
    goal: { metric: "verified_guests", target: 0, individualGoal: 0, minimum: 1, tieBreak: "earliest", repeatVisitsCount: false, membersCountAsGuests: false, onlineQualifies: false, manualConfirmation: true },
    rules: "",
    prizes: [],
  };
}

function localParts(iso: string | null, tz: string): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const g = (t: string) => f.find((x) => x.type === t)?.value ?? "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

function fromCampaign(c: CampaignDetail): Draft {
  const s = localParts(c.startAt, c.timeZone);
  const e = localParts(c.endAt, c.timeZone);
  return {
    name: c.name,
    description: c.description,
    coverUrl: c.coverUrl ?? "",
    templateKey: c.templateKey,
    type: c.type,
    branchId: c.branchId ?? "",
    departmentId: c.departmentId ?? "",
    visibility: c.visibility,
    schedule: { startDate: s.date, startTime: s.time || "00:00", endDate: e.date, endTime: e.time || "23:59", timeZone: c.timeZone, recurrence: c.recurrence.freq, until: c.recurrence.until ? c.recurrence.until.slice(0, 10) : "" },
    participants: { mode: c.participants.mode, membershipIds: c.participants.members.map((m) => m.id), branchIds: c.participants.branchIds, departmentIds: c.participants.departmentIds, groupIds: c.participants.groupIds, roles: c.participants.roles, voluntary: c.participants.voluntary },
    target: { type: c.target.type, eventId: c.target.eventId ?? "", branchId: c.target.branchId ?? "", service: c.target.service, departmentId: c.target.departmentId ?? "", url: c.target.url },
    goal: { metric: c.goal.metric, target: c.goal.target, individualGoal: c.goal.individualGoal, minimum: c.goal.minimum, tieBreak: c.goal.tieBreak, repeatVisitsCount: c.goal.repeatVisitsCount, membersCountAsGuests: c.goal.membersCountAsGuests, onlineQualifies: c.goal.onlineQualifies, manualConfirmation: c.goal.manualConfirmation },
    rules: c.rules,
    prizes: c.prizes.map((p) => ({ ...p, rewardId: p.rewardId ?? "" })),
  };
}

function payload(d: Draft) {
  return {
    ...d,
    branchId: d.branchId || null,
    departmentId: d.departmentId || null,
    coverUrl: d.coverUrl || "",
    target: { ...d.target, eventId: d.target.eventId || null, branchId: d.target.branchId || null, departmentId: d.target.departmentId || null },
    prizes: d.prizes.map((p) => ({ ...p, rewardId: p.rewardId || null })),
  };
}

export default function CampaignWizard({ organizationId, campaignId, options, onDone }: { organizationId: string; campaignId?: string; options: Options | null; onDone: (id?: string) => void }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string>("draft");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberResults, setMemberResults] = useState<{ id: string; name: string }[]>([]);
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!options) return;
    if (!campaignId) {
      setDraft((d) => d ?? blank(options.timeZone));
      return;
    }
    const c = new AbortController();
    invitationsApi
      .campaign(organizationId, campaignId, c.signal)
      .then((x) => {
        if (c.signal.aborted) return;
        setDraft(fromCampaign(x));
        setStatus(x.status);
        setMemberNames(Object.fromEntries(x.participants.members.map((m) => [m.id, m.name])));
      })
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "The campaign could not be loaded.")));
    return () => c.abort();
  }, [organizationId, campaignId, options]);

  useEffect(() => {
    if (step !== 2 || draft?.participants.mode !== "selected") return;
    const c = new AbortController();
    const t = window.setTimeout(() => {
      invitationsApi
        .members(organizationId, memberSearch, c.signal)
        .then((d) => !c.signal.aborted && setMemberResults(d.items))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [step, memberSearch, organizationId, draft?.participants.mode]);

  const services = useMemo(() => {
    const b = options?.branches.find((x) => x.id === draft?.target.branchId);
    return b ? b.services : Array.from(new Set((options?.branches ?? []).flatMap((x) => x.services)));
  }, [options, draft?.target.branchId]);

  if (error && !draft) return <Alert>{error}</Alert>;
  if (!draft || !options) return <Skeleton height={420} />;
  const d = draft;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...d, [k]: v });
  const sub = <K extends "schedule" | "participants" | "target" | "goal">(k: K, patch: Partial<Draft[K]>) => setDraft({ ...d, [k]: { ...d[k], ...patch } });
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const published = status !== "draft";
  const running = status === "active";

  function applyTemplate(key: string) {
    const t = options!.templates.find((x) => x.key === key);
    if (!t) return;
    const end = new Date(Date.now() + t.days * 86_400_000);
    setDraft({
      ...d,
      templateKey: t.key,
      name: t.key === "custom" ? d.name : t.name,
      description: t.key === "custom" ? d.description : t.description,
      type: t.type,
      target: { ...d.target, type: t.target },
      goal: { ...d.goal, metric: t.metric, target: t.goal },
      schedule: { ...d.schedule, endDate: day(end) },
      rules: t.rules,
    });
  }

  function check(s: number): string {
    if (s === 0 && !d.name.trim()) return "Give the campaign a name.";
    if (s === 1) {
      if (!d.schedule.startDate || !d.schedule.endDate) return "Choose the start and end dates.";
      if (`${d.schedule.endDate}T${d.schedule.endTime}` <= `${d.schedule.startDate}T${d.schedule.startTime}`) return "The campaign must end after it starts.";
    }
    if (s === 2 && d.participants.mode === "selected" && !d.participants.voluntary && !d.participants.membershipIds.length && !d.participants.branchIds.length && !d.participants.departmentIds.length && !d.participants.groupIds.length && !d.participants.roles.length) {
      return "Choose who takes part, or allow members to join.";
    }
    if (s === 3 && d.target.type === "event" && !d.target.eventId) return "Choose the event.";
    if (s === 3 && d.target.type === "custom" && !/^https:\/\//.test(d.target.url)) return "A custom destination must start with https://";
    return "";
  }

  function next() {
    const msg = check(step);
    setError(msg);
    if (!msg) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  async function save(publish: boolean) {
    for (let s = 0; s < 6; s++) {
      const msg = check(s);
      if (msg) {
        setStep(s);
        setError(msg);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      let id = campaignId;
      if (!id) {
        const created = await invitationsApi.createCampaign(organizationId, { ...payload(d), publish });
        id = created.id;
      } else {
        await invitationsApi.updateCampaign(organizationId, id, payload(d));
        if (publish && status === "draft") await invitationsApi.campaignAction(organizationId, id, "publish");
      }
      onDone(id);
    } catch (e) {
      setError(errorMessage(e, "The campaign could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    setError("");
    try {
      const { fileUrl } = await invitationsApi.upload(organizationId, file);
      set("coverUrl", fileUrl);
    } catch (e) {
      setError(errorMessage(e, "The image could not be uploaded."));
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="fmm-card fir-wizard">
      <ol className="fir-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "is-on" : i < step ? "is-done" : ""}>
            <button type="button" onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined}>
              <span>{i < step ? <Check aria-hidden="true" /> : i + 1}</span> {s}
            </button>
          </li>
        ))}
      </ol>

      <div className="fir-wizard__body">
        <h2>{STEPS[step]}</h2>

        {step === 0 && (
          <div className="fir-form">
            {!campaignId && (
              <div className="fir-templates" role="list" aria-label="Templates">
                {options.templates.map((t) => (
                  <button type="button" key={t.key} role="listitem" className={"fir-template" + (d.templateKey === t.key ? " is-on" : "")} onClick={() => applyTemplate(t.key)}>
                    <strong>{t.name}</strong>
                    {t.description && <small>{t.description}</small>}
                  </button>
                ))}
              </div>
            )}
            <label className="fmm-field">
              <span>Campaign name</span>
              <input value={d.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
            </label>
            <label className="fmm-field">
              <span>Description</span>
              <textarea rows={3} value={d.description} maxLength={1000} onChange={(e) => set("description", e.target.value)} />
            </label>
            <div className="fir-cover">
              {d.coverUrl ? <img src={d.coverUrl} alt="Campaign cover" /> : <span className="fir-cover__empty">No cover image</span>}
              <label className="fo-btn fo-btn--secondary fo-btn--sm">
                {uploading ? <Loader2 className="fcn-spin" aria-hidden="true" /> : <ImagePlus aria-hidden="true" />} {d.coverUrl ? "Change cover" : "Upload cover"}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              </label>
              {d.coverUrl && (
                <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => set("coverUrl", "")}>
                  <X aria-hidden="true" /> Remove
                </button>
              )}
            </div>
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>Campaign type</span>
                <select value={d.type} onChange={(e) => set("type", e.target.value)}>
                  {TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fmm-field">
                <span>Visibility</span>
                <select value={d.visibility} onChange={(e) => set("visibility", e.target.value as Draft["visibility"])}>
                  <option value="members">Members (participants see it)</option>
                  <option value="public">Public (shown on the invitation page)</option>
                  <option value="private">Private (administrators only)</option>
                </select>
              </label>
            </div>
            <div className="fmm-form__row">
              {options.branches.length > 0 && (
                <label className="fmm-field">
                  <span>Location (optional)</span>
                  <select value={d.branchId} onChange={(e) => set("branchId", e.target.value)}>
                    <option value="">Whole organization</option>
                    {options.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {options.departments.length > 0 && (
                <label className="fmm-field">
                  <span>Department or ministry (optional)</span>
                  <select value={d.departmentId} onChange={(e) => set("departmentId", e.target.value)}>
                    <option value="">None</option>
                    {options.departments.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="fir-form">
            {running && <Alert tone="info">This campaign is running. Changing dates moves it to the right status automatically.</Alert>}
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>Start date</span>
                <input type="date" value={d.schedule.startDate} onChange={(e) => sub("schedule", { startDate: e.target.value })} />
              </label>
              <label className="fmm-field">
                <span>Start time</span>
                <input type="time" value={d.schedule.startTime} onChange={(e) => sub("schedule", { startTime: e.target.value })} />
              </label>
            </div>
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>End date</span>
                <input type="date" value={d.schedule.endDate} min={d.schedule.startDate} onChange={(e) => sub("schedule", { endDate: e.target.value })} />
              </label>
              <label className="fmm-field">
                <span>End time</span>
                <input type="time" value={d.schedule.endTime} onChange={(e) => sub("schedule", { endTime: e.target.value })} />
              </label>
            </div>
            <label className="fmm-field">
              <span>Time zone</span>
              <input value={d.schedule.timeZone} onChange={(e) => sub("schedule", { timeZone: e.target.value })} list="fir-tz" />
              <datalist id="fir-tz">
                {[options.timeZone, "UTC", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Port-au-Prince", "Europe/Paris", "Africa/Lagos"].map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </label>
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>Repeat</span>
                <select value={d.schedule.recurrence} onChange={(e) => sub("schedule", { recurrence: e.target.value as Draft["schedule"]["recurrence"] })}>
                  <option value="none">Does not repeat</option>
                  <option value="weekly">Every week</option>
                  <option value="monthly">Every month</option>
                  <option value="yearly">Every year</option>
                </select>
              </label>
              {d.schedule.recurrence !== "none" && (
                <label className="fmm-field">
                  <span>Repeat until (optional)</span>
                  <input type="date" value={d.schedule.until} min={d.schedule.endDate} onChange={(e) => sub("schedule", { until: e.target.value })} />
                </label>
              )}
            </div>
            <p className="fmm-muted">Published campaigns start and end automatically at these times. A repeating campaign creates its next occurrence when one ends.</p>
          </div>
        )}

        {step === 2 && (
          <div className="fir-form">
            <div className="fir-radio">
              <label>
                <input type="radio" checked={d.participants.mode === "all"} onChange={() => sub("participants", { mode: "all" })} /> All active members
              </label>
              <label>
                <input type="radio" checked={d.participants.mode === "selected"} onChange={() => sub("participants", { mode: "selected" })} /> Selected members and groups
              </label>
            </div>
            {d.participants.mode === "selected" && (
              <>
                <label className="fmm-field">
                  <span>Add specific members</span>
                  <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Type a name" />
                </label>
                {memberResults.length > 0 && (
                  <div className="fir-chips">
                    {memberResults
                      .filter((m) => !d.participants.membershipIds.includes(m.id))
                      .slice(0, 8)
                      .map((m) => (
                        <button
                          type="button"
                          key={m.id}
                          className="fir-chip"
                          onClick={() => {
                            setMemberNames((n) => ({ ...n, [m.id]: m.name }));
                            sub("participants", { membershipIds: [...d.participants.membershipIds, m.id] });
                          }}
                        >
                          <Plus aria-hidden="true" /> {m.name}
                        </button>
                      ))}
                  </div>
                )}
                {d.participants.membershipIds.length > 0 && (
                  <div className="fir-chips">
                    {d.participants.membershipIds.map((id) => (
                      <span key={id} className="fir-chip is-on">
                        {memberNames[id] ?? "Member"}
                        <button type="button" aria-label="Remove" onClick={() => sub("participants", { membershipIds: d.participants.membershipIds.filter((x) => x !== id) })}>
                          <X aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {[
                  ["Locations", "branchIds", options.branches],
                  ["Departments / ministries", "departmentIds", options.departments],
                  ["Groups", "groupIds", options.groups],
                ].map(([label, key, list]) =>
                  (list as { id: string; name: string }[]).length ? (
                    <fieldset key={key as string} className="fir-fieldset">
                      <legend>{label as string}</legend>
                      <div className="fir-chips">
                        {(list as { id: string; name: string }[]).map((x) => {
                          const k = key as "branchIds" | "departmentIds" | "groupIds";
                          const on = d.participants[k].includes(x.id);
                          return (
                            <button type="button" key={x.id} className={"fir-chip" + (on ? " is-on" : "")} aria-pressed={on} onClick={() => sub("participants", { [k]: toggle(d.participants[k], x.id) } as Partial<Draft["participants"]>)}>
                              {x.name}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  ) : null,
                )}
                <fieldset className="fir-fieldset">
                  <legend>Membership roles</legend>
                  <div className="fir-chips">
                    {options.roles.map((r) => {
                      const on = d.participants.roles.includes(r);
                      return (
                        <button type="button" key={r} className={"fir-chip" + (on ? " is-on" : "")} aria-pressed={on} onClick={() => sub("participants", { roles: toggle(d.participants.roles, r) })}>
                          {ROLE_LABEL[r] ?? r}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </>
            )}
            <label className="fir-check">
              <input type="checkbox" checked={d.participants.voluntary} onChange={(e) => sub("participants", { voluntary: e.target.checked })} /> Other members may join voluntarily
            </label>
            <p className="fmm-muted">Taking part is always voluntary: members choose whether to share their link.</p>
          </div>
        )}

        {step === 3 && (
          <div className="fir-form">
            <label className="fmm-field">
              <span>Guests are invited to</span>
              <select value={d.target.type} onChange={(e) => sub("target", { type: e.target.value as TargetType })}>
                {(Object.keys(TARGET_LABEL) as TargetType[]).map((t) => (
                  <option key={t} value={t}>
                    {TARGET_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            {d.target.type === "event" && (
              <label className="fmm-field">
                <span>Event</span>
                <select value={d.target.eventId} onChange={(e) => sub("target", { eventId: e.target.value })}>
                  <option value="">Choose…</option>
                  {options.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} {ev.startDate ? `(${new Date(ev.startDate).toLocaleDateString()})` : ""}
                    </option>
                  ))}
                </select>
                {options.events.length === 0 && <small className="fmm-muted">This organization has no upcoming events yet.</small>}
              </label>
            )}
            {(d.target.type === "service" || d.target.type === "visitor_form") && options.branches.length > 0 && (
              <div className="fmm-form__row">
                <label className="fmm-field">
                  <span>Location</span>
                  <select value={d.target.branchId} onChange={(e) => sub("target", { branchId: e.target.value, service: "" })}>
                    <option value="">Guest chooses</option>
                    {options.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {services.length > 0 && (
                  <label className="fmm-field">
                    <span>Service</span>
                    <select value={d.target.service} onChange={(e) => sub("target", { service: e.target.value })}>
                      <option value="">Guest chooses</option>
                      {services.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {d.target.type === "program" && options.departments.length > 0 && (
              <label className="fmm-field">
                <span>Program</span>
                <select value={d.target.departmentId} onChange={(e) => sub("target", { departmentId: e.target.value })}>
                  <option value="">Any</option>
                  {options.departments.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {d.target.type === "custom" && (
              <label className="fmm-field">
                <span>Approved destination (https://…)</span>
                <input type="url" value={d.target.url} maxLength={500} onChange={(e) => sub("target", { url: e.target.value })} placeholder="https://" />
                <small className="fmm-muted">Guests see where they are going before they leave Fockis.</small>
              </label>
            )}
            <p className="fmm-muted">
              {d.target.type === "visitor_form" || d.target.type === "service" || d.target.type === "program"
                ? "Guests register with your visitor form (no account needed); their visitor profile and visit keep the invitation."
                : d.target.type === "event"
                  ? "Guests register for the event; their ticket check-in verifies attendance."
                  : d.target.type === "membership"
                    ? "Guests sign in and send a membership request; it is not created automatically."
                    : "Guests see your public page."}
            </p>
          </div>
        )}

        {step === 4 && (
          <div className="fir-form">
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>Rank members by</span>
                <select value={d.goal.metric} disabled={running} onChange={(e) => sub("goal", { metric: e.target.value as Metric })}>
                  {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => (
                    <option key={m} value={m}>
                      {METRIC_LABEL[m]}
                      {m === "verified_guests" ? " (recommended)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fmm-field">
                <span>Campaign goal</span>
                <input type="number" min={0} value={d.goal.target} onChange={(e) => sub("goal", { target: Math.max(0, Number(e.target.value) || 0) })} />
              </label>
            </div>
            <div className="fmm-form__row">
              <label className="fmm-field">
                <span>Personal goal (optional)</span>
                <input type="number" min={0} value={d.goal.individualGoal} onChange={(e) => sub("goal", { individualGoal: Math.max(0, Number(e.target.value) || 0) })} />
              </label>
              <label className="fmm-field">
                <span>Minimum to qualify for recognition</span>
                <input type="number" min={1} value={d.goal.minimum} onChange={(e) => sub("goal", { minimum: Math.max(1, Number(e.target.value) || 1) })} />
              </label>
              <label className="fmm-field">
                <span>Ties</span>
                <select value={d.goal.tieBreak} onChange={(e) => sub("goal", { tieBreak: e.target.value })}>
                  <option value="earliest">Who reached it first</option>
                  <option value="accepted">More accepted invitations</option>
                  <option value="registrations">More registrations</option>
                  <option value="shared">Share the position</option>
                </select>
              </label>
            </div>
            <label className="fir-check">
              <input type="checkbox" checked={d.goal.repeatVisitsCount} onChange={(e) => sub("goal", { repeatVisitsCount: e.target.checked })} /> Repeat visits by the same guest count
            </label>
            <label className="fir-check">
              <input type="checkbox" checked={d.goal.membersCountAsGuests} onChange={(e) => sub("goal", { membersCountAsGuests: e.target.checked })} /> Existing members count as guests
            </label>
            <label className="fir-check">
              <input type="checkbox" checked={d.goal.onlineQualifies} onChange={(e) => sub("goal", { onlineQualifies: e.target.checked })} /> Online attendance qualifies
            </label>
            <label className="fir-check">
              <input type="checkbox" checked={d.goal.manualConfirmation} onChange={(e) => sub("goal", { manualConfirmation: e.target.checked })} /> Staff confirmation of attendance is accepted (otherwise ticket check-ins only)
            </label>
            <label className="fmm-field">
              <span>Extra rules shown to members (optional)</span>
              <textarea rows={3} value={d.rules} maxLength={2000} onChange={(e) => set("rules", e.target.value)} />
            </label>
          </div>
        )}

        {step === 5 && (
          <div className="fir-form">
            {options.rewards.length === 0 && <Alert tone="info">No rewards yet. You can create distinctions in Rewards &amp; Distinctions and add them here later, or run the campaign without rewards.</Alert>}
            {d.prizes.map((p, i) => (
              <div key={i} className="fir-prize">
                <select value={p.kind} onChange={(e) => set("prizes", d.prizes.map((x, j) => (j === i ? { ...x, kind: e.target.value as typeof p.kind } : x)))} aria-label="Prize kind">
                  <option value="position">Winning position</option>
                  <option value="milestone">Milestone</option>
                  <option value="participation">Everyone who qualifies</option>
                </select>
                {p.kind === "position" && (
                  <input type="number" min={1} max={100} value={p.position} onChange={(e) => set("prizes", d.prizes.map((x, j) => (j === i ? { ...x, position: Number(e.target.value) || 1 } : x)))} aria-label="Position" />
                )}
                {p.kind === "milestone" && (
                  <input type="number" min={1} value={p.milestone} onChange={(e) => set("prizes", d.prizes.map((x, j) => (j === i ? { ...x, milestone: Number(e.target.value) || 1 } : x)))} aria-label="Milestone" />
                )}
                <select value={p.rewardId} onChange={(e) => set("prizes", d.prizes.map((x, j) => (j === i ? { ...x, rewardId: e.target.value } : x)))} aria-label="Reward">
                  <option value="">No reward (recognition only)</option>
                  {options.rewards.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <input value={p.label} maxLength={80} placeholder="Title (e.g. Gold Ambassador)" onChange={(e) => set("prizes", d.prizes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Title" />
                <button type="button" className="fmm-icon" aria-label="Remove prize" onClick={() => set("prizes", d.prizes.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => set("prizes", [...d.prizes, { kind: "position", position: d.prizes.filter((x) => x.kind === "position").length + 1, milestone: 0, label: "", rewardId: "" }])}>
              <Plus aria-hidden="true" /> Add a prize
            </button>
            <p className="fmm-muted">Awards are created only when winners are approved after the campaign ends. Creating a reward never charges or transfers money.</p>
          </div>
        )}

        {step === 6 && (
          <div className="fir-review">
            {d.coverUrl && <img src={d.coverUrl} alt="" className="fir-review__cover" />}
            <dl className="fcx-dl">
              <dt>Name</dt>
              <dd>{d.name}</dd>
              <dt>Type</dt>
              <dd>{TYPES.find(([v]) => v === d.type)?.[1]}</dd>
              <dt>Visibility</dt>
              <dd>{d.visibility}</dd>
              <dt>Schedule</dt>
              <dd>
                {d.schedule.startDate} {d.schedule.startTime} → {d.schedule.endDate} {d.schedule.endTime} ({d.schedule.timeZone}){d.schedule.recurrence !== "none" ? `, repeats ${d.schedule.recurrence}` : ""}
              </dd>
              <dt>Participants</dt>
              <dd>
                {d.participants.mode === "all" ? "All active members" : `${d.participants.membershipIds.length} members, ${d.participants.branchIds.length} locations, ${d.participants.departmentIds.length} departments, ${d.participants.groupIds.length} groups, ${d.participants.roles.length} roles`}
                {d.participants.voluntary ? " · others may join" : ""}
              </dd>
              <dt>Guests go to</dt>
              <dd>
                {TARGET_LABEL[d.target.type]}
                {d.target.type === "event" ? ` — ${options.events.find((e) => e.id === d.target.eventId)?.title ?? ""}` : ""}
                {d.target.type === "custom" ? ` — ${d.target.url}` : ""}
              </dd>
              <dt>Ranking</dt>
              <dd>
                {METRIC_LABEL[d.goal.metric]} · goal {d.goal.target || "none"} · minimum {d.goal.minimum}
              </dd>
              <dt>Prizes</dt>
              <dd>{d.prizes.length ? d.prizes.map((p) => (p.kind === "position" ? `#${p.position}` : p.kind === "milestone" ? `${p.milestone}+` : "qualifiers") + (p.label ? ` ${p.label}` : "")).join(", ") : "None"}</dd>
            </dl>
            {d.description && <p>{d.description}</p>}
          </div>
        )}

        {error && <Alert>{error}</Alert>}
      </div>

      <footer className="fir-wizard__foot">
        <button type="button" className="fo-btn fo-btn--secondary" onClick={() => onDone(campaignId)}>
          Cancel
        </button>
        <span className="fir-spacer" />
        {step > 0 && (
          <button type="button" className="fo-btn fo-btn--secondary" onClick={() => (setError(""), setStep(step - 1))}>
            <ChevronLeft aria-hidden="true" /> Back
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="fo-btn fo-btn--primary" onClick={next}>
            Next <ChevronRight aria-hidden="true" />
          </button>
        ) : (
          <>
            <button type="button" className="fo-btn fo-btn--secondary" disabled={busy} onClick={() => void save(false)}>
              {published ? "Save changes" : "Save as draft"}
            </button>
            {!published && (
              <button type="button" className="fo-btn fo-btn--primary" disabled={busy} onClick={() => void save(true)}>
                {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Publish
              </button>
            )}
          </>
        )}
      </footer>
    </section>
  );
}
