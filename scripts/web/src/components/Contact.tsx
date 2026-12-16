import { CONTACT } from '../content';

export default function Contact() {
  return (
    <section id="contact" className="contact container">
      <div className="section-heading">
        <h2>Contact</h2>
      </div>
      <p className="about-text">Reach me through any of these.</p>

      <div className="contact-links">
        {CONTACT.map((c) => (
          <a
            key={c.label}
            className="contact-link"
            href={c.href}
            title={c.title}
            {...(c.external ? { target: '_blank', rel: 'noopener' } : {})}
          >
            {c.img ? (
              <img className="icon brand-icon" src={`/${c.img}`} alt={c.label} />
            ) : (
              <span className={`ic ${c.icon} icon`} aria-hidden="true" />
            )}
            {c.label}
          </a>
        ))}
      </div>
    </section>
  );
}
