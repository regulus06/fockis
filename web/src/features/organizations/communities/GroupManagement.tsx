/**
 * GroupManagement.tsx
 * -----------------------------------------------------------------------------
 * Administration screen for groups: /organizations/:id/admin/groups
 *
 *   All Groups        table (cards on phones) with search, type / status
 *                     filters, sorting, pagination and every group action
 *   Create Group      compact two-column form + "Why use groups?" panel
 *   Group Categories  the organization's group types (presets for its kind
 *                     of organization + its own), editable by administrators
 *
 * Built on the existing Groups & Communities API (communitiesApi): the same
 * groups, members, meetings, attendance and permissions — nothing duplicated.
 * The older screens (requests, invitations, reports, finances, deleted
 * groups) stay one click away through ?view=… on the same route.
 * Every permission is decided again by the server.
 * -----------------------------------------------------------------------------
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ClipboardCheck,
  Coins,
  Crown,
  Eye,
  FileText,
  ImagePlus,
  LayoutGrid,
  List,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Plus,
  Power,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";

import OrgAppShell from "../ui/OrgAppShell";
import { mediaUrl } from "../api/dashboardApi";
import { ChurchAuthError } from "../api/organizationApi";
import { errorMessage } from "../ui/orgUi";
import { MemberPicker } from "../ministries/MinistryDialogs";
import type { OrgAdminState } from "../hooks/useOrgAdmin";
import { SERVICE_LABELS, STATUS_LABELS, categoryLabel, communitiesApi, type Dashboard, type GroupInput, type GroupSettings, type GroupSummary, type GroupTypeDef, type OrgKind, type PolicyView } from "./communitiesApi";
import { DotsMenu, Empty, GroupIcon, GroupStatus, groupPath, useToast, type MenuItem } from "./GroupParts";
import { GroupPolicyDialog, InviteDialog } from "./GroupDialogs";
import GroupWizard from "./GroupWizard";
import "../ministries/ministries.scss";
import "./groups.scss";
import "./groupManagement.scss";

/* ============================================================================
 * Words that depend on the kind of organization
 * ========================================================================== */

const ADMIN_TITLE: Record<OrgKind, string> = {
  church: "Church Administration",
  faith: "Organization Administration",
  government: "Institution Administration",
  nonprofit: "Nonprofit Administration",
  education: "Education Administration",
  other: "Organization Administration",
};
const ORG_NOUN: Record<OrgKind, string> = {
  church: "church",
  faith: "community",
  government: "institution",
  nonprofit: "organization",
  education: "institution",
  other: "organization",
};
const NAME_HINT: Record<OrgKind, string> = {
  church: "e.g. Tuesday Bible Study",
  faith: "e.g. Youth Study Circle",
  government: "e.g. Northern Region Coordination",
  nonprofit: "e.g. Weekend Volunteer Team",
  education: "e.g. Year 2 Study Group",
  other: "e.g. Events Committee",
};
const PLACE_HINT: Record<OrgKind, string> = {
  church: "e.g. Fellowship Hall",
  faith: "e.g. Community Room",
  government: "e.g. Conference Room B",
  nonprofit: "e.g. Community Center",
  education: "e.g. Library, Room 204",
  other: "e.g. Main Office",
};

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const FREQ: [string, string][] = [
  ["weekly", "Every week"],
  ["biweekly", "Every 2 weeks"],
  ["monthly", "Every month"],
];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DESC_MAX = 500;
const ALL_SERVICES_ON = Object.fromEntries(SERVICE_LABELS.map(([k]) => [k, true])) as GroupSettings["services"];
const NAME_MAX = 120;
const PAGE_SIZES = [10, 25, 50];

type MainTab = "all" | "create" | "categories";
type Sort = "name" | "newest" | "oldest" | "members" | "type";

/** Label of a group's type: its type, else its older category. */
function typeLabelOf(g: Pick<GroupSummary, "typeKey" | "category">, types: GroupTypeDef[]): string {
  const t = g.typeKey ? types.find((x) => x.key === g.typeKey) : null;
  return t?.label ?? categoryLabel(g.category).replace(/ Groups$/, "");
}

/* ============================================================================
 * Page
 * ========================================================================== */

export default function GroupManagement({ organizationId, admin }: { organizationId: string; admin: OrgAdminState }): React.JSX.Element {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const toast = useToast();

  const [data, setData] = useState<Dashboard | null>(null);
  const [policy, setPolicy] = useState<PolicyView | null>(null);
  const [typesInfo, setTypesInfo] = useState<{ kind: OrgKind; types: GroupTypeDef[]; canManage: boolean } | null>(null);
  const [error, setError] = useState<{ text: string; signedOut: boolean } | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  const tab: MainTab = params.get("t") === "create" ? "create" : params.get("t") === "categories" ? "categories" : "all";
  const setTab = (t: MainTab) => {
    const p = new URLSearchParams(params);
    if (t === "all") p.delete("t");
    else p.set("t", t);
    setParams(p);
  };

  useEffect(() => {
    const c = new AbortController();
    setError(null);
    communitiesApi
      .dashboard(organizationId, c.signal)
      .then(setData)
      .catch((err) => !c.signal.aborted && setError({ text: errorMessage(err, "Groups could not be loaded."), signedOut: err instanceof ChurchAuthError }));
    communitiesApi
      .policy(organizationId, c.signal)
      .then(setPolicy)
      .catch(() => undefined);
    communitiesApi
      .groupTypes(organizationId, c.signal)
      .then(setTypesInfo)
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId, tick]);

  const viewer = data?.viewer;
  const kind: OrgKind = typesInfo?.kind ?? data?.orgKind ?? "other";
  const types = typesInfo?.types ?? data?.groupTypes ?? [];
  const org = admin.org;
  const orgExtra = org as unknown as { bannerUrl?: string | null; coverImageUrl?: string | null; logoUrl?: string | null } | null;
  const banner = mediaUrl(orgExtra?.bannerUrl ?? orgExtra?.coverImageUrl ?? null);
  const adminPath = `/organizations/${encodeURIComponent(organizationId)}/admin/groups`;
  const memberPath = `/organizations/${encodeURIComponent(organizationId)}/groups`;

  /* ------------------------------------------------------------ dialogs */
  const [wizard, setWizard] = useState<string | null>(null);
  const [invite, setInvite] = useState<GroupSummary | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);

  const links: { key: string; label: string; icon: LucideIcon; to?: string; onClick?: () => void; badge?: number; show: boolean }[] = [
    { key: "requests", label: "Requests", icon: UsersRound, to: `${adminPath}?view=requests`, badge: data?.counts.requests, show: true },
    { key: "invitations", label: "Invitations", icon: Mail, to: `${adminPath}?view=invitations`, badge: data?.counts.invitations, show: true },
    { key: "reports", label: "Reports", icon: ChartColumn, to: `${adminPath}?view=reports`, show: true },
    { key: "finances", label: "Finances", icon: Coins, to: `${adminPath}?view=finances`, show: true },
    { key: "deleted", label: "Deleted", icon: Trash2, to: `${adminPath}?view=deleted`, show: Boolean(viewer?.isFull) },
    { key: "permissions", label: "Permissions", icon: ShieldCheck, onClick: () => setPolicyOpen(true), show: Boolean(viewer?.canConfigure && policy) },
    { key: "member", label: "Member view", icon: Eye, to: memberPath, show: true },
  ];

  return (
    <OrgAppShell variant="admin" organization={admin.shellOrg} viewer={admin.shellViewer} activeNavTo={adminPath}>
      <div className="gm">
        <p className="gm-eyebrow">{ADMIN_TITLE[kind]}</p>

        {/* Header banner */}
        <section className={"gm-hero" + (banner ? " gm-hero--img" : "")} style={banner ? { ["--gm-hero-img" as string]: `url("${banner}")` } : undefined}>
          <span className="gm-hero__icon" aria-hidden="true">
            <UsersRound />
          </span>
          <div className="gm-hero__text">
            <h1>Group Management</h1>
            {org?.name && <p className="gm-hero__org">{org.name}</p>}
            <p>Create, manage, and organize groups for your {ORG_NOUN[kind]}.</p>
          </div>
          {viewer?.canCreate && (
            <button type="button" className="gm-hero__btn" onClick={() => setTab("create")}>
              <Plus aria-hidden="true" /> Create Group
            </button>
          )}
          <svg className="gm-hero__swoosh" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 118 C 140 110, 270 70, 400 8" fill="none" stroke="#f5c518" strokeWidth="9" strokeLinecap="round" />
          </svg>
        </section>

        {/* Tabs + related screens */}
        <div className="gm-tabsbar">
          <nav className="gm-tabs" role="tablist" aria-label="Group management">
            <TabButton on={tab === "all"} icon={LayoutGrid} label="All Groups" count={data?.counts.all} onClick={() => setTab("all")} />
            {viewer?.canCreate && <TabButton on={tab === "create"} icon={Plus} label="Create Group" onClick={() => setTab("create")} />}
            <TabButton on={tab === "categories"} icon={Tag} label="Group Categories" onClick={() => setTab("categories")} />
          </nav>
          <div className="gm-links" aria-label="More group tools">
            {links
              .filter((l) => l.show)
              .map((l) =>
                l.to ? (
                  <Link key={l.key} to={l.to} className="gm-link">
                    <l.icon aria-hidden="true" /> {l.label}
                    {l.badge ? <b className="gm-badge">{l.badge}</b> : null}
                  </Link>
                ) : (
                  <button key={l.key} type="button" className="gm-link" onClick={l.onClick}>
                    <l.icon aria-hidden="true" /> {l.label}
                  </button>
                ),
              )}
          </div>
        </div>

        {error ? (
          <div className="gm-card">
            <Empty
              icon={UsersRound}
              title={error.signedOut ? "Sign in to continue" : "Groups could not be loaded"}
              text={error.text}
              action={
                error.signedOut ? (
                  <Link className="mn-btn mn-btn--primary" to="/login">
                    Sign in
                  </Link>
                ) : (
                  <button type="button" className="mn-btn mn-btn--outline" onClick={reload}>
                    Try again
                  </button>
                )
              }
            />
          </div>
        ) : (
          <>
            {tab === "create" && viewer?.canCreate && (
              <div className="gm-create">
                <CreateGroupForm
                  organizationId={organizationId}
                  kind={kind}
                  types={types}
                  defaultsPolicy={policy}
                  onCancel={() => setTab("all")}
                  onCreated={(g, note) => {
                    toast.show(note ? "error" : "ok", note ?? `${g.name} was created.`);
                    reload();
                  }}
                />
                <WhyGroups kind={kind} image={banner} />
              </div>
            )}
            {tab === "create" && data && !viewer?.canCreate && (
              <div className="gm-card">
                <Empty icon={ShieldCheck} title="You cannot create groups" text="Ask an administrator of this organization for permission to create groups." />
              </div>
            )}

            {tab === "categories" ? (
              <GroupTypesPanel organizationId={organizationId} info={typesInfo} groups={data?.groups ?? []} onChanged={(t, msg) => {
                setTypesInfo((x) => (x ? { ...x, types: x.types.some((y) => y.key === t.key) ? x.types.map((y) => (y.key === t.key ? t : y)) : [...x.types, t] } : x));
                toast.show("ok", msg);
              }} onError={(m) => toast.show("error", m)} />
            ) : (
              <GroupsTable
                organizationId={organizationId}
                data={data}
                types={types}
                onCreate={viewer?.canCreate ? () => setTab("create") : undefined}
                onEdit={(g) => setWizard(g.id)}
                onInvite={(g) => setInvite(g)}
                onDone={(msg) => {
                  toast.show("ok", msg);
                  reload();
                }}
                onError={(msg) => toast.show("error", msg)}
                navigate={navigate}
              />
            )}
          </>
        )}
      </div>

      {wizard && (
        <GroupWizard
          organizationId={organizationId}
          groupId={wizard}
          defaults={policy?.defaults ?? null}
          canGovern={Boolean(viewer?.canCreate)}
          groupTypes={types}
          onClose={() => setWizard(null)}
          onSaved={() => {
            setWizard(null);
            toast.show("ok", "Group saved.");
            reload();
          }}
        />
      )}
      {invite && (
        <InviteDialog
          organizationId={organizationId}
          groupId={invite.id}
          groupName={invite.name}
          allowEmail={Boolean(viewer?.canCreate)}
          onClose={() => setInvite(null)}
          onDone={(msg) => {
            setInvite(null);
            toast.show("ok", msg);
          }}
        />
      )}
      {policyOpen && policy && (
        <GroupPolicyDialog
          organizationId={organizationId}
          policy={policy}
          onClose={() => setPolicyOpen(false)}
          onDone={() => {
            setPolicyOpen(false);
            toast.show("ok", "Group permissions saved.");
            reload();
          }}
        />
      )}
      {toast.node}
    </OrgAppShell>
  );
}

function TabButton({ on, icon: Icon, label, count, onClick }: { on: boolean; icon: LucideIcon; label: string; count?: number; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={"gm-tab" + (on ? " is-on" : "")} onClick={onClick}>
      <Icon aria-hidden="true" /> {label}
      {count != null && <span className="gm-tab__count">{count}</span>}
    </button>
  );
}

/* ============================================================================
 * Create Group
 * ========================================================================== */

function CreateGroupForm({
  organizationId,
  kind,
  types,
  defaultsPolicy,
  onCancel,
  onCreated,
}: {
  organizationId: string;
  kind: OrgKind;
  types: GroupTypeDef[];
  defaultsPolicy: PolicyView | null;
  onCancel: () => void;
  onCreated: (g: { id: string; name: string }, note?: string) => void;
}) {
  const active = types.filter((t) => t.active);
  const [name, setName] = useState("");
  const [typeKey, setTypeKey] = useState("");
  const [leader, setLeader] = useState<{ id: string; name: string } | null>(null);
  const [freq, setFreq] = useState("weekly");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [location, setLocation] = useState("");
  const [capacity, setCapacity] = useState("");
  const [status, setStatus] = useState<"active" | "inactive">("active");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [approval, setApproval] = useState<"automatic" | "admin">("automatic");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!cover) return setPreview(null);
    const url = URL.createObjectURL(cover);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  const reset = () => {
    setName("");
    setTypeKey("");
    setLeader(null);
    setFreq("weekly");
    setDay("");
    setTime("");
    setLocation("");
    setCapacity("");
    setStatus("active");
    setVisibility("public");
    setApproval("automatic");
    setDescription("");
    setCover(null);
    setErrors({});
  };

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = "Enter a group name (at least 2 characters).";
    if (!typeKey) e.type = "Choose a group type.";
    if (capacity && (!/^\d+$/.test(capacity) || Number(capacity) < 1 || Number(capacity) > 100000)) e.capacity = "Capacity must be a whole number from 1 to 100,000.";
    if (time && !day) e.schedule = "Choose the meeting day.";
    if (description.length > DESC_MAX) e.description = `Keep the description under ${DESC_MAX} characters.`;
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    setFailure(null);
    if (Object.keys(e).length) {
      if (e.name) nameRef.current?.focus();
      return;
    }
    setBusy(true);
    const nonFaith = kind !== "church" && kind !== "faith";
    const input: GroupInput = {
      name: name.trim(),
      typeKey,
      description: description.trim(),
      location: location.trim(),
      capacity: capacity ? Number(capacity) : null,
      status,
      leadership: leader ? [{ membershipId: leader.id, role: "leader" }] : [],
      settings: {
        ...(defaultsPolicy?.defaults ?? {}),
        visibility,
        requireApproval: approval === "admin",
        approver: approval === "admin" ? "church" : "leaders",
        meeting: { frequency: day ? (freq as "weekly") : "", day, startTime: time, endTime: "", location: location.trim(), mode: "in_person" },
        // Faith-specific tools stay off for other organizations.
        ...(nonFaith ? { services: { ...(defaultsPolicy?.defaults.services ?? ALL_SERVICES_ON), bibleStudy: false, prayer: false } } : {}),
      },
    };
    try {
      const g = await communitiesApi.create(organizationId, input);
      let note: string | undefined;
      if (cover) {
        try {
          const up = await communitiesApi.uploadFile(organizationId, g.id, cover);
          await communitiesApi.update(organizationId, g.id, { photoUrl: up.fileUrl });
        } catch (err) {
          note = `${g.name} was created, but the image could not be uploaded: ${errorMessage(err, "try again from Edit Group")}.`;
        }
      }
      reset();
      onCreated(g, note);
    } catch (err) {
      setFailure(errorMessage(err, "The group could not be created. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gm-card gm-form" onSubmit={submit} noValidate aria-busy={busy}>
      <header className="gm-form__head">
        <span className="gm-form__icon" aria-hidden="true">
          <UsersRound />
        </span>
        <div>
          <h2>Create New Group</h2>
          <p>Add a new group and set its details, schedule, and location.</p>
        </div>
      </header>

      {failure && (
        <div className="gm-alert" role="alert">
          {failure}
        </div>
      )}

      <div className="gm-grid">
        <FormField label="Group Name" required error={errors.name} counter={`${name.length} / ${NAME_MAX}`} id="gm-name">
          <span className="gm-input">
            <UserRound aria-hidden="true" />
            <input id="gm-name" ref={nameRef} value={name} maxLength={NAME_MAX} placeholder={NAME_HINT[kind]} aria-invalid={Boolean(errors.name)} onChange={(e) => setName(e.target.value)} />
          </span>
        </FormField>

        <FormField label="Group Type" required error={errors.type} id="gm-type">
          <span className="gm-input">
            <UsersRound aria-hidden="true" />
            <select id="gm-type" value={typeKey} aria-invalid={Boolean(errors.type)} onChange={(e) => setTypeKey(e.target.value)}>
              <option value="">{active.length ? "Choose a type" : "No group types available"}</option>
              {active.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </span>
        </FormField>

        <FormField label="Group Leader" id="gm-leader" hint="An active member of your organization. They join the group as its leader.">
          <MemberPicker organizationId={organizationId} value={leader} onChange={setLeader} placeholder="Search members…" />
        </FormField>

        <FormField label="Meeting Schedule" error={errors.schedule} id="gm-day">
          <span className="gm-row3">
            <span className="gm-input">
              <CalendarDays aria-hidden="true" />
              <select id="gm-day" value={day} aria-label="Meeting day" onChange={(e) => setDay(e.target.value)}>
                <option value="">Day</option>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </span>
            <span className="gm-input">
              <CalendarClock aria-hidden="true" />
              <input type="time" value={time} aria-label="Meeting time" onChange={(e) => setTime(e.target.value)} />
            </span>
            <span className="gm-input gm-input--plain">
              <select value={freq} aria-label="How often" onChange={(e) => setFreq(e.target.value)} disabled={!day}>
                {FREQ.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </span>
          </span>
        </FormField>

        <FormField label="Location" id="gm-loc">
          <span className="gm-input">
            <MapPin aria-hidden="true" />
            <input id="gm-loc" value={location} maxLength={300} placeholder={PLACE_HINT[kind]} onChange={(e) => setLocation(e.target.value)} />
          </span>
        </FormField>

        <FormField label="Capacity" error={errors.capacity} id="gm-cap" hint="Optional — leave empty for no limit.">
          <span className="gm-input">
            <UsersRound aria-hidden="true" />
            <input id="gm-cap" type="number" inputMode="numeric" min={1} max={100000} step={1} value={capacity} placeholder="e.g. 20" aria-invalid={Boolean(errors.capacity)} onChange={(e) => setCapacity(e.target.value)} />
          </span>
        </FormField>

        <FormField label="Status" id="gm-status">
          <Segmented
            id="gm-status"
            value={status}
            onChange={(v) => setStatus(v as "active" | "inactive")}
            options={[
              ["active", "Active"],
              ["inactive", "Inactive"],
            ]}
          />
        </FormField>

        <FormField label="Visibility" id="gm-vis">
          <Segmented
            id="gm-vis"
            value={visibility}
            onChange={(v) => setVisibility(v as "public" | "private")}
            options={[
              ["public", "Public"],
              ["private", "Private"],
            ]}
          />
        </FormField>

        <FormField label="Membership Approval" id="gm-appr" wide>
          <Segmented
            id="gm-appr"
            value={approval}
            onChange={(v) => setApproval(v as "automatic" | "admin")}
            options={[
              ["automatic", "Automatic — people join right away"],
              ["admin", "Admin Approval — requests are reviewed"],
            ]}
          />
        </FormField>

        <FormField label="Description" error={errors.description} counter={`${description.length} / ${DESC_MAX}`} id="gm-desc" wide>
          <span className="gm-input gm-input--area">
            <FileText aria-hidden="true" />
            <textarea
              id="gm-desc"
              rows={4}
              maxLength={DESC_MAX}
              value={description}
              placeholder="Describe this group (purpose, activities, who can join, etc.)"
              onChange={(e) => setDescription(e.target.value)}
            />
          </span>
        </FormField>

        <FormField label="Group Image or Cover" id="gm-cover" wide hint="Optional · JPG, PNG or WebP, up to 10 MB.">
          <div className="gm-cover">
            {preview ? <img src={preview} alt="Selected cover" /> : <span className="gm-cover__empty" aria-hidden="true"><ImagePlus /></span>}
            <input
              ref={fileRef}
              id="gm-cover"
              type="file"
              hidden
              accept={IMAGE_TYPES.join(",")}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (!f) return;
                if (!IMAGE_TYPES.includes(f.type)) return setFailure("Choose a JPG, PNG or WebP image.");
                if (f.size > 10 * 1024 * 1024) return setFailure("Images can be up to 10 MB.");
                setFailure(null);
                setCover(f);
              }}
            />
            <button type="button" className="mn-btn mn-btn--outline mn-btn--sm" onClick={() => fileRef.current?.click()}>
              <ImagePlus aria-hidden="true" /> {cover ? "Replace image" : "Choose image"}
            </button>
            {cover && (
              <button type="button" className="mn-btn mn-btn--ghost mn-btn--sm" onClick={() => setCover(null)}>
                <X aria-hidden="true" /> Remove
              </button>
            )}
          </div>
        </FormField>
      </div>

      <footer className="gm-form__foot">
        <button type="button" className="gm-btn gm-btn--outline" onClick={() => (reset(), onCancel())} disabled={busy}>
          <X aria-hidden="true" /> Cancel
        </button>
        <button type="submit" className="gm-btn gm-btn--primary" disabled={busy}>
          {busy ? <Loader2 className="mn-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} {busy ? "Creating…" : "Create Group"}
        </button>
      </footer>
    </form>
  );
}

function FormField({ label, required, error, counter, hint, id, wide, children }: { label: string; required?: boolean; error?: string; counter?: string; hint?: string; id: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={"gm-field" + (wide ? " gm-field--wide" : "") + (error ? " has-error" : "")}>
      <label className="gm-field__label" htmlFor={id}>
        {label}
        {required && <span className="gm-req" aria-hidden="true"> *</span>}
        {counter && <span className="gm-field__count">{counter}</span>}
      </label>
      {children}
      {error ? (
        <span className="gm-field__error" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="gm-field__hint">{hint}</span>
      )}
    </div>
  );
}

function Segmented({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="gm-seg" role="radiogroup" id={id}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? "is-on" : ""} onClick={() => onChange(k)}>
          {value === k && <Check aria-hidden="true" />} {l}
        </button>
      ))}
    </div>
  );
}

function WhyGroups({ kind, image }: { kind: OrgKind; image: string | null }) {
  const points = [
    "Organize your " + (kind === "church" ? "members" : kind === "education" ? "students and staff" : "people") + " into focused groups",
    "Schedule regular meetings",
    "Manage locations and capacity",
    "Share updates and resources",
    "Track attendance and participation",
  ];
  return (
    <aside className="gm-why">
      {image && <img className="gm-why__img" src={image} alt="" />}
      <details className="gm-why__box" open>
        <summary>
          <span className="gm-why__icon" aria-hidden="true">
            <UsersRound />
          </span>
          <b>Why Use Groups?</b>
        </summary>
        <ul>
          {points.map((p) => (
            <li key={p}>
              <Check aria-hidden="true" /> {p}
            </li>
          ))}
        </ul>
      </details>
    </aside>
  );
}

/* ============================================================================
 * All Groups
 * ========================================================================== */

function GroupsTable({
  organizationId,
  data,
  types,
  onCreate,
  onEdit,
  onInvite,
  onDone,
  onError,
  navigate,
}: {
  organizationId: string;
  data: Dashboard | null;
  types: GroupTypeDef[];
  onCreate?: () => void;
  onEdit: (g: GroupSummary) => void;
  onInvite: (g: GroupSummary) => void;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("current");
  const [sort, setSort] = useState<Sort>("name");
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [layout, setLayout] = useState<"table" | "cards">(() => {
    try {
      return window.localStorage.getItem("gm-layout") === "cards" ? "cards" : "table";
    } catch {
      return "table";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("gm-layout", layout);
    } catch {
      /* storage unavailable */
    }
  }, [layout]);
  useEffect(() => setPage(1), [search, type, status, sort, size]);

  const viewer = data?.viewer;
  const usedTypes = useMemo(() => {
    const keys = new Set((data?.groups ?? []).map((g) => g.typeKey).filter(Boolean));
    return types.filter((t) => t.active || keys.has(t.key));
  }, [data, types]);

  const filtered = useMemo(() => {
    let list = data?.groups ?? [];
    if (status === "current") list = list.filter((g) => g.status !== "archived");
    else if (status !== "all") list = list.filter((g) => g.status === status);
    if (type === "none") list = list.filter((g) => !g.typeKey);
    else if (type !== "all") list = list.filter((g) => g.typeKey === type);
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((g) => `${g.name} ${g.description} ${typeLabelOf(g, types)} ${g.leaders.join(" ")} ${g.location}`.toLowerCase().includes(q));
    const t = (s: string | null) => (s ? new Date(s).getTime() : 0);
    const by: Record<Sort, (a: GroupSummary, b: GroupSummary) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      newest: (a, b) => t(b.createdAt) - t(a.createdAt),
      oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
      members: (a, b) => b.memberCount - a.memberCount,
      type: (a, b) => typeLabelOf(a, types).localeCompare(typeLabelOf(b, types)) || a.name.localeCompare(b.name),
    };
    return [...list].sort(by[sort]);
  }, [data, status, type, search, sort, types]);

  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * size, current * size);
  const live = (data?.groups ?? []).filter((g) => g.status !== "archived").length;

  async function run(id: string, fn: () => Promise<unknown>, ok: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      await fn();
      onDone(ok);
    } catch (err) {
      onError(errorMessage(err, "That did not work. Please try again."));
    } finally {
      setBusyId(null);
    }
  }

  function menuFor(g: GroupSummary): MenuItem[] {
    const open = (tab?: string) => navigate(groupPath(organizationId, g.id, tab));
    const items: MenuItem[] = [{ label: "View group", icon: Eye, onSelect: () => open() }];
    const archived = g.status === "archived";
    if (g.canManage && !archived) {
      items.push({ label: "Edit group", icon: Pencil, onSelect: () => onEdit(g) });
      items.push({ label: "Manage members", icon: UsersRound, onSelect: () => open("members") });
      items.push({ label: "Assign group leader", icon: Crown, onSelect: () => open("leadership") });
      items.push({ label: "Schedule meeting", icon: CalendarClock, onSelect: () => open("meetings") });
      items.push({ label: "Manage attendance", icon: ClipboardCheck, onSelect: () => open("attendance") });
      items.push({ label: "Invite members", icon: Mail, onSelect: () => onInvite(g) });
    }
    if (viewer?.canCreate) {
      if (!archived && (g.status === "active" || g.status === "inactive"))
        items.push({
          label: g.status === "active" ? "Deactivate" : "Activate",
          icon: Power,
          divider: true,
          onSelect: () =>
            run(g.id, () => communitiesApi.update(organizationId, g.id, { status: g.status === "active" ? "inactive" : "active" }), g.status === "active" ? `${g.name} is now inactive.` : `${g.name} is active again.`),
        });
      if (archived) items.push({ label: "Restore", icon: ArchiveRestore, onSelect: () => run(g.id, () => communitiesApi.archive(organizationId, g.id, true), `${g.name} was restored.`) });
      else
        items.push({
          label: "Archive",
          icon: Archive,
          onSelect: () => window.confirm(`Archive ${g.name}? Members and history are kept, and you can restore it later.`) && run(g.id, () => communitiesApi.archive(organizationId, g.id), `${g.name} was archived.`),
        });
    }
    if (viewer?.isFull)
      items.push({
        label: "Delete",
        icon: Trash2,
        danger: true,
        onSelect: () =>
          window.confirm(`Delete ${g.name}? It disappears for everyone. It can be restored from Deleted groups.`) && run(g.id, () => communitiesApi.softDelete(organizationId, g.id), `${g.name} was deleted.`),
      });
    return items;
  }

  const schedule = (g: GroupSummary) => g.meetingSchedule || "—";
  const members = (g: GroupSummary) => (g.capacity ? `${g.memberCount} / ${g.capacity}` : String(g.memberCount));
  const leader = (g: GroupSummary) => g.leaders[0] ?? "Not assigned";

  return (
    <section className="gm-card gm-list" aria-labelledby="gm-all-title">
      <header className="gm-list__head">
        <span className="gm-form__icon" aria-hidden="true">
          <UsersRound />
        </span>
        <div>
          <h2 id="gm-all-title">All Groups</h2>
          <p>
            {data ? `${live} group${live === 1 ? "" : "s"}` : "Loading…"}
            {data && filtered.length !== live && status === "current" ? ` · ${filtered.length} shown` : ""}
          </p>
        </div>
        <div className="gm-list__tools">
          <label className="gm-search">
            <Search aria-hidden="true" />
            <input type="search" placeholder="Search groups…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search groups" />
          </label>
          <button type="button" className={"gm-iconbtn gm-filtertoggle" + (filtersOpen ? " is-on" : "")} aria-expanded={filtersOpen} aria-controls="gm-filters" onClick={() => setFiltersOpen((v) => !v)}>
            <SlidersHorizontal aria-hidden="true" /> <span>Filters</span>
          </button>
          <div className="gm-layout" role="group" aria-label="Layout">
            <button type="button" className={layout === "table" ? "is-on" : ""} aria-pressed={layout === "table"} onClick={() => setLayout("table")} title="Table">
              <List aria-hidden="true" />
            </button>
            <button type="button" className={layout === "cards" ? "is-on" : ""} aria-pressed={layout === "cards"} onClick={() => setLayout("cards")} title="Cards">
              <LayoutGrid aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div id="gm-filters" className={"gm-filters" + (filtersOpen ? " is-open" : "")}>
        <label>
          <span>Type</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            {usedTypes.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
                {t.active ? "" : " (inactive type)"}
              </option>
            ))}
            {(data?.groups ?? []).some((g) => !g.typeKey) && <option value="none">No type yet</option>}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="current">Active &amp; inactive</option>
            <option value="active">{STATUS_LABELS.active}</option>
            <option value="inactive">{STATUS_LABELS.inactive}</option>
            <option value="draft">{STATUS_LABELS.draft}</option>
            <option value="pending_approval">{STATUS_LABELS.pending_approval}</option>
            <option value="archived">{STATUS_LABELS.archived}</option>
            <option value="all">All</option>
          </select>
        </label>
        <label>
          <span>Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="name">Name (A–Z)</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="members">Most members</option>
            <option value="type">Type</option>
          </select>
        </label>
      </div>

      {!data ? (
        <div className="gm-loading" aria-live="polite">
          <Loader2 className="mn-spin" aria-hidden="true" /> Loading groups…
        </div>
      ) : (data.groups ?? []).length === 0 ? (
        <div className="gm-empty">
          <UsersRound aria-hidden="true" />
          <h3>No groups yet</h3>
          <p>Create your first group to get started.</p>
          {onCreate && (
            <button type="button" className="gm-btn gm-btn--outline" onClick={onCreate}>
              <Plus aria-hidden="true" /> Create Group
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="gm-empty">
          <Search aria-hidden="true" />
          <h3>No groups match</h3>
          <p>Try another search or filter.</p>
        </div>
      ) : (
        <>
          <div className={"gm-tablewrap" + (layout === "cards" ? " is-hidden" : "")}>
            <table className="gm-table">
              <thead>
                <tr>
                  <th scope="col">Group Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Leader</th>
                  <th scope="col">Schedule</th>
                  <th scope="col">Location</th>
                  <th scope="col">Members</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((g) => (
                  <tr key={g.id} className={busyId === g.id ? "is-busy" : ""}>
                    <td>
                      <Link to={groupPath(organizationId, g.id)} className="gm-name">
                        <GroupThumb g={g} />
                        <span>
                          <b>{g.name}</b>
                          {g.description && <small>{g.description}</small>}
                        </span>
                      </Link>
                    </td>
                    <td>{typeLabelOf(g, types)}</td>
                    <td>{leader(g)}</td>
                    <td>{schedule(g)}</td>
                    <td>{g.location || "—"}</td>
                    <td>{members(g)}</td>
                    <td>
                      <GroupStatus status={g.status} />
                    </td>
                    <td>
                      <DotsMenu items={menuFor(g)} label={`Actions for ${g.name}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className={"gm-cards" + (layout === "cards" ? " is-forced" : "")}>
            {shown.map((g) => (
              <li key={g.id} className={"gm-gcard" + (busyId === g.id ? " is-busy" : "")}>
                <div className="gm-gcard__top">
                  <GroupThumb g={g} big />
                  <div className="gm-gcard__title">
                    <Link to={groupPath(organizationId, g.id)}>
                      <b>{g.name}</b>
                    </Link>
                    <span>{typeLabelOf(g, types)}</span>
                  </div>
                  <DotsMenu items={menuFor(g)} label={`Actions for ${g.name}`} />
                </div>
                <dl>
                  <div>
                    <dt>
                      <UserRound aria-hidden="true" /> Leader
                    </dt>
                    <dd>{leader(g)}</dd>
                  </div>
                  <div>
                    <dt>
                      <CalendarDays aria-hidden="true" /> Schedule
                    </dt>
                    <dd>{schedule(g)}</dd>
                  </div>
                  <div>
                    <dt>
                      <MapPin aria-hidden="true" /> Location
                    </dt>
                    <dd>{g.location || "—"}</dd>
                  </div>
                  <div>
                    <dt>
                      <UsersRound aria-hidden="true" /> Members
                    </dt>
                    <dd>{members(g)}</dd>
                  </div>
                </dl>
                <div className="gm-gcard__foot">
                  <GroupStatus status={g.status} />
                  <Link className="mn-btn mn-btn--outline mn-btn--sm" to={groupPath(organizationId, g.id)}>
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>

          <footer className="gm-pager">
            <label>
              Show
              <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Groups per page">
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {(current - 1) * size + 1}–{Math.min(current * size, filtered.length)} of {filtered.length}
            </span>
            <div className="gm-pager__btns">
              <button type="button" className="gm-iconbtn" disabled={current <= 1} onClick={() => setPage(current - 1)}>
                Previous
              </button>
              <span>
                Page {current} of {pages}
              </span>
              <button type="button" className="gm-iconbtn" disabled={current >= pages} onClick={() => setPage(current + 1)}>
                Next
              </button>
            </div>
          </footer>
        </>
      )}
    </section>
  );
}

function GroupThumb({ g, big = false }: { g: GroupSummary; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = mediaUrl(g.photoUrl ?? null);
  if (src && !broken)
    return (
      <span className={"gm-thumb" + (big ? " gm-thumb--big" : "")}>
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
      </span>
    );
  return <GroupIcon category={g.category} logoUrl={g.logoUrl} size={big ? 48 : 38} />;
}

/* ============================================================================
 * Group Categories (types)
 * ========================================================================== */

function GroupTypesPanel({
  organizationId,
  info,
  groups,
  onChanged,
  onError,
}: {
  organizationId: string;
  info: { kind: OrgKind; types: GroupTypeDef[]; canManage: boolean } | null;
  groups: GroupSummary[];
  onChanged: (t: GroupTypeDef, msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<{ key: string; label: string; description: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of groups) if (g.typeKey && g.status !== "archived") m.set(g.typeKey, (m.get(g.typeKey) ?? 0) + 1);
    return m;
  }, [groups]);

  if (!info)
    return (
      <section className="gm-card">
        <div className="gm-loading">
          <Loader2 className="mn-spin" aria-hidden="true" /> Loading group categories…
        </div>
      </section>
    );

  async function save(key: string | null, input: { label?: string; description?: string; active?: boolean }, ok: string) {
    if (busy) return;
    setBusy(key ?? "new");
    setFormError(null);
    try {
      const t = key ? await communitiesApi.updateGroupType(organizationId, key, input) : await communitiesApi.createGroupType(organizationId, { label: input.label ?? "", description: input.description });
      onChanged(t, ok);
      if (!key) {
        setLabel("");
        setDescription("");
      }
      setEditing(null);
    } catch (err) {
      const m = errorMessage(err, "The group category could not be saved.");
      if (key) onError(m);
      else setFormError(m);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="gm-card gm-types" aria-labelledby="gm-types-title">
      <header className="gm-list__head">
        <span className="gm-form__icon" aria-hidden="true">
          <Tag />
        </span>
        <div>
          <h2 id="gm-types-title">Group Categories</h2>
          <p>The types people choose when they create a group. Deactivated types stay on the groups that use them.</p>
        </div>
      </header>

      {info.canManage && (
        <form
          className="gm-types__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (label.trim().length < 2) return setFormError("Enter a name (at least 2 characters).");
            void save(null, { label: label.trim(), description: description.trim() }, `"${label.trim()}" was added.`);
          }}
        >
          <label className="gm-field">
            <span className="gm-field__label">New category</span>
            <span className="gm-input">
              <Tag aria-hidden="true" />
              <input value={label} maxLength={60} placeholder="e.g. Finance Committee" onChange={(e) => setLabel(e.target.value)} />
            </span>
          </label>
          <label className="gm-field">
            <span className="gm-field__label">Description (optional)</span>
            <span className="gm-input gm-input--plain">
              <input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
            </span>
          </label>
          <button type="submit" className="gm-btn gm-btn--primary" disabled={busy === "new"}>
            {busy === "new" ? <Loader2 className="mn-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} Add
          </button>
          {formError && (
            <span className="gm-field__error gm-types__err" role="alert">
              {formError}
            </span>
          )}
        </form>
      )}

      <ul className="gm-types__list">
        {info.types.map((t) => (
          <li key={t.key} className={t.active ? "" : "is-off"}>
            {editing?.key === t.key ? (
              <form
                className="gm-types__edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editing.label.trim().length < 2) return onError("Enter a name (at least 2 characters).");
                  void save(t.key, { label: editing.label.trim(), description: editing.description.trim() }, "Category saved.");
                }}
              >
                <input aria-label="Name" value={editing.label} maxLength={60} onChange={(e) => setEditing({ ...editing, label: e.target.value })} />
                <input aria-label="Description" value={editing.description} maxLength={200} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
                <button type="submit" className="gm-btn gm-btn--primary gm-btn--sm" disabled={busy === t.key}>
                  Save
                </button>
                <button type="button" className="gm-btn gm-btn--outline gm-btn--sm" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <div className="gm-types__main">
                  <b>{t.label}</b>
                  {t.description && <small>{t.description}</small>}
                </div>
                <span className="gm-types__meta">
                  {counts.get(t.key) ?? 0} group{(counts.get(t.key) ?? 0) === 1 ? "" : "s"}
                </span>
                <span className={"gm-chip" + (t.custom ? " gm-chip--custom" : "")}>{t.custom ? "Custom" : "Standard"}</span>
                <span className={"mn-pill mn-pill--" + (t.active ? "active" : "inactive")}>{t.active ? "Active" : "Inactive"}</span>
                {info.canManage && (
                  <span className="gm-types__actions">
                    <button type="button" className="gm-iconbtn" onClick={() => setEditing({ key: t.key, label: t.label, description: t.description })} aria-label={`Edit ${t.label}`}>
                      <Pencil aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="gm-iconbtn"
                      disabled={busy === t.key}
                      onClick={() => void save(t.key, { active: !t.active }, t.active ? `"${t.label}" was deactivated.` : `"${t.label}" is active again.`)}
                    >
                      <Power aria-hidden="true" /> {t.active ? "Deactivate" : "Activate"}
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {!info.canManage && <p className="gm-note">Only organization administrators can change group categories.</p>}
    </section>
  );
}
