import { CURRENT_YEAR } from '../content';

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <span className="footer-company">Robin Gupta Studios</span>
          <span className="footer-tm" title="Robin Gupta Studios">RGS&trade;</span>
        </div>
        <p className="footer-legal">
          <span>Built &amp; maintained by <strong>Robin Gupta</strong></span>
          <span className="footer-sep">&middot;</span>
          <span>Copyright &copy; <span>{CURRENT_YEAR}</span> Robin Gupta</span>
          <span className="footer-sep">&middot;</span>
          <span>All rights reserved</span>
        </p>
      </div>
    </footer>
  );
}
