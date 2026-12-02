"use client";

import { useState } from "react";
import type { MetricCard, MetricsResponse, PerformanceLevel, SquadMetrics } from "@/lib/metrics";

const BADGE_CLASS: Record<PerformanceLevel, string> = {
  Elite: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  High: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  Medium: "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200",
  Low: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
};

function Badge({ level }: { level: PerformanceLevel | null }) {
  if (level == null) {
    return (
      <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
        No data
      </span>
    );
  }
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ${BADGE_CLASS[level]}`}>
      {level}
    </span>
  );
}

function formatValue(card: MetricCard): string {
  if (card.value == null) return "—";
  if (card.unit === "percent") return `${card.value.toFixed(1)}%`;
  if (card.unit === "hours") return `${card.value.toFixed(1)} h`;
  return `${card.value.toFixed(1)} / week`;
}

function formatHours(value: number | null): string {
  if (value == null) return "—";
  return `${value.toFixed(1)} h`;
}

function leadBenchmark(hours: number): PerformanceLevel {
  if (hours < 24) return "Elite";
  if (hours < 168) return "High";
  if (hours < 720) return "Medium";
  return "Low";
}

function throughputBenchmark(perWeek: number): PerformanceLevel {
  const perDay = perWeek / 7;
  if (perDay >= 1) return "Elite";
  if (perDay >= 1 / 7) return "High";
  if (perDay >= 1 / 30) return "Medium";
  return "Low";
}

function projectReduction(leadHours: number, reviewHours: number, perWeek: number, percent: number) {
  const reducible = Math.min(Math.max(reviewHours, 0), Math.max(leadHours, 0));
  const hoursSaved = reducible * (percent / 100);
  const projectedLead = Math.max(leadHours - hoursSaved, 0.1);
  const projectedThroughput = leadHours > 0 ? perWeek * (leadHours / projectedLead) : perWeek;
  const projectedReview = Math.max(reviewHours - reviewHours * (percent / 100), 0);
  return { hoursSaved, projectedLead, projectedThroughput, projectedReview, reducible };
}

function isReviewBottleneck(squad: SquadMetrics): boolean {
  return squad.bottleneck.stage === "Review" && (squad.bottleneck.hours ?? 0) >= 24;
}

export function Dashboard({ metrics }: { metrics: MetricsResponse }) {
  const [reduction, setReduction] = useState(0);
  const overall = metrics.overall.metrics;
  const lead = overall.lead_time.value;
  const review = metrics.overall.bottleneck.stages.find((stage) => stage.stage === "Review")?.hours;
  const perWeek = overall.deployment_frequency.per_week;
  const canSimulate = lead != null && review != null && perWeek != null && lead > 0;
  const projection = canSimulate ? projectReduction(lead, review, perWeek, reduction) : null;
  const slowSquad = metrics.squads.find(isReviewBottleneck);

  const cards: { key: string; label: string; card: MetricCard; detail: string }[] = [
    {
      key: "frequency",
      label: "Deployment frequency",
      card: overall.deployment_frequency,
      detail:
        overall.deployment_frequency.per_day == null
          ? "No deploys in the window"
          : `${overall.deployment_frequency.per_day.toFixed(2)} / day · ${overall.deployment_frequency.successful_deployments} successful of ${overall.deployment_frequency.total_deployments}`,
    },
    {
      key: "lead",
      label: "Lead time for changes",
      card: overall.lead_time,
      detail: "Pull request open to production",
    },
    {
      key: "cfr",
      label: "Change failure rate",
      card: overall.change_failure_rate,
      detail: "Failed deploys / all deploys",
    },
    {
      key: "mttr",
      label: "Mean time to recovery",
      card: overall.mttr,
      detail: "Failed deploy to recovery",
    },
  ];

  return (
    <div className="flex-1 bg-zinc-100 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">Last {metrics.window_days} days</p>
            <h1 className="text-3xl font-semibold tracking-tight">Delivery metrics</h1>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {metrics.generated_at
              ? `Latest deploy ${metrics.generated_at.replace("T", " ").slice(0, 16)} UTC`
              : "No deployments in the database"}
          </p>
        </header>

        <section aria-label="DORA metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((item) => (
            <article
              key={item.key}
              className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{item.label}</h2>
                <Badge level={item.card.benchmark} />
              </div>
              <p className="text-4xl font-semibold tracking-tight tabular-nums">{formatValue(item.card)}</p>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{item.detail}</p>
              <p className="text-sm leading-6 text-zinc-700 dark:text-zinc-200">{item.card.recommendation}</p>
            </article>
          ))}
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <h2 className="text-lg font-semibold">Squad comparison</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              A review stage of a day or more is marked. {metrics.stage_definitions.Review}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">DORA metrics and bottleneck stage by squad</caption>
              <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Squad</th>
                  <th className="px-3 py-3 font-medium">Bottleneck</th>
                  <th className="px-3 py-3 font-medium">Deploys / week</th>
                  <th className="px-3 py-3 font-medium">Lead time</th>
                  <th className="px-3 py-3 font-medium">Change fail</th>
                  <th className="px-3 py-3 font-medium">Recovery</th>
                  <th className="px-5 py-3 font-medium">Cycle time</th>
                </tr>
              </thead>
              <tbody>
                {metrics.squads.map((squad) => {
                  const flagged = isReviewBottleneck(squad);
                  return (
                    <tr
                      key={squad.squad_name}
                      className={
                        flagged
                          ? "border-t border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40"
                          : "border-t border-zinc-100 dark:border-zinc-800"
                      }
                    >
                      <th className="px-5 py-4 font-semibold" scope="row">
                        {squad.squad_name}
                      </th>
                      <td className="px-3 py-4">
                        <div className="flex flex-col gap-1">
                          <span className={flagged ? "font-semibold text-amber-900 dark:text-amber-100" : "font-medium"}>
                            {squad.bottleneck.stage ?? "—"} · {formatHours(squad.bottleneck.hours)}
                          </span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {squad.bottleneck.awaiting_review > 0
                              ? `${squad.bottleneck.awaiting_review} waiting for review`
                              : "No open reviews"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-4 tabular-nums">
                        <div className="flex flex-col gap-1">
                          <span>{squad.metrics.deployment_frequency.value?.toFixed(1) ?? "—"}</span>
                          <Badge level={squad.metrics.deployment_frequency.benchmark} />
                        </div>
                      </td>
                      <td className="px-3 py-4 tabular-nums">
                        <div className="flex flex-col gap-1">
                          <span>{formatHours(squad.metrics.lead_time.value)}</span>
                          <Badge level={squad.metrics.lead_time.benchmark} />
                        </div>
                      </td>
                      <td className="px-3 py-4 tabular-nums">
                        {squad.metrics.change_failure_rate.value == null
                          ? "—"
                          : `${squad.metrics.change_failure_rate.value.toFixed(1)}%`}
                      </td>
                      <td className="px-3 py-4 tabular-nums">{formatHours(squad.metrics.mttr.value)}</td>
                      <td className="px-5 py-4 tabular-nums">{formatHours(squad.metrics.cycle_time.value)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-zinc-200 px-5 py-4 text-sm leading-6 text-zinc-700 dark:border-zinc-800 dark:text-zinc-200">
            {metrics.overall.bottleneck.recommendation}
          </p>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">What-If Bottleneck Simulator</h2>
            <p className="max-w-3xl text-sm leading-6 text-zinc-600 dark:text-zinc-300">
              Reduce code review time and see the effect on organization lead time and throughput. Only the review
              portion of lead time changes. Throughput follows Little&apos;s Law with work in progress held constant.
              {slowSquad
                ? ` ${slowSquad.squad_name} currently waits ${formatHours(slowSquad.bottleneck.hours)} for review.`
                : ""}
            </p>
          </div>

          {projection == null || review == null || lead == null || perWeek == null ? (
            <p className="mt-4 text-sm text-zinc-500">Lead time and review time are both required to run this simulation.</p>
          ) : (
            <div className="mt-6 flex flex-col gap-6">
              <label className="flex flex-col gap-3" htmlFor="review-reduction">
                <span className="flex items-baseline justify-between gap-4 text-sm font-medium">
                  Reduce code review time
                  <span className="text-2xl font-semibold tabular-nums">{reduction}%</span>
                </span>
                <input
                  id="review-reduction"
                  type="range"
                  min={0}
                  max={80}
                  step={5}
                  value={reduction}
                  onChange={(event) => setReduction(Number(event.target.value))}
                  aria-valuemin={0}
                  aria-valuemax={80}
                  aria-valuenow={reduction}
                  aria-valuetext={`${reduction} percent`}
                  className="h-2 w-full cursor-pointer accent-amber-600"
                />
                <span className="flex justify-between text-xs text-zinc-500">
                  <span>0%</span>
                  <span>40%</span>
                  <span>80%</span>
                </span>
              </label>

              <div className="grid gap-4 md:grid-cols-3" aria-live="polite">
                <ProjectionCard
                  label="Review time"
                  current={formatHours(review)}
                  projected={formatHours(projection.projectedReview)}
                />
                <ProjectionCard
                  label="Lead time"
                  current={formatHours(lead)}
                  projected={formatHours(projection.projectedLead)}
                  currentLevel={overall.lead_time.benchmark}
                  projectedLevel={leadBenchmark(projection.projectedLead)}
                />
                <ProjectionCard
                  label="Throughput"
                  current={`${perWeek.toFixed(1)} / week`}
                  projected={`${projection.projectedThroughput.toFixed(1)} / week`}
                  currentLevel={overall.deployment_frequency.benchmark}
                  projectedLevel={throughputBenchmark(projection.projectedThroughput)}
                />
              </div>
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                Review currently accounts for {formatHours(projection.reducible)} of {formatHours(lead)} lead time.
                This cut saves {formatHours(projection.hoursSaved)}.
              </p>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <details className="group">
            <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span className="flex items-center justify-between gap-4">
                View Raw SQL Queries
                <span className="text-xs font-medium text-zinc-500 group-open:hidden">Show</span>
                <span className="hidden text-xs font-medium text-zinc-500 group-open:inline">Hide</span>
              </span>
            </summary>
            <div className="flex flex-col gap-3 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                Each metric below is the expression behind its card. The last two statements are the queries the API
                runs for the organization and for each squad.
              </p>
              {metrics.queries.map((query) => (
                <details key={query.id} className="rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{query.title}</summary>
                  <div className="border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
                    <p className="mb-3 text-sm leading-6 text-zinc-600 dark:text-zinc-300">{query.summary}</p>
                    <pre className="max-h-80 overflow-auto rounded-lg bg-zinc-950 p-4 text-xs leading-5 text-zinc-100">
                      <code>{query.sql}</code>
                    </pre>
                  </div>
                </details>
              ))}
            </div>
          </details>
        </section>
      </main>
    </div>
  );
}

function ProjectionCard({
  label,
  current,
  projected,
  currentLevel,
  projectedLevel,
}: {
  label: string;
  current: string;
  projected: string;
  currentLevel?: PerformanceLevel | null;
  projectedLevel?: PerformanceLevel | null;
}) {
  return (
    <div className="rounded-xl bg-zinc-50 p-4 dark:bg-zinc-950">
      <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{label}</h3>
      <p className="mt-2 text-sm text-zinc-500">
        Now <span className="font-medium text-zinc-900 tabular-nums dark:text-zinc-100">{current}</span>
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{projected}</p>
      {projectedLevel ? (
        <div className="mt-2 flex items-center gap-2">
          {currentLevel ? <Badge level={currentLevel} /> : null}
          <span className="text-xs text-zinc-400">to</span>
          <Badge level={projectedLevel} />
        </div>
      ) : null}
    </div>
  );
}
