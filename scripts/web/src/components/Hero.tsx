export default function Hero() {
  return (
    <section className="pf-hero container" aria-label="Introduction">
      <div className="pf-avatar">
        <img src="/assets/brand/robinlab-mark-384.webp" alt="Robin Gupta" />
      </div>
      <div>
        <span className="pf-status">Open to learning, building &amp; collaborating</span>
        <h1 className="pf-name">RobinLab</h1>
        <p className="pf-role">By Robin Gupta &middot; Developer &middot; BCA student &middot; Creator</p>
        <p className="pf-bio">
          I turn everyday frustrations into software &mdash; desktop apps, developer tools and
          creative collections. This is my personal space: everything I build, learn and make,
          in one place.
        </p>
        <ul className="pf-chips">
          <li>Python</li>
          <li>C++</li>
          <li>PySide6 / Qt</li>
          <li>Web</li>
          <li>AI-assisted dev</li>
        </ul>
        <div className="pf-actions">
          <a href="/projects" className="btn btn-primary">
            <span className="ic ic-grid icon icon-sm" aria-hidden="true" />
            See my work
          </a>
          <a href="/#contact" className="btn btn-ghost">
            <span className="ic ic-mail icon icon-sm" aria-hidden="true" />
            Get in touch
          </a>
          <a href="https://github.com/guptaji0358" className="btn btn-ghost" target="_blank" rel="noopener">
            <span className="ic ic-github icon icon-sm" aria-hidden="true" />
            GitHub
          </a>
        </div>
      </div>
    </section>
  );
}
