import { useEffect, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { PROJECTS } from '../content';
import type { ProjectInfo } from '../content';

/* Project cards: spotlight follows the pointer (was js/main.js). */
function spotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

/* Shape of one item from GET /api/projects (scripts/projects_service/models.py, ProjectOut).
   Only the fields the card uses are typed here. */
interface ApiAIContributor {
  name: string;
  role: string;
}
interface ApiProject {
  slug: string;
  title: string;
  description: string;
  url: string;
  accent_color: string;
  type?: { label: string } | null;
  effective_icon_url?: string | null;
  icon_url?: string | null;
  built_with?: string | null;
  ai_contributors?: ApiAIContributor[];
}

/* One card, already resolved to what the page renders. */
interface CardModel {
  key: string;
  name: string;
  color: string;
  image: string | null;
  description: string;
  href: string;
  linkLabel: string;
  tag: string | null;
  builtWith: string | null;
  aiContributors: ApiAIContributor[];
}

const API_TIMEOUT_MS = 4000;

/* The static list in content.ts, as cards. Used first (no layout shift) and as the
   fallback when the API is unreachable, unconfigured or empty. */
function staticCards(): CardModel[] {
  return PROJECTS.map((p: ProjectInfo) => ({
    key: p.name,
    name: p.name,
    color: p.color,
    image: p.image,
    description: p.description,
    href: p.href,
    linkLabel: p.linkLabel,
    tag: 'Desktop App',
    builtWith: 'Claude Code',
    aiContributors: [],
  }));
}

/* Matches an API project to a static entry by title, so a known project keeps its
   curated link (projects/<Name>/index.html). Unknown projects use the API url. */
function fromApi(p: ApiProject): CardModel {
  const known = PROJECTS.find((s) => s.name.toLowerCase() === p.title.trim().toLowerCase());
  const image = p.effective_icon_url || p.icon_url || known?.image || null;
  return {
    key: p.slug,
    name: p.title || p.slug,
    color: p.accent_color || known?.color || '#6ea8ff',
    image,
    description: p.description || known?.description || '',
    href: known?.href ?? p.url,
    linkLabel: known?.linkLabel ?? `Open ${p.title || p.slug}`,
    tag: p.type?.label || 'Desktop App',
    builtWith: p.built_with || null,
    aiContributors: Array.isArray(p.ai_contributors) ? p.ai_contributors : [],
  };
}

/* Fetches the project list from the same origin (Pages Function in production,
   Vite proxy in dev). No key or secret is sent from the client. Returns null when
   the API fails or has no items, so the caller keeps the static list. */
async function fetchProjects(signal: AbortSignal): Promise<CardModel[] | null> {
  try {
    const res = await fetch('/api/projects', { headers: { Accept: 'application/json' }, signal });
    if (!res.ok) return null;
    const items: unknown = await res.json();
    if (!Array.isArray(items) || items.length === 0) return null;
    return (items as ApiProject[]).filter((p) => p && p.title).map(fromApi);
  } catch {
    return null;
  }
}

export default function Projects() {
  const [cards, setCards] = useState<CardModel[]>(() => staticCards());

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    fetchProjects(controller.signal).then((apiCards) => {
      window.clearTimeout(timer);
      if (apiCards) setCards(apiCards);
    });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return (
    <section id="projects" className="projects container">
      <div className="section-heading">
        <h2>Projects</h2>
        <p>A growing collection of applications built under the RobinLab name.</p>
      </div>

      <div className="project-grid">
        {cards.map((p) => (
          <article
            key={p.key}
            className="project-card"
            style={{ '--c': p.color } as CSSProperties}
            onPointerMove={spotlight}
          >
            {p.image && (
              <img loading="lazy" decoding="async" src={p.image.startsWith('http') ? p.image : `/${p.image.replace(/^\/+/, '')}`} alt="" className="project-watermark" />
            )}
            {p.tag && (
              <div className="project-card-top">
                <span className="project-tag">
                  <span className="ic ic-monitor icon icon-sm" aria-hidden="true" />
                  {p.tag}
                </span>
              </div>
            )}
            <h3 className="project-title">
              {p.image && (
                <span className="project-logo">
                  <img loading="lazy" decoding="async" src={p.image.startsWith('http') ? p.image : `/${p.image.replace(/^\/+/, '')}`} alt="" className="project-logo-img" />
                </span>
              )}
              {p.name}
            </h3>
            {p.description && <p className="project-desc">{p.description}</p>}
            {p.builtWith && (
              <span className="claude-badge">
                <img loading="lazy" decoding="async" className="icon icon-sm" src="/assets/claude/claude-64.png" alt="" />
                Built with {p.builtWith}
              </span>
            )}
            {p.aiContributors.length > 0 && (
              <div className="project-ai-contributors">
                <span className="ai-contributors-label">AI Contributors</span>
                <div className="ai-contributors-list">
                  {p.aiContributors.map((ai) => (
                    <span key={ai.name} className="ai-contributor-item" title={`${ai.name} — ${ai.role}`}>
                      <span className="ai-contributor-name">{ai.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <a href={p.href} className="project-link" target="_blank" rel="noopener">
              {p.linkLabel}
              <span className="ic ic-arrow-right icon icon-sm" aria-hidden="true" />
            </a>
          </article>
        ))}

        <article className="project-card project-card-placeholder">
          <div className="project-card-top">
            <span className="project-tag project-tag-muted">
              <span className="ic ic-clock icon icon-sm" aria-hidden="true" />
              Upcoming
            </span>
          </div>
          <h3 className="project-title">
            <span className="project-logo project-logo-muted">
              <span className="ic ic-mic icon" aria-hidden="true" />
            </span>
            Voicely
          </h3>
          <p className="project-desc">An upcoming RobinLab app, currently in development.</p>
          <span className="claude-badge">
            <img loading="lazy" decoding="async" className="icon icon-sm" src="/assets/claude/claude-64.png" alt="" />
            Built with Claude Code
          </span>
        </article>
      </div>
      <p className="projects-more">
        <a className="project-link" href="/projects.html">
          View all projects <span className="ic ic-arrow-right icon icon-sm" aria-hidden="true" />
        </a>
      </p>
    </section>
  );
}
