const SKILLS = [
  'Python', 'C++', 'PySide6', 'Qt', 'HTML', 'CSS', 'JavaScript',
  'NumPy', 'Pandas', 'Matplotlib', 'MySQL', 'Git', 'GitHub',
];

export default function Bento() {
  return (
    <section className="container" aria-labelledby="bento-heading">
      <h2 id="bento-heading" className="sr-only">Everything about me at a glance</h2>
      <div className="pf-bento">
        <a className="pf-tile pf-span-4" href="/projects">
          <span className="pf-kicker">Projects</span>
          <span className="pf-stat">5 live</span>
          <p>PyWix, CodeLens, Contact Book, Motiva and Dockly &mdash; with more on the way.</p>
          <span className="pf-go">Browse projects &rarr;</span>
        </a>
        <a className="pf-tile pf-span-4" href="/collection">
          <span className="pf-kicker">Collection</span>
          <h3>Anime desktop wallpapers</h3>
          <p>My creative side: wallpapers grouped into themed packs.</p>
          <span className="pf-go">Open the vault &rarr;</span>
        </a>
        <a className="pf-tile pf-span-4" href="/certificates">
          <span className="pf-kicker">Certificates</span>
          <h3>What I&rsquo;ve learned</h3>
          <p>Courses and credentials from my learning journey.</p>
          <span className="pf-go">View certificates &rarr;</span>
        </a>

        <div className="pf-tile pf-span-7">
          <span className="pf-kicker">Toolbox</span>
          <h3>What I work with</h3>
          <div className="pf-skills">
            {SKILLS.map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
        </div>
        <div className="pf-tile pf-span-5">
          <span className="pf-kicker">Journey</span>
          <ul className="pf-timeline">
            <li>
              <strong>Before BCA</strong>Learned through offline coaching and Udemy&rsquo;s 100 Days
              of Code (Python), then built PyWix, CodeLens, Contact Book &amp; Motiva
            </li>
            <li>
              <strong>Now</strong>Pursuing BCA in Computer Science
            </li>
            <li>
              <strong>Next</strong>Wallpaper packs &amp; new RobinLab apps
            </li>
          </ul>
        </div>

        <a className="pf-tile pf-span-6" href="/presentations">
          <span className="pf-kicker">Presentations</span>
          <h3>Decks you can view or download</h3>
          <p>Slides I&rsquo;ve put together, viewable right in the browser.</p>
          <span className="pf-go">See decks &rarr;</span>
        </a>
        <a className="pf-tile pf-span-6" href="/skills">
          <span className="pf-kicker">Claude Skills</span>
          <h3>Claude skills I use</h3>
          <p>Reusable Claude instructions, plus a short method for getting results from them.</p>
          <span className="pf-go">See skills &rarr;</span>
        </a>
        <a className="pf-tile pf-span-6" href="/#about">
          <span className="pf-kicker">About</span>
          <p className="pf-quote">
            &ldquo;A learner who builds, a developer who solves problems, and a creator who keeps
            exploring.&rdquo;
          </p>
          <span className="pf-go">Read my story &rarr;</span>
        </a>
      </div>
    </section>
  );
}
