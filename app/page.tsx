import { cookies } from "next/headers";
import { permanentRedirect, redirect } from "next/navigation";
import { JsonLd, SiteHead } from "@/components/site-head";
import { LandingPage } from "@/components/landing-page";
import { softwareJsonLd } from "@/lib/json-ld";
import { FEED_PATH, START_SEEN_COOKIE, legacyFeedRedirect } from "@/lib/navigation";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_TITLE, canonicalUrl } from "@/lib/site";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await searchParams;
  const legacyTarget = legacyFeedRedirect(p);
  if (legacyTarget) permanentRedirect(legacyTarget);

  const jar = await cookies();
  if (jar.get("hacx_session")?.value || jar.get(START_SEEN_COOKIE)?.value === "1") {
    redirect(FEED_PATH);
  }

  return (
    <>
      <SiteHead
        title={SITE_TITLE}
        description={SITE_DESCRIPTION}
        url={canonicalUrl("/")}
        image={OG_IMAGE}
      />
      <JsonLd data={softwareJsonLd()} />
      <LandingPage />
    </>
  );
}
