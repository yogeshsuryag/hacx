import { JsonLd, SiteHead } from "@/components/site-head";
import { MarketingPage } from "@/components/marketing";
import { breadcrumbJsonLd } from "@/lib/json-ld";
import { SITE_ORIGIN, pageMeta } from "@/lib/site";

const PATH = "/ai";
const TITLE = "AI news for developers — open-source releases & discussions | hacx";
const DESCRIPTION =
  "A dated digest of AI engineering releases, papers, and open-weight tools from Hacker News, paired with practitioner objections and primary links.";

const meta = pageMeta(PATH, TITLE, DESCRIPTION);

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "@id": `${SITE_ORIGIN}${PATH}#webpage`,
  url: `${SITE_ORIGIN}${PATH}`,
  name: TITLE,
  description: DESCRIPTION,
  datePublished: "2026-12-28",
  dateModified: "2026-12-28",
  isPartOf: {
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: "hacx",
    url: `${SITE_ORIGIN}/`,
  },
  publisher: { "@id": `${SITE_ORIGIN}/#organization` },
  about: { "@id": `${SITE_ORIGIN}/#app` },
};

const breadcrumbs = breadcrumbJsonLd([
  { name: "hacx", path: "/" },
  { name: "AI news", path: PATH },
]);

const STORIES = [
  {
    id: 51086720,
    title: "FastAPI now supports MCP (powered by FastMCP)",
    source: "https://fastapi.tiangolo.com/tutorial/mcp/",
    sourceLabel: "fastapi.tiangolo.com",
    points: 117,
    comments: 32,
    by: "tiangolo",
    commentId: 51087297,
    commentBy: "awildfivreld",
    note:
      "Flagged an important security caveat quoted from the docs: FastAPI dependencies (including global auth dependencies) do not automatically apply to generated MCP tools, so leaving auth solely in Depends() can leave an MCP tool exposed.",
  },
  {
    id: 51080492,
    title: "Researchers use RH lean formalization to leap frog Qwen’s math abilities",
    source: "https://arxiv.org/abs/2612.32252",
    sourceLabel: "arxiv.org",
    points: 155,
    comments: 63,
    by: "kakedadaba",
    commentId: 51085431,
    commentBy: "signalbright",
    note:
      "Pushed back on the framing: training a smaller model on a trace from a stronger model functions like standard distillation, and calling a narrow benchmark gain a general leap in math ability overstates the result.",
  },
  {
    id: 51073598,
    title: "Nvidia’s AI chips use 6–9% of world EUV capacity, up from 1% in 2023",
    source: "https://epoch.ai/data-insights/nvidia-euv-capacity-share",
    sourceLabel: "epoch.ai",
    points: 429,
    comments: 333,
    by: "acossta",
    commentId: 51075462,
    commentBy: "waynecochran",
    note:
      "Pointed at the supply-chain concentration risk highlighted by the Epoch data: global frontier AI hardware remains dependent on lithography capacity from a single Dutch supplier.",
  },
  {
    id: 51051890,
    title: "Show HN: Rogue – Edit open-weight language models without using a refusal vector",
    source: "https://github.com/italianconcerto/roguelm",
    sourceLabel: "github.com",
    points: 97,
    comments: 16,
    by: "johnnysilicio",
    commentId: 51059649,
    commentBy: "erdesigns",
    note:
      "Asked for deeper documentation on how the rotation technique behaves under the hood beyond the repository README, while another reader (RomanKornev) wondered what side effects appear when rotating unrelated concept directions.",
  },
] as const;

export default function AiNewsPage() {
  return (
    <>
      <SiteHead {...meta} />
      <JsonLd data={jsonLd} />
      <JsonLd data={breadcrumbs} />
      <MarketingPage title="AI news for developers">
        <p>
          Signal over hype: a dated roundup of AI releases, research papers, and open-weight tools discussed on Hacker News, paired with the top technical caveat or pushback from practitioners. hacx curates these public discussions — we do not claim to have benchmarked each release ourselves.
        </p>
        <p><strong>Edition: 28 December 2026</strong> · Counts reflect public HN snapshots taken that day.</p>

        {STORIES.map(story => (
          <section key={story.id}>
            <h2><a href={story.source}>{story.title}</a></h2>
            <p>
              Source: <code>{story.sourceLabel}</code> ·{" "}
              <a href={`https://news.ycombinator.com/item?id=${story.id}`}>
                HN thread ({story.points} points, {story.comments} comments)
              </a>{" "}
              · submitted by <code>{story.by}</code>
            </p>
            <p>
              <strong>Practitioner note</strong> (<code>{story.commentBy}</code>,{" "}
              <a href={`https://news.ycombinator.com/item?id=${story.commentId}`}>comment</a>):{" "}
              {story.note}
            </p>
          </section>
        ))}

        <h2>Meet AI engineers and builders</h2>
        <p>
          Looking for an AI builder community without cold DMs or spam? Browse opt-in, self-reported Founder, Builder, and Investor listings on <a href="/connect">hacx Find</a>. Private conversations open only after mutual acceptance.
        </p>
        <p><a className="marketing-cta" href="/feed">Follow AI discussions in hacx</a></p>
        <p>
          <a href="/tech-news">Tech news for developers</a>
          {" · "}
          <a href="/startups">Startup news &amp; Show HN</a>
          {" · "}
          <a href="/connect">AI community &amp; Find</a>
          {" · "}
          <a href="/blog/finding-old-hn-discussions">Finding old HN discussions</a>
        </p>
      </MarketingPage>
    </>
  );
}
