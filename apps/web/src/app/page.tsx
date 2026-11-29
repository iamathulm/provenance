import { ArrowRight, FileSearch, FileUp, ListChecks, PenLine } from "lucide-react";
import Link from "next/link";

import { Reveal, RevealHeading } from "@/components/motion/reveal";

import { HeroBackground } from "./landing/hero-background";
import { LandingNav } from "./landing/landing-nav";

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

function ProductFrame() {
  return (
    <div
      aria-hidden="true"
      className="app-frame grid items-start overflow-hidden rounded-lg border border-hairline bg-canvas shadow-float lg:grid-cols-[1fr_360px]"
    >
      <div className="flex flex-col gap-lg p-xl">
        <p className="self-end rounded-lg bg-surface-bone px-lg py-md text-sm text-ink">
          When must a pilot land after a battery fault?
        </p>
        <p className="text-base leading-[1.56] text-body">
          In the event of an in-flight battery fault, the pilot must land within 90 seconds at the nearest
          safe location{" "}
          <span className="rounded-full border border-hairline-strong bg-canvas px-sm py-xxs font-mono text-[11px] text-ink">
            Runbook: In-flight battery fault · Immediate actions
          </span>
          .
        </p>
      </div>
      <div className="flex flex-col gap-md border-t border-hairline bg-surface-card p-xl lg:border-t-0 lg:border-l">
        <p className="text-lg leading-[1.33] font-semibold text-ink">runbook-battery-fault.txt</p>
        <p className="font-mono text-[11px] text-charcoal">Runbook: In-flight battery fault · Immediate actions</p>
        <p className="rounded-md bg-surface-bone p-lg text-sm leading-[1.5] text-body">
          <mark className="rounded-xs bg-highlight-citation px-xxs text-ink">
            Land within 90 seconds at the nearest safe location.
          </mark>{" "}
          Do not continue the mission, even if the remaining charge looks sufficient.
        </p>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <header className="nav bg-canvas py-sm">
        <div className="wrap">
          <LandingNav />
        </div>
      </header>
      <main id="main" className="flex flex-col">
        <section aria-label="Introduction" className="relative isolate flex min-h-[calc(100svh-76px)] flex-col justify-center overflow-hidden bg-brand py-xxxl text-on-primary">
          <HeroBackground />
          <div className="wrap relative flex flex-col gap-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500">
            <h1 className="max-w-[14ch] font-display text-5xl leading-none font-bold tracking-[-1px] sm:text-6xl lg:text-7xl sm:tracking-[-1.8px] xl:text-[96px] xl:tracking-[-3px]">
              Document Q&amp;A with a cited source for every answer
            </h1>
            <p className="max-w-[34ch] text-2xl leading-[1.33] font-bold">
              Upload files, ask in plain words, and open the exact passage behind each sentence. Try it on 21
              company files and 8 research papers.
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
                className="inline-flex h-12 items-center justify-center rounded-full bg-surface-card px-xl text-base font-semibold text-ink outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-on-primary focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
              >
                Read the code
              </a>
            </div>
          </div>
        </section>

        <section aria-label="The answer and its source, side by side" className="screen">
          <div className="wrap flex flex-col gap-xl">
          <div className="flex max-w-[60ch] flex-col gap-md">
            <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] text-ink sm:text-5xl sm:tracking-[-1px]">The answer and its source, side by side</RevealHeading>
            <p className="text-lg leading-[1.56] text-body">
              Every claim carries a chip; opening it shows the passage, its page or section, and how strongly
              it supports the sentence.
            </p>
          </div>
          <Reveal>
            <ProductFrame />
          </Reveal>
          </div>
        </section>

        <section aria-label="How a question is answered" className="screen bg-surface-bone">
          <div className="wrap flex flex-col gap-xl">
            <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] text-ink sm:text-5xl sm:tracking-[-1px]">How a question is answered</RevealHeading>
            <Reveal>
            <ol className="grid gap-lg md:grid-cols-2 xl:grid-cols-4">
              {STEPS.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex flex-col gap-md rounded-md bg-canvas p-xl">
                  <Icon aria-hidden="true" className="size-6 text-ink" />
                  <h3 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">{title}</h3>
                  <p className="text-base leading-[1.5] text-body">{body}</p>
                </li>
              ))}
            </ol>
            </Reveal>
          </div>
        </section>

        <section
          aria-label="Measured on the test split"
          className="screen"
        >
          <div className="wrap flex flex-col gap-xl">
          <div className="flex max-w-[60ch] flex-col gap-md">
            <RevealHeading className="font-display text-4xl leading-none font-bold tracking-[-0.8px] text-ink sm:text-5xl sm:tracking-[-1px]">Measured on the test split</RevealHeading>
            <p className="text-lg leading-[1.56] text-body">
              Each demo collection is scored on its own test questions. Retrieval was tuned elsewhere; the answer
              prompt was chosen on these questions, so the answer rows lean optimistic. Samples are small; the
              report shows every interval.
            </p>
          </div>
          <Reveal className="overflow-x-auto rounded-md border border-hairline bg-surface-card">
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
          </Reveal>
          <a
            href={`${REPO}/blob/main/docs/eval-report.md`}
            className="self-start text-base text-link underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            Read the evaluation report
          </a>
          </div>
        </section>

        <section aria-label="Ask the demo documents a question" className="screen bg-surface-dark text-on-dark">
          <div className="wrap flex flex-col items-start gap-xl">
            <RevealHeading className="max-w-[18ch] font-display text-4xl leading-none font-bold tracking-[-0.8px] sm:text-5xl sm:tracking-[-1px]">
              Ask the demo documents a question
            </RevealHeading>
            <Reveal className="flex flex-col items-start gap-xl">
            <p className="max-w-[50ch] text-lg leading-[1.56] text-on-dark-mute">
              The demo account opens both collections. Your own uploads stay in a private workspace.
            </p>
            <Link
              href="/sign-in"
              className="inline-flex h-12 items-center gap-sm rounded-full bg-on-dark px-xl text-base font-semibold text-surface-dark outline-none hover:bg-on-dark/90 focus-visible:ring-3 focus-visible:ring-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-surface-dark"
            >
              Try the demo
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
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
