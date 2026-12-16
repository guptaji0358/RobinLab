import type { CSSProperties, PointerEvent } from 'react';
import { PROJECTS } from '../content';

/* Project cards: spotlight follows the pointer (was js/main.js). */
function spotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

export default function Projects() {
  return (
    <section id="projects" className="projects container">
      <div className="section-heading">
        <h2>Projects</h2>
        <p>A growing collection of applications built under the RobinLab name.</p>
      </div>

      <div className="project-grid">
        {PROJECTS.map((p) => (
          <article
            key={p.name}
            className="project-card"
            style={{ '--c': p.color } as CSSProperties}
            onPointerMove={spotlight}
          >
            <img loading="lazy" decoding="async" src={`/${p.image}`} alt="" className="project-watermark" />
            <div className="project-card-top">
              <span className="project-tag">
                <span className="ic ic-monitor icon icon-sm" aria-hidden="true" />
                Desktop App
              </span>
            </div>
            <h3 className="project-title">
              <span className="project-logo">
                <img loading="lazy" decoding="async" src={`/${p.image}`} alt="" className="project-logo-img" />
              </span>
              {p.name}
            </h3>
            <p className="project-desc">{p.description}</p>
            <span className="claude-badge">
              <img loading="lazy" decoding="async" className="icon icon-sm" src="/assets/claude/claude-64.png" alt="" />
              Built with Claude Code
            </span>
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
