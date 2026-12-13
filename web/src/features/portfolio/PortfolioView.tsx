import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Flag,
  GraduationCap,
  Link2,
  Mail,
  MapPin,
  PenSquare,
  Share2,
} from "lucide-react";

import { getToken } from "../../utils/auth";
import { Initials } from "./PortfolioHeader";
import { DifficultyTabs, ProjectCard as SharedProjectCard, cardFromEntry } from "./discovery";
import { portfolioApi, publicFileUrl, type Lean, type PublicView } from "./portfolioApi";

export type ViewMode = "public" | "preview" | "example";

export const ACCENT: Record<string, string> = { navy: "#10243d", slate: "#334155", forest: "#1f5d45", burgundy: "#7a2335" };
const DIFF: Record<string, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced", expert: "Expert" };
const EDU_STATUS: Record<string, string> = { enrolled: "Currently Enrolled", completed: "Completed", graduated: "Graduated", on_hold: "On Hold" };

export function monthLabel(v?: string) {
  if (!v) return "";
  const [y, m] = v.split("-");
  if (!m) return y;
  return new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
}

/* ------------------------------------------------------------------ files */

/** Image/file address: public link for visitors, a short signed link for the owner's preview. */
export function useFileSrc(file: Lean | null | undefined, username: string, mode: ViewMode) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!file?.id) return setSrc("");
    if (mode === "preview") {
      let live = true;
      portfolioApi.fileUrl(file.id).then((r) => live && setSrc(r.url), () => live && setSrc(""));
      return () => {
        live = false;
      };
    }
    setSrc(publicFileUrl(username, file.id));
  }, [file?.id, username, mode]);
  return src;
}

/** Drawn covers used when a project has no cover image (and for the Fockis examples). */
export function CoverArt({ kind = "default", title = "" }: { kind?: string; title?: string }) {
  if (kind === "topology")
    return (
      <svg viewBox="0 0 320 180" className="pf-cover__art" aria-hidden="true">
        <rect width="320" height="180" fill="#f7f8fa" />
        <g stroke="#94a3b8" strokeWidth="2">
          <path d="M160 40v40M160 80L70 130M160 80l-30 50M160 80l30 50M160 80l90 50" />
        </g>
        <rect x="140" y="22" width="40" height="22" rx="4" fill="#10243d" />
        <rect x="136" y="72" width="48" height="16" rx="3" fill="#1d4ed8" />
        {[70, 130, 190, 250].map((x) => (
          <g key={x}>
            <rect x={x - 18} y="128" width="36" height="24" rx="3" fill="#e2e8f0" stroke="#64748b" />
            <rect x={x - 6} y="152" width="12" height="4" fill="#64748b" />
          </g>
        ))}
      </svg>
    );
  if (kind === "firewall" || kind === "traffic" || kind === "code")
    return (
      <svg viewBox="0 0 320 180" className="pf-cover__art" aria-hidden="true">
        <rect width="320" height="180" fill={kind === "traffic" ? "#0f172a" : "#111827"} />
        <rect x="16" y="14" width="288" height="152" rx="6" fill={kind === "traffic" ? "#1e1b4b" : "#1f2937"} />
        {Array.from({ length: 9 }, (_, i) => (
          <rect key={i} x="28" y={26 + i * 15} width={kind === "traffic" ? 60 + ((i * 37) % 200) : 120 + ((i * 53) % 150)} height="6" rx="3" fill={i % 3 === 0 ? "#60a5fa" : i % 3 === 1 ? "#a3a3a3" : kind === "firewall" ? "#c59b42" : "#a78bfa"} opacity="0.8" />
        ))}
      </svg>
    );
  const ini = title.trim().slice(0, 1).toUpperCase() || "P";
  return (
    <svg viewBox="0 0 320 180" className="pf-cover__art" aria-hidden="true">
      <rect width="320" height="180" fill="#f0f2f4" />
      <path d="M0 150 C80 120 160 170 320 130 V180 H0z" fill="#e5e7eb" />
      <text x="160" y="104" textAnchor="middle" fontSize="54" fontFamily="Georgia, serif" fill="#10243d">
        {ini}
      </text>
    </svg>
  );
}

export function ProjectCover({ p, username, mode }: { p: Lean; username: string; mode: ViewMode }) {
  const src = useFileSrc(p.cover, username, mode);
  return <div className="pf-cover">{src ? <img src={src} alt="" loading="lazy" /> : <CoverArt kind={p.coverArt} title={p.title} />}</div>;
}

/* ------------------------------------------------------------------ text */

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="pf-code">
      <button
        type="button"
        className="pf-code__copy"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        aria-label="Copy commands"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
      </button>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function inline(text: string): ReactNode[] {
  // `code` and **bold** only; everything is rendered as text (no HTML).
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i}>{part.slice(1, -1)}</code>
    ) : part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Plain-text documentation: paragraphs, "- " / "1. " lists, ``` code blocks (with Copy). Never HTML. */
export function RichText({ text }: { text?: string }) {
  if (!text) return null;
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(<CodeBlock key={blocks.length} code={code.join("\n")} />);
      continue;
    }
    if (/^\s*[-*] /.test(line) || /^\s*\d+\. /.test(line)) {
      const ordered = /^\s*\d+\. /.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+\. /.test(lines[i]) : /^\s*[-*] /.test(lines[i]))) items.push(lines[i++].replace(/^\s*([-*]|\d+\.) /, ""));
      const L = ordered ? "ol" : "ul";
      blocks.push(
        <L key={blocks.length}>
          {items.map((t, k) => (
            <li key={k}>{inline(t)}</li>
          ))}
        </L>,
      );
      continue;
    }
    if (/^#{2,3} /.test(line)) {
      blocks.push(<h4 key={blocks.length}>{line.replace(/^#+ /, "")}</h4>);
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !lines[i].trim().startsWith("```") && !/^\s*([-*]|\d+\.) /.test(lines[i]) && !/^#{2,3} /.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={blocks.length}>{inline(para.join("\n"))}</p>);
  }
  return <div className="pf-rich">{blocks}</div>;
}

/* ------------------------------------------------------------------ pieces */

export function Avatar({ profile, username, mode, size = 176 }: { profile: Lean; username: string; mode: ViewMode; size?: number }) {
  const src = useFileSrc(profile.photo, username, mode);
  const url = src || profile.accountPhoto || "";
  return url ? <img src={url} alt="" className="pf-photo" style={{ width: size, height: size }} /> : <Initials name={profile.fullName ?? ""} size={size} />;
}

/** The shared Fockis project card for a project in this portfolio (same design as the homepage). */
export function ProjectCard({ p, username, mode, base, profile, views }: { p: Lean; username: string; mode: ViewMode; base: string; profile?: Lean; views?: number }) {
  return <SharedProjectCard card={cardFromEntry(p, username, profile ?? {}, views)} mode={mode} to={`${base}/projects/${p.slug}`} />;
}

/** All projects with the All / Beginner / Intermediate / Advanced / Expert filter. */
export function ProjectsByLevel({ list, username, mode, base, profile, views }: { list: Lean[]; username: string; mode: ViewMode; base: string; profile?: Lean; views?: Record<string, number> }) {
  const [level, setLevel] = useState("");
  const shown = list.filter((x) => !level || x.difficulty === level);
  return (
    <>
      <DifficultyTabs value={level} onChange={setLevel} />
      <div className="pf-cardgrid pf-cardgrid--site">
        {shown.map((x) => (
          <ProjectCard key={x.id} p={x} username={username} mode={mode} base={base} profile={profile} views={views?.[x.id]} />
        ))}
      </div>
      {!shown.length && <p className="pf-muted">No projects at this level.</p>}
    </>
  );
}

function FileButton({ f, username, mode, label }: { f: Lean; username: string; mode: ViewMode; label?: string }) {
  const [msg, setMsg] = useState("");
  if (!f.ready && mode !== "preview") return null;
  const open = async (download: boolean) => {
    if (mode === "preview") {
      try {
        window.open((await portfolioApi.fileUrl(f.id, download)).url, "_blank", "noopener");
      } catch {
        setMsg("Couldn't open the file.");
      }
    } else {
      portfolioApi.track(username, "download");
      window.open(publicFileUrl(username, f.id, download), "_blank", "noopener");
    }
  };
  const pkt = /\.(pkt|pka)$/i.test(f.name);
  return (
    <div className="pf-filebtn">
      <button type="button" className="pf-btn pf-btn--outline" onClick={() => void open(f.download !== false)} disabled={mode === "example"}>
        <Download size={16} aria-hidden="true" /> {label ?? f.name}
      </button>
      {pkt && <span className="pf-muted">Requires Cisco Packet Tracer to open.</span>}
      {mode === "preview" && !f.ready && <span className="pf-tag pf-tag--draft">Only you can see this file until the security check is available</span>}
      {msg && <span className="pf-error">{msg}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ whole portfolio */

const TABS: { key: string; label: string; always?: boolean }[] = [
  { key: "overview", label: "Overview", always: true },
  { key: "projects", label: "Projects", always: true },
  { key: "certificates", label: "Certificates", always: true },
  { key: "skills", label: "Skills", always: true },
  { key: "education", label: "Education", always: true },
  { key: "labs", label: "Labs" },
  { key: "experience", label: "Experience" },
  { key: "internships", label: "Internships" },
  { key: "research", label: "Research" },
  { key: "contact", label: "Contact" },
];

export default function PortfolioView({ view, username, mode, owner, basePath, views }: { view: PublicView; username: string; mode: ViewMode; owner?: boolean; basePath: string; views?: Record<string, number> }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState("overview");
  const [shared, setShared] = useState(false);
  const [report, setReport] = useState(false);
  const c = view.customize;
  const hidden = new Set(c?.hiddenSections ?? []);
  const p = view.profile ?? {};
  const has: Record<string, boolean> = {
    overview: true,
    projects: !hidden.has("projects") && (view.projects.length > 0 || view.featured.length > 0),
    labs: !hidden.has("labs") && view.labs.length > 0,
    certificates: !hidden.has("certificates") && view.certificates.length > 0,
    skills: !hidden.has("skills") && view.skills.length > 0,
    education: !hidden.has("education") && view.education.length > 0,
    experience: !hidden.has("experience") && view.experience.length > 0,
    internships: !hidden.has("internships") && view.internships.length > 0,
    research: !hidden.has("research") && view.research.length > 0,
    contact: !hidden.has("contact") && view.contact?.enabled === true,
  };
  const tabs = TABS.filter((t) => t.always || has[t.key]);
  // The owner chose Featured Projects; otherwise one list of all projects.
  const curated = (c?.featuredProjectIds ?? []).length > 0 && view.featured.length > 0;
  const order: string[] = (c?.sectionOrder ?? []).filter((s: string) => !hidden.has(s));
  const style = useMemo(() => ({ "--pf-accent": ACCENT[c?.accent ?? "navy"] ?? ACCENT.navy }) as CSSProperties, [c?.accent]);

  const go = (key: string) => {
    setTab(key);
    const el = document.getElementById(`pf-sec-${key === "overview" ? "top" : key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const share = async () => {
    const url = `${window.location.origin}/portfolio/${username}`;
    try {
      if (navigator.share) await navigator.share({ title: p.fullName, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        window.setTimeout(() => setShared(false), 1800);
      }
    } catch {
      /* cancelled */
    }
  };

  const contact = () => {
    if (mode !== "public" || !view.contact?.enabled || !view.contact.ownerUserId) return;
    portfolioApi.track(username, "contact");
    const target = `/messages?with=${encodeURIComponent(view.contact.ownerUserId)}`;
    navigate(getToken() ? target : `/login?returnTo=${encodeURIComponent(target)}`);
  };

  const openResume = () => {
    if (!view.resume) return;
    if (mode === "public") portfolioApi.track(username, "resume");
    if (view.resume.mode === "generated") navigate(`${basePath}/resume`);
    else if (view.resume.mode === "file") {
      const f = (view.resume as { file: Lean }).file;
      if (mode === "preview") void portfolioApi.fileUrl(f.id).then((r) => window.open(r.url, "_blank", "noopener"));
      else if (mode === "public") window.open(publicFileUrl(username, f.id), "_blank", "noopener");
    }
  };

  const section = (key: string) => {
    if (!has[key] && key !== "about" && key !== "resume" && key !== "links") return null;
    switch (key) {
      case "projects":
        return (
          <section key={key} id="pf-sec-projects" className="pf-psec">
            <div className="pf-psec__head">
              <h2>{curated ? "Featured Projects" : "Projects"}</h2>
              {view.projects.length + view.labs.length > 3 && (
                <Link to={`${basePath}/projects`} className="pf-link">
                  View All Projects <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
            {curated ? (
              <>
                <div className="pf-cardgrid pf-cardgrid--site">
                  {view.featured.slice(0, 6).map((x) => (
                    <ProjectCard key={x.id} p={x} username={username} mode={mode} base={basePath} profile={p} views={views?.[x.id]} />
                  ))}
                </div>
                {view.projects.length > 0 && (
                  <>
                    <h3 className="pf-psec__sub">All Projects</h3>
                    <ProjectsByLevel list={view.projects} username={username} mode={mode} base={basePath} profile={p} views={views} />
                  </>
                )}
              </>
            ) : (
              <ProjectsByLevel list={view.projects.length ? view.projects : view.featured} username={username} mode={mode} base={basePath} profile={p} views={views} />
            )}
          </section>
        );
      case "labs":
        return (
          <section key={key} id="pf-sec-labs" className="pf-psec">
            <h2>Labs</h2>
            <div className="pf-grid3">
              {view.labs.map((x) => (
                <ProjectCard key={x.id} p={x} username={username} mode={mode} base={basePath} profile={p} views={views?.[x.id]} />
              ))}
            </div>
          </section>
        );
      case "about":
        return p.about ? (
          <section key={key} className="pf-psec">
            <h2>About Me</h2>
            <RichText text={p.about} />
          </section>
        ) : null;
      case "skills": {
        const groups = new Map<string, Lean[]>();
        for (const s of view.skills) groups.set(s.group ?? "technical", [...(groups.get(s.group ?? "technical") ?? []), s]);
        return (
          <section key={key} id="pf-sec-skills" className="pf-psec">
            <h2>Technical Skills</h2>
            <div className="pf-skills">
              {[...groups.entries()].map(([g, list]) => (
                <div key={g}>
                  <h3>{g.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase())}</h3>
                  <ul>
                    {list.map((s) => (
                      <li key={s.id}>
                        {s.name}
                        {s.level && <span className="pf-muted"> · {DIFF[s.level]}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      }
      case "certificates":
        return (
          <section key={key} id="pf-sec-certificates" className="pf-psec">
            <h2>Certificates</h2>
            <ul className="pf-rows">
              {view.certificates.map((x) => (
                <li key={x.id}>
                  <Award size={22} className="pf-gold" aria-hidden="true" />
                  <div>
                    <strong>{x.title}</strong>
                    <span className="pf-muted">
                      {[x.issuer, monthLabel(x.issueDate), x.expirationDate ? `Expires ${monthLabel(x.expirationDate)}` : ""].filter(Boolean).join(" · ")}
                    </span>
                    {x.credentialId && <span className="pf-muted">Credential ID {x.credentialId}</span>}
                    {/* Uploaded certificates are never labelled "verified". */}
                    <span className="pf-tag">Added by owner</span>
                  </div>
                  <div className="pf-rows__end">
                    {x.verificationUrl && (
                      <a href={x.verificationUrl} target="_blank" rel="noopener noreferrer nofollow" className="pf-link">
                        Verify with issuer <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                    {x.file && <FileButton f={x.file} username={username} mode={mode} label="View certificate" />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      case "education":
        return (
          <section key={key} id="pf-sec-education" className="pf-psec">
            <h2>Education</h2>
            <ul className="pf-rows">
              {view.education.map((x) => (
                <li key={x.id}>
                  <GraduationCap size={22} aria-hidden="true" />
                  <div>
                    <strong>{x.school}</strong>
                    <span>{[x.degree, x.program || x.fieldOfStudy].filter(Boolean).join(", ")}</span>
                    <span className="pf-muted">
                      {[EDU_STATUS[x.status], x.graduationDate ? `Graduated ${monthLabel(x.graduationDate)}` : x.expectedGraduation ? `Expected ${monthLabel(x.expectedGraduation)}` : ""].filter(Boolean).join(" · ")}
                    </span>
                    {x.achievements && <RichText text={x.achievements} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      case "experience":
      case "internships": {
        const list = key === "experience" ? view.experience : view.internships;
        return (
          <section key={key} id={`pf-sec-${key}`} className="pf-psec">
            <h2>{key === "experience" ? "Experience" : "Internships"}</h2>
            <ul className="pf-rows">
              {list.map((x) => (
                <li key={x.id}>
                  <Briefcase size={22} aria-hidden="true" />
                  <div>
                    <strong>{x.position}</strong>
                    <span>{[x.organization, x.location].filter(Boolean).join(" · ")}</span>
                    <span className="pf-muted">{[monthLabel(x.startDate), x.current ? "Present" : monthLabel(x.endDate)].filter(Boolean).join(" – ")}</span>
                    <RichText text={x.description} />
                    <RichText text={x.responsibilities} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      }
      case "research":
        return (
          <section key={key} id="pf-sec-research" className="pf-psec">
            <h2>Research &amp; Publications</h2>
            <ul className="pf-rows">
              {view.research.map((x) => (
                <li key={x.id}>
                  <BookOpen size={22} aria-hidden="true" />
                  <div>
                    <strong>{x.title}</strong>
                    <span className="pf-muted">{[x.venue, monthLabel(x.date), x.authors].filter(Boolean).join(" · ")}</span>
                    {x.abstract && <RichText text={x.abstract} />}
                    {x.url && (
                      <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="pf-link">
                        Read <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      case "resume":
        return view.resume ? (
          <section key={key} className="pf-psec">
            <h2>Résumé</h2>
            <button type="button" className="pf-btn pf-btn--outline" onClick={openResume} disabled={mode === "example"}>
              <FileText size={16} aria-hidden="true" /> View Résumé
            </button>
          </section>
        ) : null;
      case "links":
        return p.links?.length ? (
          <section key={key} className="pf-psec">
            <h2>Professional Links</h2>
            <ul className="pf-links">
              {p.links.map((l: Lean) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                    <Link2 size={16} aria-hidden="true" /> {l.label || new URL(l.url).hostname}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      case "contact":
        return (
          <section key={key} id="pf-sec-contact" className="pf-psec pf-contactbox">
            <h2>Contact</h2>
            <p className="pf-muted">Messages go through Fockis Messages. Contact details are never shown on this page.</p>
            <button type="button" className="pf-btn pf-btn--primary" onClick={contact} disabled={mode !== "public"}>
              <Mail size={16} aria-hidden="true" /> Contact Me
            </button>
          </section>
        );
      default:
        return null;
    }
  };

  return (
    <div className={`pf-site pf-site--${c?.font === "classic" ? "classic" : "modern"}`} style={style}>
      <header className="pf-site__top">
        <Link to={mode === "example" ? "/portfolio" : `/portfolio/${username}`} className="pf-logo">
          <img src="/brand/fockis-icon-96.png" alt="" width={28} height={28} />
          <span>Fockis</span>
        </Link>
        <nav className="pf-site__nav" aria-label="Portfolio sections">
          {tabs.slice(0, 5).map((t) => (
            <button key={t.key} type="button" className={tab === t.key ? "is-active" : undefined} onClick={() => go(t.key)}>
              {t.key === "overview" ? "Home" : t.label}
            </button>
          ))}
        </nav>
        <div className="pf-site__actions">
          {owner && mode !== "example" ? (
            <Link className="pf-btn pf-btn--primary pf-btn--sm" to="/portfolio/studio">
              <PenSquare size={15} aria-hidden="true" /> Portfolio Studio
            </Link>
          ) : (
            <button type="button" className="pf-icon-btn" aria-label={shared ? "Link copied" : "Share portfolio"} onClick={() => void share()} disabled={mode === "example"}>
              {shared ? <Check size={19} /> : <Share2 size={19} />}
            </button>
          )}
        </div>
      </header>

      <section className="pf-intro" id="pf-sec-top">
        <Avatar profile={p} username={username} mode={mode} />
        <div className="pf-intro__text">
          <h1>{p.fullName}</h1>
          {p.title && <p className="pf-intro__title">{p.title}</p>}
          <p className="pf-intro__meta">
            {p.school && (
              <span>
                <GraduationCap size={17} aria-hidden="true" /> {p.school}
              </span>
            )}
            {p.location && (
              <span>
                <MapPin size={16} aria-hidden="true" /> {p.location}
              </span>
            )}
          </p>
          {p.bio && <p className="pf-intro__bio">{p.bio}</p>}
          <div className="pf-intro__actions">
            {view.resume && (
              <button type="button" className="pf-btn pf-btn--primary" onClick={openResume} disabled={mode === "example"}>
                <FileText size={16} aria-hidden="true" /> View Résumé
              </button>
            )}
            {view.contact?.enabled && (
              <button type="button" className="pf-btn pf-btn--outline" onClick={contact} disabled={mode !== "public"} title={mode === "preview" ? "Visitors use this to message you" : undefined}>
                <Mail size={16} aria-hidden="true" /> Contact Me
              </button>
            )}
          </div>
        </div>
      </section>

      <nav className="pf-tabs" aria-label="Portfolio sections">
        {tabs.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? "is-active" : undefined} aria-current={tab === t.key ? "true" : undefined} onClick={() => go(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>

      {view.stats && (
        <div className="pf-statrow">
          <div>
            <strong>{view.stats.projects}</strong>
            <span>Projects</span>
          </div>
          <div>
            <strong>{view.stats.certificates}</strong>
            <span>Certificates</span>
          </div>
          <div>
            <strong>{view.stats.skills}</strong>
            <span>Skills</span>
          </div>
          {p.expectedGraduation && (
            <div>
              <strong>{monthLabel(p.expectedGraduation)}</strong>
              <span>Graduation</span>
            </div>
          )}
        </div>
      )}

      <div className="pf-site__body">{order.map((k) => section(k))}</div>

      <footer className="pf-site__foot">
        <span>{p.fullName}</span>
        {(p.links ?? []).slice(0, 4).map((l: Lean) => (
          <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow">
            {l.label || "Link"}
          </a>
        ))}
        {c?.footerText && <span>{c.footerText}</span>}
        <Link to="/policies/privacy">Privacy</Link>
        {mode === "public" && !owner && (
          <button type="button" className="pf-link" onClick={() => setReport(true)}>
            <Flag size={14} aria-hidden="true" /> Report Portfolio
          </button>
        )}
        <span className="pf-muted">Powered by Fockis</span>
      </footer>
      {report && <ReportDialog username={username} onClose={() => setReport(false)} />}
    </div>
  );
}

export function ReportDialog({ username, onClose, projectSlug }: { username: string; onClose: () => void; projectSlug?: string }) {
  const [reason, setReason] = useState("inappropriate");
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "error">("idle");
  return (
    <div className="pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-report-t" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pf-modal__box">
        <h2 id="pf-report-t">{projectSlug ? "Report this project" : "Report this portfolio"}</h2>
        {state === "sent" ? (
          <p>Thanks — Fockis will review it.</p>
        ) : (
          <>
            <label className="pf-field-row">
              <span>Reason</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="impersonation">Pretending to be someone else</option>
                <option value="inappropriate">Inappropriate content</option>
                <option value="copyright">Copied work</option>
                <option value="private_information">Shares private information</option>
                {projectSlug && <option value="misleading_difficulty">Misleading difficulty level</option>}
                <option value="spam">Spam</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="pf-field-row">
              <span>Details (optional)</span>
              <textarea value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} />
            </label>
            {state === "error" && <p className="pf-error">Couldn't send the report. Try again later.</p>}
          </>
        )}
        <div className="pf-actions">
          <button type="button" className="pf-btn pf-btn--outline" onClick={onClose}>
            Close
          </button>
          {state !== "sent" && (
            <button type="button" className="pf-btn pf-btn--primary" onClick={() => portfolioApi.report(username, reason, details, projectSlug).then(() => setState("sent"), () => setState("error"))}>
              Send report
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export { FileButton };
