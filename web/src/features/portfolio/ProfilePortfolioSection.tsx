import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, Folder } from "lucide-react";

import { ProjectCard } from "./discovery";
import { portfolioApi, type PortfolioCardData, type ProjectCardData } from "./portfolioApi";
import "./Portfolio.scss";

/**
 * Portfolio section on a Fockis profile. The API returns it only for a
 * published, public portfolio whose owner chose to show it (never teens,
 * never private or unlisted projects); otherwise nothing is rendered.
 */
export default function ProfilePortfolioSection({ userId }: { userId: string | null | undefined }) {
  const [data, setData] = useState<(PortfolioCardData & { projectCards: ProjectCardData[] }) | null>(null);
  useEffect(() => {
    setData(null);
    if (!userId) return;
    let live = true;
    portfolioApi.byUser(userId).then(
      (r) => live && setData(r.portfolio),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [userId]);
  if (!data) return null;
  return (
    <section className="pf-profilesec" aria-labelledby="pf-profilesec-t">
      <div className="pf-profilesec__head">
        <div>
          <h2 id="pf-profilesec-t">Portfolio</h2>
          {data.title && <p>{data.title}</p>}
          <p className="pf-pfcard__meta">
            {data.school && (
              <>
                <Building2 size={15} aria-hidden="true" /> {data.school} ·{" "}
              </>
            )}
            <Folder size={15} aria-hidden="true" /> {data.projects === 1 ? "1 public project" : `${data.projects} public projects`}
          </p>
        </div>
        <Link to={`/portfolio/${data.username}`} className="pf-btn pf-btn--gold pf-btn--sm">
          View Full Portfolio <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {data.skills.length > 0 && (
        <ul className="pf-card__tools" aria-label="Skills">
          {data.skills.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
      {data.projectCards.length > 0 && (
        <div className="pf-cardgrid">
          {data.projectCards.map((c) => (
            <ProjectCard key={c.id} card={c} />
          ))}
        </div>
      )}
    </section>
  );
}
