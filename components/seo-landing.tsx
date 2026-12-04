import { ENTITY, FAQ, FEATURES, SITE_TITLE, SUPPORTING } from "@/lib/site";

/** Prerendered landing copy for crawlers and no-JS. Hidden before paint for app users (see app/seo.css). */
export function SeoLanding() {
  return (
    <section className="seo-landing" aria-label="About HacX">
      <h1>{SITE_TITLE}</h1>
      <p>{ENTITY}</p>
      <p>{SUPPORTING}</p>
      <h2>What is HacX?</h2>
      <ul>
        {FEATURES.map(item => <li key={item}>{item}</li>)}
      </ul>
      <p>
        <a href="/">Open the feed</a>
        {" · "}
        <a href="/install">Add to home screen</a>
      </p>
      <h2>FAQ</h2>
      {FAQ.slice(0, 4).map(item => (
        <div key={item.q}>
          <h3>{item.q}</h3>
          <p>{item.a}</p>
        </div>
      ))}
    </section>
  );
}
