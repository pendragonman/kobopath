import { useEffect } from "react";
import { Link } from "react-router-dom";
import ThemeToggle from "./ThemeToggle";
import { EFFECTIVE_DATE } from "../legal";

// Shared layout for the Privacy Policy and Terms pages. Both are public, so
// this renders its own slim header instead of the signed-in app shell.
function LegalPage({ title, intro, sections, other }) {
  useEffect(() => {
    document.title = `${title} · KoboPath`;
    return () => {
      document.title = "KoboPath — Personal Finance Tracker";
    };
  }, [title]);

  return (
    <div className="legal">
      <header className="legal-bar">
        <Link to="/" className="brand legal-brand">
          KoboPath
        </Link>
        <ThemeToggle />
      </header>

      <main className="legal-main">
        <p className="legal-eyebrow">Legal</p>
        <h1 className="legal-title">{title}</h1>
        <p className="legal-updated">Effective {EFFECTIVE_DATE}</p>
        <div className="legal-intro">{intro}</div>

        <nav className="legal-toc" aria-label="On this page">
          <p className="legal-toc-title">On this page</p>
          <ol>
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.heading}</a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map((section, index) => (
          <section key={section.id} id={section.id} className="legal-section">
            <h2>
              <span className="legal-num">{index + 1}.</span> {section.heading}
            </h2>
            {section.body}
          </section>
        ))}

        <footer className="legal-footer">
          <Link to={other.to}>{other.label} →</Link>
          <Link to="/">Back to KoboPath</Link>
        </footer>
      </main>
    </div>
  );
}

export default LegalPage;
