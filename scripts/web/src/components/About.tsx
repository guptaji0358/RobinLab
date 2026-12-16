export default function About() {
  return (
    <section id="about" className="about container">
      <div className="section-heading">
        <h2>About</h2>
        <p>A learner, a developer, and a creator.</p>
      </div>

      <article className="about-block" id="what-is-robinlab">
        <div className="about-block-head">
          <span className="about-icon" aria-hidden="true">
            <span className="ic ic-terminal-thin" aria-hidden="true" />
          </span>
          <h3>What is RobinLab?</h3>
        </div>
        <p>
          RobinLab is the software brand of Robin Gupta, a developer and BCA student, and the home of
          the applications and tools Robin builds. Its projects are <a href="/projects/Pywix/index.html">PyWix</a>,
          which turns Python scripts into Windows apps; <a href="/projects/CodeLens/index.html">CodeLens</a>,
          a line and symbol search tool for text files; <a href="/projects/Contact%20Book/index.html">Contact Book</a>,
          a private desktop address book; and <a href="/projects/Motiva/index.html">Motiva</a>, a live video
          wallpaper app for Windows. They are built mainly with Python, PySide6 and Qt, alongside C++ and web
          technologies, and all of them are listed on the <a href="/projects">projects page</a>.
        </p>
      </article>

      <div className="about-intro">
        <p>
          Hi, I&rsquo;m <strong>Robin</strong> &mdash; a modern developer, AI-assisted builder, and lifelong
          learner who loves turning ideas into reality.
        </p>
        <p>
          I learned programming before college &mdash; through offline coaching and Udemy&rsquo;s 100 Days of
          Code for Python &mdash; and built my projects before joining BCA. I&rsquo;m now pursuing my BCA in
          Computer Science, exploring programming, experimenting with technologies, and building software that
          solves real problems. My journey is not just about learning languages or writing code; it&rsquo;s about
          understanding how things work, discovering what&rsquo;s missing, and creating something useful in its
          place.
        </p>
        <p>
          I use AI as a development partner to explore ideas, understand concepts, troubleshoot problems, and
          speed up my workflow. But I also believe in learning the logic behind what I build. For me, AI is a tool
          that helps me learn, experiment, and create &mdash; not a substitute for understanding.
        </p>
      </div>

      <article className="about-block">
        <div className="about-block-head">
          <span className="about-icon" aria-hidden="true">
            <span className="ic ic-terminal-thin" aria-hidden="true" />
          </span>
          <h3>Why I Build Software</h3>
        </div>
        <p>
          My interest in software development comes from the problems I encounter while using existing tools.
        </p>
        <p>
          Sometimes, an application has many features, yet a particular task remains frustrating. Instead of
          accepting that limitation, I start thinking about how I could solve the problem myself.
        </p>
        <p>
          I enjoy identifying these gaps, exploring possible solutions, and building applications that make
          everyday tasks easier. Each project gives me an opportunity to improve my programming skills, learn
          something new, and turn an idea into a working product.
        </p>

        <h4 className="about-subhead">
          <span className="about-icon about-icon-sm" aria-hidden="true">
            <span className="ic ic-search-thin" aria-hidden="true" />
          </span>
          CodeLens &mdash; Inspired by a Real Development Problem
        </h4>
        <p>
          While working with code, I encountered a frustrating situation: finding the exact location of a
          particular line or piece of code wasn&rsquo;t always as straightforward as I wanted it to be.
        </p>
        <p>
          Even with powerful development environments such as Visual Studio, I sometimes struggled to locate the
          specific code I was looking for. Search results didn&rsquo;t always lead me to the relevant location,
          and finding the right place in a codebase could interrupt my workflow.
        </p>
        <p>
          That experience inspired me to develop{' '}
          <a href="/projects/CodeLens/index.html" target="_blank" rel="noopener">CodeLens</a>, a project born from
          my desire to improve the way I navigate and work with code.
        </p>
        <p>
          Rather than simply accepting the inconvenience, I wanted to explore a solution of my own. CodeLens
          represents my approach to development: observe a problem, understand why it matters, and experiment
          with a tool that could make the experience better.
        </p>
        <p>
          For me, this is one of the most interesting parts of programming. You don&rsquo;t always need to invent
          something completely new. Sometimes, you just need to make an existing task easier, more convenient, or
          more reliable.
        </p>
        <p>
          CodeLens is an example of how I turn everyday frustrations into opportunities to build something
          meaningful.
        </p>
      </article>

      <article className="about-block">
        <div className="about-block-head">
          <span className="about-icon" aria-hidden="true">
            <span className="ic ic-image-thin" aria-hidden="true" />
          </span>
          <h3>My Creative Side &mdash; Anime Desktop Wallpapers</h3>
        </div>
        <p>Recently, I&rsquo;ve also started building a collection of anime wallpapers for desktop computers.</p>
        <p>
          Anime is another area where I enjoy exploring visual creativity. I&rsquo;m developing this collection
          around desktop wallpapers that anime fans can use to personalize their computers and create a setup
          that reflects their interests.
        </p>
        <p>
          This is more than just collecting images. I want to develop it into a{' '}
          <a href="/collection">dedicated collection</a> that people can explore and choose from according to
          their tastes.
        </p>
        <p>
          I&rsquo;m working toward a commercial collection of anime desktop wallpapers, including the possibility
          of individual wallpapers and themed packs. My aim is to make discovering and choosing wallpapers a more
          enjoyable experience for fellow fans.
        </p>
        <p>
          This project represents another side of me: alongside software development, I enjoy creating,
          organizing, and exploring things that people can use to express their personalities.
        </p>
      </article>

      <article className="about-block">
        <div className="about-block-head">
          <span className="about-icon" aria-hidden="true">
            <span className="ic ic-layers-thin" aria-hidden="true" />
          </span>
          <h3>What I&rsquo;m Learning and Building</h3>
        </div>
        <p>My development journey includes several technologies and areas of interest:</p>
        <ul className="about-stack">
          <li>
            <span className="ic ic-code-thin" aria-hidden="true" />
            <span><strong>Programming:</strong> Python and C++</span>
          </li>
          <li>
            <span className="ic ic-monitor-thin" aria-hidden="true" />
            <span><strong>Desktop applications:</strong> PySide6 and Qt</span>
          </li>
          <li>
            <span className="ic ic-globe-thin" aria-hidden="true" />
            <span><strong>Web development:</strong> HTML, CSS, and JavaScript</span>
          </li>
          <li>
            <span className="ic ic-bar-chart-thin" aria-hidden="true" />
            <span><strong>Data analysis:</strong> NumPy, Pandas, and Matplotlib</span>
          </li>
          <li>
            <span className="ic ic-database-thin" aria-hidden="true" />
            <span><strong>Databases:</strong> MySQL</span>
          </li>
          <li>
            <span className="ic ic-git-branch-thin" aria-hidden="true" />
            <span><strong>Development tools:</strong> Git, GitHub, debugging, and modular programming</span>
          </li>
          <li>
            <span className="ic ic-sparkles-thin" aria-hidden="true" />
            <span>
              <strong>Exploration:</strong> AI-assisted development, automation, and developer productivity tools
            </span>
          </li>
        </ul>
        <p className="about-block-note">
          I particularly enjoy desktop software, custom interfaces, reusable components, and tools that improve
          everyday workflows. I&rsquo;m continuously learning through practical projects, experimenting with
          different approaches, and improving my understanding of the technologies I use.
        </p>
      </article>

      <div className="about-grid">
        <article className="about-block">
          <div className="about-block-head">
            <span className="about-icon" aria-hidden="true">
              <span className="ic ic-heart-thin" aria-hidden="true" />
            </span>
            <h3>More Than Just Code</h3>
          </div>
          <p>
            I&rsquo;m still growing as a developer, and I don&rsquo;t see that as a weakness. Learning is a
            permanent part of my journey.
          </p>
          <p>
            I make mistakes, investigate bugs, explore unfamiliar concepts, and try to understand not only how
            something works but also why it works that way.
          </p>
          <p>
            I want to build things independently, develop my problem-solving skills, and gradually turn my ideas
            into useful applications and products.
          </p>
          <p>
            My interests aren&rsquo;t limited to one category. Software development allows me to solve technical
            problems, while creative projects like my anime wallpaper collection let me explore a different side of
            my interests. Both are part of who I am.
          </p>
        </article>

        <article className="about-block">
          <div className="about-block-head">
            <span className="about-icon" aria-hidden="true">
              <span className="ic ic-rocket-thin" aria-hidden="true" />
            </span>
            <h3>Welcome to RobinLab</h3>
          </div>
          <p>RobinLab is my personal space for learning, building, experimenting, and sharing what I create.</p>
          <p>
            It&rsquo;s where my programming projects, developer tools, creative collections, and future ideas come
            together. Some projects begin with a technical challenge; others begin with curiosity or a creative
            interest.
          </p>
          <p>
            Whatever the starting point, my goal is to keep learning and turn those ideas into something real.
          </p>
          <p>
            I&rsquo;m not here to pretend I know everything. I&rsquo;m here to discover, build, improve, and share
            my journey along the way.
          </p>
        </article>
      </div>

      <p className="about-signoff">
        <strong>I&rsquo;m Robin</strong> &mdash; a learner who builds, a developer who solves problems, and a
        creator who keeps exploring.
        <span className="about-signoff-end">Welcome to RobinLab. &#128640;</span>
      </p>
    </section>
  );
}
