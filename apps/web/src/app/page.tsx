import { ArrowRight, FileSearch, FileUp, ListChecks, PenLine } from "lucide-react";
import Link from "next/link";

import { Reveal, RevealHeading } from "@/components/motion/reveal";
import { GithubMark } from "@/components/ui/github-mark";

import { HeroBackground } from "./landing/hero-background";
import { ProductPreview } from "./landing/product-preview";

const REPO = "https://github.com/iamathulm/provenance";

const STEPS = [
  {
    icon: FileUp,
    title: "Indexes PDFs, slides, docs and sheets",
    body: "Each file is split by page, slide, section or row, so every passage keeps the place it came from.",
  },
  {
    icon: FileSearch,
    title: "Searches by meaning and by keyword",
    body: "Vector and keyword results are fused, then reranked; table questions also run read-only SQL.",
  },
  {
    icon: PenLine,
    title: "Writes only from the passages found",
    body: "The model sees numbered sources and must cite one for every sentence it writes.",
  },
  {
    icon: ListChecks,
    title: "Checks each sentence before you see it",
    body: "Unsupported sentences are removed; with no support at all, it says so instead of guessing.",
  },
];

// Test split, docs/eval-report.md. Recall@5 is held out; the answer rows are not fully held out
// (the answer prompt was picked on these questions), and the page says so.
const RESULTS = [
  { label: "Recall@5", company: "0.92", research: "0.81" },
  { label: "Citation precision", company: "1.00", research: "1.00" },
  { label: "Faithfulness", company: "0.82", research: "1.00" },
  { label: "Unanswerable questions declined", company: "1.00", research: "1.00" },
];

const TRADE_OFFS = [
  {
    title: "Sleeps when unused",
    body: "The first visit after a quiet spell takes 12–30 seconds to wake the server; after that it is quick.",
  },
  {
    title: "One small server",
    body: "A single replica with one CPU, so heavy use queues.",
  },
  {
    title: "A shared model quota",
    body: "Every visitor draws on one free Groq allowance: about 2–4 answers a minute in total.",
  },
  {
    title: "Search takes 1–3 seconds",
    body: "The reranker runs on one CPU; the research papers take longest.",
  },
];

export default function Home() {
  return (
    <>
      <main id="main" className="flex flex-col">
        <section aria-label="Introduction" className="relative isolate overflow-hidden bg-brand py-xxxl text-on-primary lg:py-section">
          <HeroBackground />
          <div className="wrap relative grid items-center gap-xxl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
            <div className="flex flex-col gap-xl">
              <h1 className="max-w-[16ch] font-display text-5xl leading-none font-bold tracking-[-1px] sm:text-6xl sm:tracking-[-1.8px] xl:text-7xl xl:tracking-[-2.4px]">
                Document Q&amp;A with a cited source for every answer
              </h1>
              <p className="max-w-[34ch] text-2xl leading-[1.33] font-bold">
                Upload files, ask in plain words, and open the exact passage behind each sentence. Try it on
                21 company files and 8 research papers.
              </p>
              <div className="flex flex-col gap-md sm:flex-row">
                <Link
                  href="/sign-in"
                  className="inline-flex h-12 items-center justify-center gap-sm rounded-full bg-action px-xl text-base font-semibold text-on-action outline-none hover:bg-action/85 focus-visible:ring-3 focus-visible:ring-on-primary focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
                >
                  Try the demo
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <a
                  href={REPO}
                  className="inline-flex h-12 items-center justify-center gap-sm rounded-full bg-surface-card px-xl text-base font-semibold text-ink outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-on-primary focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
                >
                  <GithubMark className="size-5" />
                  View the Repo
                </a>
              </div>
            </div>
            <ProductPreview />
          </div>
        </section>

        <section aria-label="How a question is answered" className="section bg-canvas">
          <div className="wrap flex flex-col gap-xxl">
            <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] sm:text-5xl sm:tracking-[-1px] text-ink">How a question is answered</RevealHeading>
            <Reveal>
              <ol className="grid gap-lg md:grid-cols-2 xl:grid-cols-4">
                {STEPS.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
                    <Icon aria-hidden="true" className="size-6 text-ink" />
                    <h3 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">{title}</h3>
                    <p className="text-base leading-[1.5] text-body">{body}</p>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
        </section>

        <section aria-label="Measured on the test split" className="section bg-surface-bone">
          <div className="wrap flex flex-col gap-xxl">
            <div className="flex max-w-[64ch] flex-col gap-lg">
              <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] sm:text-5xl sm:tracking-[-1px] text-ink">Measured on the test split</RevealHeading>
              <p className="text-lg leading-[1.56] text-body">
                On the test questions, Recall@5 is 0.81–0.92: the right passage usually lands in the top 5.
                Every unanswerable test question was declined (5 in all), and on the answers we checked
                every cited document held the evidence. Faithfulness, whether the cited sources support
                what is said, is 0.82 for the company files and 1.00 for the papers.
              </p>
              <p className="text-base leading-[1.56] text-charcoal">
                Retrieval was tuned elsewhere; the answer prompt was chosen on these questions, so the answer
                rows lean optimistic. Samples are small, and some scores sit below our own targets: the
                report shows every interval and every miss.
              </p>
            </div>
            <Reveal className="rounded-md border border-hairline bg-surface-card">
              <div tabIndex={0} role="region" aria-label="Evaluation scores" className="overflow-x-auto outline-none focus-visible:ring-3 focus-visible:ring-ring">
              <table className="w-full min-w-[420px] text-left">
                <thead>
                  <tr className="border-b border-hairline">
                    <th className="p-lg text-sm font-semibold text-ink">Measure</th>
                    <th className="p-lg text-sm font-semibold text-ink">Company files</th>
                    <th className="p-lg text-sm font-semibold text-ink">Research papers</th>
                  </tr>
                </thead>
                <tbody>
                  {RESULTS.map((row) => (
                    <tr key={row.label} className="border-b border-hairline last:border-b-0">
                      <td className="p-lg text-base text-body">{row.label}</td>
                      <td className="p-lg font-mono text-lg text-ink">{row.company}</td>
                      <td className="p-lg font-mono text-lg text-ink">{row.research}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </Reveal>
            <a
              href={`${REPO}/blob/main/docs/eval-report.md`}
              className="self-start text-base text-link underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              Read the evaluation report
            </a>
          </div>
        </section>

        <section aria-label="Built on free tiers" className="section bg-surface-sand">
          <div className="wrap flex flex-col gap-xxl">
            <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] sm:text-5xl sm:tracking-[-1px] text-ink">Built on free tiers</RevealHeading>
            <Reveal>
              <ul className="grid gap-lg md:grid-cols-2 xl:grid-cols-4">
                {TRADE_OFFS.map(({ title, body }) => (
                  <li key={title} className="flex flex-col gap-sm rounded-md bg-canvas p-xl">
                    <h3 className="text-lg leading-[1.4] font-semibold text-ink">{title}</h3>
                    <p className="text-base leading-[1.5] text-body">{body}</p>
                  </li>
                ))}
              </ul>
            </Reveal>
            <a
              href="https://github.com/iamathulm/provenance#free-tier-trade-offs-and-what-changes-at-scale"
              className="self-start text-base text-link underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              What changes at scale
            </a>
          </div>
        </section>

        <section aria-label="Ask the demo documents a question" className="section bg-surface-dark text-on-dark">
          <div className="wrap flex flex-col items-start gap-xl">
            <RevealHeading className="max-w-[18ch] font-display text-4xl leading-none font-bold tracking-[-0.8px] sm:text-5xl sm:tracking-[-1px]">Ask the demo documents a question</RevealHeading>
            <Reveal className="flex flex-col items-start gap-xl">
              <p className="max-w-[56ch] text-lg leading-[1.56] text-on-dark-mute">
                The demo account is shared with everyone trying it, so keep your own documents out of it.
                The chat opens with a short tour of what to try. To use private files, run it yourself.
              </p>
              <div className="flex flex-col gap-md sm:flex-row">
                <Link
                  href="/sign-in"
                  className="inline-flex h-12 items-center gap-sm rounded-full bg-on-dark px-xl text-base font-semibold text-surface-dark outline-none hover:bg-on-dark/90 focus-visible:ring-3 focus-visible:ring-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-surface-dark"
                >
                  Try the demo
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <a
                  href="https://github.com/iamathulm/provenance#run-it-with-docker-one-command"
                  className="inline-flex h-12 items-center rounded-full border border-on-dark-mute px-xl text-base font-semibold text-on-dark outline-none hover:bg-on-dark/10 focus-visible:ring-3 focus-visible:ring-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-surface-dark"
                >
                  Run it with Docker
                </a>
              </div>
            </Reveal>
          </div>
        </section>
      </main>
      <footer className="bg-surface-deep text-on-dark-mute">
        <div className="wrap flex flex-col gap-md py-xxxl text-sm sm:flex-row sm:justify-between">
          <span>Provenance · built on free tiers: Groq, Qdrant, PostgreSQL</span>
          <a href={REPO} className="text-on-dark underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring">
            Source on GitHub
          </a>
        </div>
      </footer>
    </>
  );
}
