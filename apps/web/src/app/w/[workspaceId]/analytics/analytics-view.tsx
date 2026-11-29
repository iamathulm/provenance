"use client";

import { CircleAlert, CircleCheck, CircleDashed, ShieldAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { BarChart } from "@/components/charts";
import { Bento } from "@/components/motion/bento";
import { Button } from "@/components/ui/button";
import { Pills } from "@/components/ui/pills";
import { Skeleton } from "@/components/ui/skeleton";
import { useAnalytics, type Analytics } from "@/lib/analytics";

const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

const DAY = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const TIME = new Intl.DateTimeFormat("en", { timeStyle: "short" });

/**
 * Every date of the period, oldest first, with zero for quiet days (the API lists active days only).
 * The API's window is rolling (now minus N days), so it touches N + 1 calendar dates.
 */
function periodDays(data: Analytics): { label: string; value: number }[] {
  const counts = new Map(data.questions_by_day.map((d) => [d.date, d.count]));
  const today = new Date();
  return Array.from({ length: data.days + 1 }, (_, index) => {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (data.days - index)));
    const key = day.toISOString().slice(0, 10);
    return { label: DAY.format(day), value: counts.get(key) ?? 0 };
  });
}

function ms(value: number | null): string {
  return value === null ? "–" : String(Math.round(value));
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div role="group" aria-label={label} className="flex h-full flex-col justify-between gap-xs">
      <span className="text-sm text-charcoal">{label}</span>
      <span className="font-display text-2xl leading-[1.2] font-semibold tracking-[-0.35px] text-ink">{value}</span>
    </div>
  );
}

type Outcome = { label: string; count: number; icon: LucideIcon; tone: string };

function outcomes(data: Analytics): Outcome[] {
  const s = data.statuses;
  return [
    { label: "Answered", count: s.answered ?? 0, icon: CircleCheck, tone: "text-badge-success" },
    { label: "Not enough evidence", count: s.abstained ?? 0, icon: CircleDashed, tone: "text-badge-warning" },
    { label: "Blocked by a guardrail", count: s.blocked ?? 0, icon: ShieldAlert, tone: "text-badge-error" },
    { label: "Failed", count: s.error ?? 0, icon: CircleAlert, tone: "text-badge-error" },
    { label: "Degraded (reranker or tables skipped)", count: data.degraded_answers, icon: TriangleAlert, tone: "text-badge-warning" },
  ];
}

function Table({ label, head, rows }: { label: string; head: [string, string]; rows: [React.ReactNode, number][] }) {
  return (
    <table aria-label={label} className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-hairline">
          <th className="py-sm font-semibold text-ink">{head[0]}</th>
          <th className="py-sm text-right font-semibold text-ink">{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, count], index) => (
          <tr key={index} className="border-b border-hairline">
            <td className="py-sm text-body">{name}</td>
            <td className="py-sm text-right font-mono text-ink">{count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
      <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">{title}</h2>
      {children}
    </section>
  );
}

export function AnalyticsView({ workspaceId }: { workspaceId: string }) {
  const [range, setRange] = useState("7");
  const analytics = useAnalytics(workspaceId, Number(range));
  const data = analytics.data;
  const questions = data ? Object.values(data.statuses).reduce((a, b) => a + b, 0) : 0;
  const answered = data && questions > 0 ? Math.round(((data.statuses.answered ?? 0) / questions) * 100) : null;

  return (
    <div className="flex flex-col gap-xl">
      <div className="flex flex-col gap-lg md:flex-row md:items-end md:justify-between">
        <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Analytics</h1>
        <Pills label="Period" options={RANGES} value={range} onChange={setRange} />
      </div>

      {analytics.isError && !data ? (
        <div role="alert" className="flex flex-col items-start gap-md">
          <p className="text-lg text-badge-error">The numbers could not be loaded.</p>
          <Button variant="dark" onClick={() => void analytics.refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div className="grid gap-md sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <>
          <section aria-label="Summary" className="rounded-lg bg-surface-bone p-lg">
            <Bento
              cells={[
                { id: "questions", content: <Tile label="Questions" value={String(questions)} /> },
                { id: "answered", content: <Tile label="Answered" value={answered === null ? "–" : `${answered}%`} /> },
                {
                  id: "latency",
                  content: <Tile label="Latency p50 / p95" value={`${ms(data.latency_ms.p50)} / ${ms(data.latency_ms.p95)} ms`} />,
                },
                { id: "feedback", content: <Tile label="Feedback" value={`${data.feedback.up} up · ${data.feedback.down} down`} /> },
              ]}
            />
            <p className="mt-md font-mono text-[11px] text-charcoal">
              First text p50 / p95: {ms(data.ttft_ms.p50)} / {ms(data.ttft_ms.p95)} ms · updated{" "}
              {TIME.format(analytics.dataUpdatedAt)}
              {analytics.isError ? " · refresh failed, showing the last numbers" : ""}
            </p>
          </section>

          {questions === 0 ? (
            <p className="text-lg leading-[1.56] font-semibold text-body">No questions in the last {data.days} days.</p>
          ) : (
            <Section title="Questions per day">
              <BarChart
                title="Questions per day"
                unit="questions"
                rows={periodDays(data)}
              />
            </Section>
          )}

          <div className="grid gap-xl lg:grid-cols-2">
            <Section title="Answer outcomes">
              <Table
                label="Answer outcomes"
                head={["Outcome", "Answers"]}
                rows={outcomes(data).map(({ label, count, icon: Icon, tone }) => [
                  <span key={label} className="inline-flex items-center gap-sm">
                    <Icon aria-hidden="true" className={`size-4 ${tone}`} />
                    {label}
                  </span>,
                  count,
                ])}
              />
            </Section>
            <Section title="Most cited documents">
              {data.top_documents.length === 0 ? (
                <p className="text-sm text-charcoal">No citations in this period.</p>
              ) : (
                <Table label="Most cited documents" head={["Document", "Citations"]} rows={data.top_documents.map((d) => [d.title, d.citations])} />
              )}
            </Section>
            <Section title="Guardrail actions">
              {data.guardrails.length === 0 ? (
                <p className="text-sm text-charcoal">No guardrail actions in this period.</p>
              ) : (
                <Table label="Guardrail actions" head={["Rule and action", "Times"]} rows={data.guardrails.map((g) => [`${g.name}: ${g.action}`, g.count])} />
              )}
            </Section>
            <Section title="Documents">
              <Table
                label="Document states"
                head={["State", "Documents"]}
                rows={Object.entries(data.documents).map(([state, count]) => [state, count])}
              />
            </Section>
          </div>
        </>
      )}
    </div>
  );
}
