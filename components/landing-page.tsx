import { APP_VERSION_LABEL } from "@/lib/site";
import { LandingActions } from "@/components/landing-actions";

/** Server-rendered public homepage: welcome hero, actions, and footer. */
export function LandingPage() {
  const year = new Date().getFullYear();
  return (
    <div className="landing-page">
      <main className="landing-hero-stage" aria-label="Welcome to hacx">
        <div className="start-hero">
          <h1 className="start-wordmark">hacx</h1>
          <p className="start-brand">A Better Tech Twitter</p>
          <p className="start-version">{APP_VERSION_LABEL}</p>
        </div>
        <LandingActions year={year} />
      </main>
    </div>
  );
}
