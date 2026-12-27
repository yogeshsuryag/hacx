import { APP_VERSION_LABEL, ENTITY, FAQ, FEATURES, SITE_TITLE, SUPPORTING } from "@/lib/site";
import { LandingActions } from "@/components/landing-actions";

/** Server-rendered public homepage: welcome hero above the fold + crawlable editorial copy below. */
export function LandingPage() {
  const year = new Date().getFullYear();
  return (
    <div className="landing-page">
      <section className="landing-hero-stage" aria-label="Welcome to hacx">
        <div className="start-hero">
          <h1 className="start-wordmark">hacx</h1>
          <p className="start-brand">A Better Tech Twitter</p>
          <p className="start-version">{APP_VERSION_LABEL}</p>
        </div>
        <LandingActions year={year} />
      </section>
      <main className="landing-details" aria-label="About hacx">
        <h2>{SITE_TITLE}</h2>
        <p>{ENTITY}</p>
        <p>{SUPPORTING}</p>
        <h3>What is hacx?</h3>
        <ul>
          {FEATURES.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="landing-details-cta">
          <a className="marketing-cta" href="/feed">Open the feed</a>
        </p>
        <p className="landing-details-links">
          <a href="/about">About hacx</a>
          {" · "}
          <a href="/install">Add to home screen</a>
          {" · "}
          <a href="/connect">Meet people</a>
          {" · "}
          <a href="/faq">Full FAQ</a>
        </p>
        <h3>FAQ</h3>
        {FAQ.slice(0, 4).map((item) => (
          <div key={item.q}>
            <h4>{item.q}</h4>
            <p>{item.a}</p>
          </div>
        ))}
      </main>
    </div>
  );
}
