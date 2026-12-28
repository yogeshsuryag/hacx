import { ENTITY, FEATURES, FAQ, SITE_DESCRIPTION, SITE_ORIGIN } from "@/lib/site";

function organization() {
  return {
    "@type": "Organization",
    "@id": `${SITE_ORIGIN}/#organization`,
    "name": "hacx",
    "alternateName": ["Hacx", "hacx.tech"],
    "url": `${SITE_ORIGIN}/`,
    "logo": `${SITE_ORIGIN}/icons/icon-512.png`,
    "slogan": "A Better Tech Twitter",
    "description": SITE_DESCRIPTION,
  };
}

function softwareApplication() {
  return {
    "@type": ["SoftwareApplication", "WebApplication"],
    "@id": `${SITE_ORIGIN}/#app`,
    "name": "hacx",
    "alternateName": ["Hacx", "hacx: A Better Tech Twitter"],
    "url": `${SITE_ORIGIN}/`,
    "applicationCategory": "NewsApplication",
    "operatingSystem": "Web, iOS, Android",
    "browserRequirements": "Requires a modern browser with JavaScript. Installable as a progressive web app.",
    "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
    "description": ENTITY,
    "disambiguatingDescription": "Not the 1997 Doom total conversion called Hacx and not HacxGPT.",
    "image": `${SITE_ORIGIN}/icons/icon-512.png`,
    "featureList": [...FEATURES],
    "publisher": { "@id": `${SITE_ORIGIN}/#organization` },
    "isAccessibleForFree": true,
  };
}

export function softwareJsonLd(opts?: { aboutPage?: boolean }) {
  const graph: Record<string, unknown>[] = [organization(), softwareApplication()];
  if (opts?.aboutPage) {
    graph.push({
      "@type": "AboutPage",
      "@id": `${SITE_ORIGIN}/about#webpage`,
      "url": `${SITE_ORIGIN}/about`,
      "name": "What is hacx?",
      "about": { "@id": `${SITE_ORIGIN}/#app` },
      "isPartOf": {
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        "name": "hacx",
        "url": `${SITE_ORIGIN}/`,
      },
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

export function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${SITE_ORIGIN}/faq#faq`,
    "url": `${SITE_ORIGIN}/faq`,
    "mainEntity": FAQ.map(item => ({
      "@type": "Question",
      "name": item.q,
      "acceptedAnswer": { "@type": "Answer", "text": item.a },
    })),
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": items.map((item, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": item.name,
      "item": item.path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${item.path}`,
    })),
  };
}
