/**
 * CategoryContent.tsx — "In this category" on Discover (/organizations/discover?category=…):
 * public media, news, upcoming events, live streams and announcements of the
 * selected category, from GET /church/org-home?category=. Media shows only
 * when its organization turned on category distribution; news only when the
 * publisher picked this category.
 */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Megaphone, Newspaper, PlayCircle, Radio } from "lucide-react";

import { getOrgHome, type OrgHomeResponse } from "../api/orgHomeApi";
import { MediaCard, assetUrl, useDate } from "./MediaParts";
import { useOrgHomeText } from "./orgHomeText";
import "../styles/OrganizationsCommunityHome.scss";

export default function CategoryContent({ category }: { category: string }): React.JSX.Element | null {
  const { tx, cat } = useOrgHomeText();
  const fmt = useDate();
  const [data, setData] = useState<OrgHomeResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setFailed(false);
    getOrgHome(category, c.signal)
      .then((r) => !c.signal.aborted && setData(r))
      .catch(() => !c.signal.aborted && setFailed(true));
    return () => c.abort();
  }, [category]);

  if (failed) return null;
  if (!data) return <div className="foh foh--embed"><div className="foh-skel" style={{ height: 140 }} aria-busy="true" /></div>;

  const media = data.media.ok ? data.media.data.items.slice(0, 4) : [];
  const news = data.news.ok ? data.news.data.slice(0, 4) : [];
  const events = data.events.ok ? data.events.data : [];
  const live = data.live.ok ? data.live.data : [];
  const ann = data.announcements.ok ? data.announcements.data : [];
  if (!media.length && !news.length && !events.length && !live.length && !ann.length) return null;

  return (
    <section className="foh foh--embed" aria-label={`${tx("inCategory")}: ${cat(category)}`}>
      <h2 className="foh-embed__title">
        {tx("inCategory")}: {cat(category)}
      </h2>
      <div className="foh-embed__grid">
        {media.length > 0 && (
          <div className="foh-card foh-embed__wide">
            <header className="foh-card__head">
              <PlayCircle className="foh-card__icon" aria-hidden="true" />
              <div className="foh-card__titles">
                <h2>{tx("communityMedia")}</h2>
              </div>
              <Link className="foh-headlink" to={`/organizations/media?category=${encodeURIComponent(category)}`}>
                {tx("exploreAll")}
              </Link>
            </header>
            <div className="foh-mgrid">
              {media.map((m) => (
                <MediaCard key={m.id} m={m} />
              ))}
            </div>
          </div>
        )}
        {news.length > 0 && (
          <div className="foh-card">
            <header className="foh-card__head">
              <Newspaper className="foh-card__icon" aria-hidden="true" />
              <div className="foh-card__titles">
                <h2>{tx("latestNews")}</h2>
              </div>
            </header>
            <ul className="foh-embed__list">
              {news.map((n) => (
                <li key={n.id}>
                  <Link to={n.url}>
                    <strong>{n.headline}</strong>
                    <small>
                      {n.outlet.name}
                      {n.publishedAt ? ` · ${fmt(n.publishedAt)}` : ""}
                    </small>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {events.length > 0 && (
          <div className="foh-card">
            <header className="foh-card__head">
              <CalendarDays className="foh-card__icon" aria-hidden="true" />
              <div className="foh-card__titles">
                <h2>{tx("upcomingEvents")}</h2>
              </div>
            </header>
            <ul className="foh-embed__list">
              {events.map((e) => (
                <li key={e.id}>
                  <Link to={`/events/${encodeURIComponent(e.id)}`}>
                    <strong>{e.title}</strong>
                    <small>
                      {e.organization?.name}
                      {e.startDate ? ` · ${fmt(e.startDate, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: e.timeZone })}` : ""}
                    </small>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {live.length > 0 && (
          <div className="foh-card">
            <header className="foh-card__head">
              <Radio className="foh-card__icon" aria-hidden="true" />
              <div className="foh-card__titles">
                <h2>{tx("liveNow")}</h2>
              </div>
            </header>
            <ul className="foh-embed__list">
              {live.map((l) => (
                <li key={l.id}>
                  <Link to={l.url}>
                    {l.thumbnailUrl && <img src={assetUrl(l.thumbnailUrl) ?? ""} alt="" loading="lazy" />}
                    <strong>● {l.title}</strong>
                    <small>{l.organization?.name}</small>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {ann.length > 0 && (
          <div className="foh-card">
            <header className="foh-card__head">
              <Megaphone className="foh-card__icon" aria-hidden="true" />
              <div className="foh-card__titles">
                <h2>{tx("announcements")}</h2>
              </div>
            </header>
            <ul className="foh-embed__list">
              {ann.map((a) => (
                <li key={a.id}>
                  <Link to={a.url}>
                    <strong>{a.title}</strong>
                    <small>
                      {a.organization?.name}
                      {a.publishedAt ? ` · ${fmt(a.publishedAt)}` : ""}
                    </small>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
