import { getDb } from "@/lib/db";

export type PerformanceLevel = "Elite" | "High" | "Medium" | "Low";
export type CycleStage = "Coding" | "Review" | "Deploy";

export interface MetricCard {
  value: number | null;
  unit: "per_day" | "per_week" | "hours" | "percent";
  benchmark: PerformanceLevel | null;
  recommendation: string;
  basis: string;
}

export interface DeploymentFrequencyCard extends MetricCard {
  successful_deployments: number;
  total_deployments: number;
  per_day: number | null;
  per_week: number | null;
}

export interface StageDuration {
  stage: CycleStage;
  hours: number | null;
  sample_size: number;
}

export interface Bottleneck {
  stage: CycleStage | null;
  hours: number | null;
  awaiting_review: number;
  stages: StageDuration[];
  recommendation: string;
}

export interface DoraMetrics {
  deployment_frequency: DeploymentFrequencyCard;
  lead_time: MetricCard;
  change_failure_rate: MetricCard;
  mttr: MetricCard;
  cycle_time: MetricCard;
}

export interface SquadMetrics {
  squad_name: string;
  metrics: DoraMetrics;
  bottleneck: Bottleneck;
}

export interface MetricQuery {
  id: string;
  title: string;
  summary: string;
  sql: string;
}

export interface MetricsResponse {
  window_days: number;
  generated_at: string;
  stage_definitions: Record<CycleStage, string>;
  queries: MetricQuery[];
  overall: {
    metrics: DoraMetrics;
    bottleneck: Bottleneck;
  };
  squads: SquadMetrics[];
}

export const STAGE_DEFINITIONS: Record<CycleStage, string> = {
  Coding:
    "Hours from the first review to merge. Time before the pull request opens is not stored.",
  Review:
    "Hours from pull request open until the first review. Pull requests still waiting count their age so far.",
  Deploy: "Hours from merge to production.",
};

interface MetricsRow {
  squad_name: string | null;
  window_days: number;
  total_deployments: number;
  successful_deployments: number;
  failed_deployments: number;
  deploys_per_day: number | null;
  deploys_per_week: number | null;
  change_failure_rate: number | null;
  lead_time_hours: number | null;
  cycle_time_hours: number | null;
  mttr_hours: number | null;
  mttr_sample_size: number;
  frequency_benchmark: string | null;
  lead_time_benchmark: string | null;
  change_failure_benchmark: string | null;
  mttr_benchmark: string | null;
  cycle_time_benchmark: string | null;
  review_hours: number | null;
  review_sample_size: number;
  awaiting_review: number;
  coding_hours: number | null;
  coding_sample_size: number;
  deploy_hours: number | null;
  deploy_sample_size: number;
  bottleneck_stage: string | null;
}

export const METRICS_SQL = `
  WITH window AS (
    SELECT julianday('now', '-30 days') AS start_day, 30.0 AS days
  ),
  deployment_rows AS (
    SELECT d.*
    FROM deployments AS d, window AS w
    WHERE julianday(d.deployed_at) >= w.start_day
  ),
  pull_request_rows AS (
    SELECT p.*
    FROM pull_requests AS p, window AS w
    WHERE julianday(p.opened_at) >= w.start_day
  ),
  squads AS (
    SELECT squad_name FROM deployment_rows
    UNION
    SELECT squad_name FROM pull_request_rows
  ),
  deployment_stats AS (
    SELECT
      squad_name,
      COUNT(*) AS total_deployments,
      COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful_deployments,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_deployments,
      ROUND(
        CASE
          WHEN COUNT(*) = 0 THEN NULL
          ELSE 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*)
        END,
        1
      ) AS change_failure_rate,
      ROUND(AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0), 1) AS lead_time_hours,
      ROUND(AVG((julianday(pr_merged_at) - julianday(pr_opened_at)) * 24.0), 1) AS cycle_time_hours,
      ROUND(AVG((unixepoch(deployed_at) - unixepoch(pr_merged_at)) / 3600.0), 1) AS deploy_hours,
      COUNT(*) AS deploy_sample_size,
      ROUND(AVG(
        CASE
          WHEN status = 'failed'
          THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
        END
      ), 1) AS mttr_hours,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS mttr_sample_size
    FROM deployment_rows
    GROUP BY squad_name
  ),
  pull_request_stats AS (
    SELECT
      squad_name,
      ROUND(AVG(
        CASE
          WHEN first_review_at IS NOT NULL
            THEN (julianday(first_review_at) - julianday(opened_at)) * 24.0
          WHEN merged_at IS NULL
            THEN (julianday('now') - julianday(opened_at)) * 24.0
        END
      ), 1) AS review_hours,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NOT NULL OR merged_at IS NULL THEN 1
          ELSE 0
        END
      ), 0) AS review_sample_size,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NULL AND merged_at IS NULL THEN 1
          ELSE 0
        END
      ), 0) AS awaiting_review,
      ROUND(AVG(
        CASE
          WHEN first_review_at IS NOT NULL AND merged_at IS NOT NULL
            THEN (unixepoch(merged_at) - unixepoch(first_review_at)) / 3600.0
        END
      ), 1) AS coding_hours,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NOT NULL AND merged_at IS NOT NULL THEN 1
          ELSE 0
        END
      ), 0) AS coding_sample_size
    FROM pull_request_rows
    GROUP BY squad_name
  ),
  combined AS (
    SELECT
      s.squad_name,
      w.days AS window_days,
      COALESCE(d.total_deployments, 0) AS total_deployments,
      COALESCE(d.successful_deployments, 0) AS successful_deployments,
      COALESCE(d.failed_deployments, 0) AS failed_deployments,
      CASE
        WHEN COALESCE(d.total_deployments, 0) = 0 THEN NULL
        ELSE ROUND(d.successful_deployments / w.days, 2)
      END AS deploys_per_day,
      CASE
        WHEN COALESCE(d.total_deployments, 0) = 0 THEN NULL
        ELSE ROUND(d.successful_deployments * 7.0 / w.days, 2)
      END AS deploys_per_week,
      d.change_failure_rate,
      d.lead_time_hours,
      d.cycle_time_hours,
      d.mttr_hours,
      COALESCE(d.mttr_sample_size, 0) AS mttr_sample_size,
      p.review_hours,
      COALESCE(p.review_sample_size, 0) AS review_sample_size,
      COALESCE(p.awaiting_review, 0) AS awaiting_review,
      p.coding_hours,
      COALESCE(p.coding_sample_size, 0) AS coding_sample_size,
      d.deploy_hours,
      COALESCE(d.deploy_sample_size, 0) AS deploy_sample_size
    FROM squads AS s
    CROSS JOIN window AS w
    LEFT JOIN deployment_stats AS d ON d.squad_name = s.squad_name
    LEFT JOIN pull_request_stats AS p ON p.squad_name = s.squad_name
  )
  SELECT
    combined.*,
    CASE
      WHEN total_deployments = 0 THEN NULL
      WHEN deploys_per_day >= 1 THEN 'Elite'
      WHEN deploys_per_day >= 1.0 / 7 THEN 'High'
      WHEN deploys_per_day >= 1.0 / 30 THEN 'Medium'
      ELSE 'Low'
    END AS frequency_benchmark,
    CASE
      WHEN lead_time_hours IS NULL THEN NULL
      WHEN lead_time_hours < 24 THEN 'Elite'
      WHEN lead_time_hours < 168 THEN 'High'
      WHEN lead_time_hours < 720 THEN 'Medium'
      ELSE 'Low'
    END AS lead_time_benchmark,
    CASE
      WHEN change_failure_rate IS NULL THEN NULL
      WHEN change_failure_rate <= 15 THEN 'Elite'
      WHEN change_failure_rate <= 30 THEN 'High'
      WHEN change_failure_rate <= 45 THEN 'Medium'
      ELSE 'Low'
    END AS change_failure_benchmark,
    CASE
      WHEN mttr_hours IS NULL THEN NULL
      WHEN mttr_hours < 1 THEN 'Elite'
      WHEN mttr_hours < 24 THEN 'High'
      WHEN mttr_hours < 168 THEN 'Medium'
      ELSE 'Low'
    END AS mttr_benchmark,
    CASE
      WHEN cycle_time_hours IS NULL THEN NULL
      WHEN cycle_time_hours < 24 THEN 'Elite'
      WHEN cycle_time_hours < 168 THEN 'High'
      WHEN cycle_time_hours < 720 THEN 'Medium'
      ELSE 'Low'
    END AS cycle_time_benchmark,
    CASE
      WHEN review_hours IS NULL AND coding_hours IS NULL AND deploy_hours IS NULL THEN NULL
      WHEN review_hours IS NOT NULL
        AND (coding_hours IS NULL OR review_hours >= coding_hours)
        AND (deploy_hours IS NULL OR review_hours >= deploy_hours) THEN 'Review'
      WHEN coding_hours IS NOT NULL
        AND (deploy_hours IS NULL OR coding_hours >= deploy_hours) THEN 'Coding'
      ELSE 'Deploy'
    END AS bottleneck_stage
  FROM combined
  ORDER BY CASE squad_name
    WHEN 'Checkout' THEN 1
    WHEN 'Catalog' THEN 2
    WHEN 'Payments' THEN 3
    ELSE 4
  END
`;

export const OVERALL_SQL = `
  WITH window AS (
    SELECT julianday('now', '-30 days') AS start_day, 30.0 AS days
  ),
  deployment_rows AS (
    SELECT d.*
    FROM deployments AS d, window AS w
    WHERE julianday(d.deployed_at) >= w.start_day
  ),
  pull_request_rows AS (
    SELECT p.*
    FROM pull_requests AS p, window AS w
    WHERE julianday(p.opened_at) >= w.start_day
  ),
  deployment_stats AS (
    SELECT
      COUNT(*) AS total_deployments,
      COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful_deployments,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_deployments,
      ROUND(
        CASE
          WHEN COUNT(*) = 0 THEN NULL
          ELSE 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*)
        END,
        1
      ) AS change_failure_rate,
      ROUND(AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0), 1) AS lead_time_hours,
      ROUND(AVG((julianday(pr_merged_at) - julianday(pr_opened_at)) * 24.0), 1) AS cycle_time_hours,
      ROUND(AVG((unixepoch(deployed_at) - unixepoch(pr_merged_at)) / 3600.0), 1) AS deploy_hours,
      COUNT(*) AS deploy_sample_size,
      ROUND(AVG(
        CASE
          WHEN status = 'failed'
          THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
        END
      ), 1) AS mttr_hours,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS mttr_sample_size
    FROM deployment_rows
  ),
  pull_request_stats AS (
    SELECT
      ROUND(AVG(
        CASE
          WHEN first_review_at IS NOT NULL
            THEN (julianday(first_review_at) - julianday(opened_at)) * 24.0
          WHEN merged_at IS NULL
            THEN (julianday('now') - julianday(opened_at)) * 24.0
        END
      ), 1) AS review_hours,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NOT NULL OR merged_at IS NULL THEN 1
          ELSE 0
        END
      ), 0) AS review_sample_size,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NULL AND merged_at IS NULL THEN 1
          ELSE 0
        END
      ), 0) AS awaiting_review,
      ROUND(AVG(
        CASE
          WHEN first_review_at IS NOT NULL AND merged_at IS NOT NULL
            THEN (unixepoch(merged_at) - unixepoch(first_review_at)) / 3600.0
        END
      ), 1) AS coding_hours,
      COALESCE(SUM(
        CASE
          WHEN first_review_at IS NOT NULL AND merged_at IS NOT NULL THEN 1
          ELSE 0
        END
      ), 0) AS coding_sample_size
    FROM pull_request_rows
  ),
  combined AS (
    SELECT
      NULL AS squad_name,
      w.days AS window_days,
      d.total_deployments,
      d.successful_deployments,
      d.failed_deployments,
      CASE
        WHEN d.total_deployments = 0 THEN NULL
        ELSE ROUND(d.successful_deployments / w.days, 2)
      END AS deploys_per_day,
      CASE
        WHEN d.total_deployments = 0 THEN NULL
        ELSE ROUND(d.successful_deployments * 7.0 / w.days, 2)
      END AS deploys_per_week,
      d.change_failure_rate,
      d.lead_time_hours,
      d.cycle_time_hours,
      d.mttr_hours,
      d.mttr_sample_size,
      p.review_hours,
      p.review_sample_size,
      p.awaiting_review,
      p.coding_hours,
      p.coding_sample_size,
      d.deploy_hours,
      d.deploy_sample_size
    FROM deployment_stats AS d
    CROSS JOIN pull_request_stats AS p
    CROSS JOIN window AS w
  )
  SELECT
    combined.*,
    CASE
      WHEN total_deployments = 0 THEN NULL
      WHEN deploys_per_day >= 1 THEN 'Elite'
      WHEN deploys_per_day >= 1.0 / 7 THEN 'High'
      WHEN deploys_per_day >= 1.0 / 30 THEN 'Medium'
      ELSE 'Low'
    END AS frequency_benchmark,
    CASE
      WHEN lead_time_hours IS NULL THEN NULL
      WHEN lead_time_hours < 24 THEN 'Elite'
      WHEN lead_time_hours < 168 THEN 'High'
      WHEN lead_time_hours < 720 THEN 'Medium'
      ELSE 'Low'
    END AS lead_time_benchmark,
    CASE
      WHEN change_failure_rate IS NULL THEN NULL
      WHEN change_failure_rate <= 15 THEN 'Elite'
      WHEN change_failure_rate <= 30 THEN 'High'
      WHEN change_failure_rate <= 45 THEN 'Medium'
      ELSE 'Low'
    END AS change_failure_benchmark,
    CASE
      WHEN mttr_hours IS NULL THEN NULL
      WHEN mttr_hours < 1 THEN 'Elite'
      WHEN mttr_hours < 24 THEN 'High'
      WHEN mttr_hours < 168 THEN 'Medium'
      ELSE 'Low'
    END AS mttr_benchmark,
    CASE
      WHEN cycle_time_hours IS NULL THEN NULL
      WHEN cycle_time_hours < 24 THEN 'Elite'
      WHEN cycle_time_hours < 168 THEN 'High'
      WHEN cycle_time_hours < 720 THEN 'Medium'
      ELSE 'Low'
    END AS cycle_time_benchmark,
    CASE
      WHEN review_hours IS NULL AND coding_hours IS NULL AND deploy_hours IS NULL THEN NULL
      WHEN review_hours IS NOT NULL
        AND (coding_hours IS NULL OR review_hours >= coding_hours)
        AND (deploy_hours IS NULL OR review_hours >= deploy_hours) THEN 'Review'
      WHEN coding_hours IS NOT NULL
        AND (deploy_hours IS NULL OR coding_hours >= deploy_hours) THEN 'Coding'
      ELSE 'Deploy'
    END AS bottleneck_stage
  FROM combined
`;

function asLevel(value: string | null): PerformanceLevel | null {
  if (value === "Elite" || value === "High" || value === "Medium" || value === "Low") {
    return value;
  }
  return null;
}

function asStage(value: string | null): CycleStage | null {
  if (value === "Coding" || value === "Review" || value === "Deploy") {
    return value;
  }
  return null;
}

function hoursText(hours: number): string {
  return `${hours.toFixed(1)} hours`;
}

function frequencyRecommendation(row: MetricsRow, squadName?: string): string {
  const subject = squadName ?? "The organization";
  const level = asLevel(row.frequency_benchmark);
  if (row.total_deployments === 0 || row.deploys_per_week == null || level == null) {
    return `${subject} has no production deployments in the last 30 days. Record deploys before tuning this metric.`;
  }
  if (level === "Elite") {
    return `${subject} deploys at least daily. Keep each release small enough that this pace stays routine.`;
  }
  if (level === "High") {
    return `${subject} ships ${row.deploys_per_week} successful deploys per week. Elite teams deploy at least once a day, so split batches into smaller releases.`;
  }
  if (level === "Medium") {
    return `${subject} deploys less than weekly. Put one production release on the calendar each week, then shorten the gap.`;
  }
  return `${subject} deploys less than once a month. Start with a scheduled weekly production release.`;
}

function leadTimeRecommendation(row: MetricsRow, squadName?: string): string {
  const subject = squadName ?? "Lead time";
  const level = asLevel(row.lead_time_benchmark);
  if (row.lead_time_hours == null || level == null) {
    return "Lead time needs both a pull request open time and a deploy time.";
  }
  if (level === "Elite") {
    return `${subject} reaches production in under a day. Keep changes small enough to stay on that path.`;
  }
  if (level === "High") {
    return `${subject} takes ${hoursText(row.lead_time_hours)} from pull request open to production. Most of that wait is before merge, so limit pull request size and review the slowest squad the same day.`;
  }
  if (level === "Medium") {
    return `${subject} takes more than a week to reach production. Clear the open pull request queue before starting more work.`;
  }
  return `${subject} takes more than a month to reach production. Pause new feature work until the oldest changes ship.`;
}

function changeFailureRecommendation(row: MetricsRow, squadName?: string): string {
  const subject = squadName ?? "Change failure rate";
  const level = asLevel(row.change_failure_benchmark);
  if (row.change_failure_rate == null || level == null) {
    return "Change failure rate needs at least one deployment in the window.";
  }
  if (level === "Elite") {
    return `${subject} is ${row.change_failure_rate}%, inside the elite band of 15% or lower. Keep each failed deploy tied to a recovery timestamp.`;
  }
  if (level === "High") {
    return `${subject} is ${row.change_failure_rate}%. More than 15% of deploys fail. Add a pre-production check for the services that fail most often.`;
  }
  if (level === "Medium") {
    return `${subject} is ${row.change_failure_rate}%. Slow the release until the failing services have a check that catches the last class of incidents.`;
  }
  return `${subject} is ${row.change_failure_rate}%. Stop feature deploys for the failing service and fix the release path before shipping more changes.`;
}

function mttrRecommendation(row: MetricsRow, squadName?: string): string {
  const subject = squadName ?? "Recovery";
  const level = asLevel(row.mttr_benchmark);
  if (row.mttr_hours == null || level == null) {
    return `${subject} has no failed deployments in this window, so recovery time is not measurable yet.`;
  }
  if (level === "Elite") {
    return `${subject} restores a failed deploy in under an hour. Keep the rollback path rehearsed.`;
  }
  if (level === "High") {
    return `${subject} takes ${hoursText(row.mttr_hours)} after a failed deploy. Make rollback the default response before a deeper fix.`;
  }
  if (level === "Medium") {
    return `${subject} takes more than a day to restore service. Name an owner and a documented rollback for each service.`;
  }
  return `${subject} takes more than a week to restore service. Treat open incidents as the top priority until the last one is closed.`;
}

function cycleTimeRecommendation(row: MetricsRow, squadName?: string): string {
  const subject = squadName ?? "Cycle time";
  const level = asLevel(row.cycle_time_benchmark);
  if (row.cycle_time_hours == null || level == null) {
    return "Cycle time needs a pull request open time and a merge time.";
  }
  if (level === "Elite") {
    return `${subject} merges in under a day. Watch the squad whose wait for a first review starts to climb.`;
  }
  if (level === "High") {
    return `${subject} is ${hoursText(row.cycle_time_hours)} from open to merge. That range points at review delay before it points at the deploy pipeline.`;
  }
  if (level === "Medium") {
    return `${subject} is longer than a week. Cap open pull requests per author so review is not competing with new work.`;
  }
  return `${subject} is longer than a month. Merge or close the oldest pull requests before opening new ones.`;
}

function stageHours(row: MetricsRow, stage: CycleStage): number | null {
  if (stage === "Coding") return row.coding_hours;
  if (stage === "Review") return row.review_hours;
  return row.deploy_hours;
}

function bottleneckRecommendation(row: MetricsRow, squadName?: string, slowestSquad?: string): string {
  const stage = asStage(row.bottleneck_stage);
  const hours = stage == null ? null : stageHours(row, stage);
  const where = squadName ? ` in ${squadName}` : "";
  if (stage == null || hours == null) {
    return "Not enough timestamps to compare Coding, Review, and Deploy.";
  }
  if (hours < 24) {
    return `${stage} is the longest stage${where} at ${hoursText(hours)}. Every stage still finishes inside a day.`;
  }
  if (stage === "Review") {
    const queue =
      row.awaiting_review > 0
        ? ` ${row.awaiting_review} pull request${row.awaiting_review === 1 ? " is" : "s are"} still waiting for a first review.`
        : "";
    const owner = slowestSquad ? ` ${slowestSquad} is where that wait piles up.` : "";
    return `Review is the longest stage${where} at ${hoursText(hours)}, from open to first review.${queue}${owner} Add reviewer capacity and split changes above a few hundred lines.`;
  }
  if (stage === "Coding") {
    return `Coding is the longest stage${where} at ${hoursText(hours)}, from the first review until merge. Shrink the follow-up a review sends back to the author.`;
  }
  return `Deploy is the longest stage${where} at ${hoursText(hours)}, from merge to production. Automate the release so a merged change does not wait on a manual deploy.`;
}

function toMetrics(row: MetricsRow, squadName?: string): DoraMetrics {
  return {
    deployment_frequency: {
      value: row.deploys_per_week,
      unit: "per_week",
      benchmark: asLevel(row.frequency_benchmark),
      recommendation: frequencyRecommendation(row, squadName),
      basis: "Count of successful production deployments over the last 30 days, also expressed per day.",
      successful_deployments: row.successful_deployments,
      total_deployments: row.total_deployments,
      per_day: row.deploys_per_day,
      per_week: row.deploys_per_week,
    },
    lead_time: {
      value: row.lead_time_hours,
      unit: "hours",
      benchmark: asLevel(row.lead_time_benchmark),
      recommendation: leadTimeRecommendation(row, squadName),
      basis: "Average hours from pr_opened_at to deployed_at. first_commit_at is not stored.",
    },
    change_failure_rate: {
      value: row.change_failure_rate,
      unit: "percent",
      benchmark: asLevel(row.change_failure_benchmark),
      recommendation: changeFailureRecommendation(row, squadName),
      basis: "Failed deployments divided by total deployments, times 100.",
    },
    mttr: {
      value: row.mttr_hours,
      unit: "hours",
      benchmark: asLevel(row.mttr_benchmark),
      recommendation: mttrRecommendation(row, squadName),
      basis: "Average hours from deployed_at to incident_resolved_at on failed deployments. The failed deploy is the incident open.",
    },
    cycle_time: {
      value: row.cycle_time_hours,
      unit: "hours",
      benchmark: asLevel(row.cycle_time_benchmark),
      recommendation: cycleTimeRecommendation(row, squadName),
      basis: "Average hours from pr_opened_at to pr_merged_at.",
    },
  };
}

function toBottleneck(row: MetricsRow, squadName?: string, slowestSquad?: string): Bottleneck {
  const stage = asStage(row.bottleneck_stage);
  return {
    stage,
    hours: stage == null ? null : stageHours(row, stage),
    awaiting_review: row.awaiting_review,
    stages: [
      { stage: "Coding", hours: row.coding_hours, sample_size: row.coding_sample_size },
      { stage: "Review", hours: row.review_hours, sample_size: row.review_sample_size },
      { stage: "Deploy", hours: row.deploy_hours, sample_size: row.deploy_sample_size },
    ],
    recommendation: bottleneckRecommendation(row, squadName, slowestSquad),
  };
}

function slowestReviewSquad(squads: SquadMetrics[]): string | undefined {
  const ranked = squads
    .map((squad) => ({
      name: squad.squad_name,
      hours: squad.bottleneck.stages.find((stage) => stage.stage === "Review")?.hours ?? null,
    }))
    .filter((squad): squad is { name: string; hours: number } => squad.hours != null)
    .sort((left, right) => right.hours - left.hours);
  return ranked[0]?.name;
}

const WINDOW_FILTER = "julianday(deployed_at) >= julianday('now', '-30 days')";

export const METRIC_QUERIES: MetricQuery[] = [
  {
    id: "deployment-frequency",
    title: "Deployment frequency",
    summary:
      "Successful production deployments over 30 days, expressed per day and per week. Elite is at least daily, High is at least weekly, Medium is at least monthly.",
    sql: `
SELECT
  COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful_deployments,
  COUNT(*) AS total_deployments,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    ELSE ROUND(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) / 30.0, 2)
  END AS deploys_per_day,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    ELSE ROUND(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) * 7.0 / 30.0, 2)
  END AS deploys_per_week,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    WHEN SUM(CASE WHEN status = 'success' THEN 1.0 ELSE 0 END) / 30.0 >= 1 THEN 'Elite'
    WHEN SUM(CASE WHEN status = 'success' THEN 1.0 ELSE 0 END) / 30.0 >= 1.0 / 7 THEN 'High'
    WHEN SUM(CASE WHEN status = 'success' THEN 1.0 ELSE 0 END) / 30.0 >= 1.0 / 30 THEN 'Medium'
    ELSE 'Low'
  END AS frequency_benchmark
FROM deployments
WHERE ${WINDOW_FILTER};
`.trim(),
  },
  {
    id: "lead-time",
    title: "Lead time for changes",
    summary:
      "Average hours from pr_opened_at to deployed_at. first_commit_at is not stored. Elite is under 24 hours, High under 7 days, Medium under 30 days.",
    sql: `
SELECT
  ROUND(AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0), 1) AS lead_time_hours,
  CASE
    WHEN AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0) IS NULL THEN NULL
    WHEN AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0) < 24 THEN 'Elite'
    WHEN AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0) < 168 THEN 'High'
    WHEN AVG((julianday(deployed_at) - julianday(pr_opened_at)) * 24.0) < 720 THEN 'Medium'
    ELSE 'Low'
  END AS lead_time_benchmark
FROM deployments
WHERE ${WINDOW_FILTER};
`.trim(),
  },
  {
    id: "change-failure-rate",
    title: "Change failure rate",
    summary: "Failed deployments divided by total deployments, times 100. Elite is 15% or lower.",
    sql: `
SELECT
  ROUND(
    CASE
      WHEN COUNT(*) = 0 THEN NULL
      ELSE 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*)
    END,
    1
  ) AS change_failure_rate,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    WHEN 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*) <= 15 THEN 'Elite'
    WHEN 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*) <= 30 THEN 'High'
    WHEN 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*) <= 45 THEN 'Medium'
    ELSE 'Low'
  END AS change_failure_benchmark
FROM deployments
WHERE ${WINDOW_FILTER};
`.trim(),
  },
  {
    id: "mttr",
    title: "Mean time to recovery",
    summary:
      "Average hours from a failed deploy to incident_resolved_at. The failed deployment is the incident open. Elite is under 1 hour.",
    sql: `
SELECT
  ROUND(AVG(
    CASE
      WHEN status = 'failed'
      THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
    END
  ), 1) AS mttr_hours,
  CASE
    WHEN AVG(
      CASE
        WHEN status = 'failed'
        THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
      END
    ) IS NULL THEN NULL
    WHEN AVG(
      CASE
        WHEN status = 'failed'
        THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
      END
    ) < 1 THEN 'Elite'
    WHEN AVG(
      CASE
        WHEN status = 'failed'
        THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
      END
    ) < 24 THEN 'High'
    WHEN AVG(
      CASE
        WHEN status = 'failed'
        THEN (julianday(incident_resolved_at) - julianday(deployed_at)) * 24.0
      END
    ) < 168 THEN 'Medium'
    ELSE 'Low'
  END AS mttr_benchmark
FROM deployments
WHERE ${WINDOW_FILTER};
`.trim(),
  },
  {
    id: "bottleneck",
    title: "Cycle time stages and bottleneck",
    summary:
      "Coding is first review to merge. Review is open to first review, and pull requests still waiting count their age. Deploy is merge to production. The bottleneck is the stage with the most hours.",
    sql: `
WITH pull_request_rows AS (
  SELECT *
  FROM pull_requests
  WHERE julianday(opened_at) >= julianday('now', '-30 days')
),
deployment_rows AS (
  SELECT *
  FROM deployments
  WHERE julianday(deployed_at) >= julianday('now', '-30 days')
),
stages AS (
  SELECT
    ROUND(AVG(
      CASE
        WHEN first_review_at IS NOT NULL AND merged_at IS NOT NULL
          THEN (unixepoch(merged_at) - unixepoch(first_review_at)) / 3600.0
      END
    ), 1) AS coding_hours,
    ROUND(AVG(
      CASE
        WHEN first_review_at IS NOT NULL
          THEN (julianday(first_review_at) - julianday(opened_at)) * 24.0
        WHEN merged_at IS NULL
          THEN (julianday('now') - julianday(opened_at)) * 24.0
      END
    ), 1) AS review_hours,
    (
      SELECT ROUND(AVG((unixepoch(deployed_at) - unixepoch(pr_merged_at)) / 3600.0), 1)
      FROM deployment_rows
    ) AS deploy_hours,
    (
      SELECT ROUND(AVG((julianday(pr_merged_at) - julianday(pr_opened_at)) * 24.0), 1)
      FROM deployment_rows
    ) AS cycle_time_hours
  FROM pull_request_rows
)
SELECT
  coding_hours,
  review_hours,
  deploy_hours,
  cycle_time_hours,
  CASE
    WHEN review_hours IS NULL AND coding_hours IS NULL AND deploy_hours IS NULL THEN NULL
    WHEN review_hours IS NOT NULL
      AND (coding_hours IS NULL OR review_hours >= coding_hours)
      AND (deploy_hours IS NULL OR review_hours >= deploy_hours) THEN 'Review'
    WHEN coding_hours IS NOT NULL
      AND (deploy_hours IS NULL OR coding_hours >= deploy_hours) THEN 'Coding'
    ELSE 'Deploy'
  END AS bottleneck_stage
FROM stages;
`.trim(),
  },
  {
    id: "overall-query",
    title: "Overall query executed by the API",
    summary: "This is the statement that produces the organization rollup, including every benchmark CASE.",
    sql: OVERALL_SQL.trim(),
  },
  {
    id: "squad-query",
    title: "Squad query executed by the API",
    summary: "This is the statement that produces one row per squad. The metric expressions match the overall query.",
    sql: METRICS_SQL.trim(),
  },
];

export function getMetrics(): MetricsResponse {
  const db = getDb();
  const squadRows = db.prepare(METRICS_SQL).all() as MetricsRow[];
  const overallRow = db.prepare(OVERALL_SQL).get() as MetricsRow;
  const latest = db.prepare("SELECT MAX(deployed_at) AS latest FROM deployments").get() as {
    latest: string | null;
  };
  const squads = squadRows.map((row) => {
    const squadName = row.squad_name ?? "Unknown";
    return {
      squad_name: squadName,
      metrics: toMetrics(row, squadName),
      bottleneck: toBottleneck(row, squadName),
    };
  });

  return {
    window_days: overallRow.window_days,
    generated_at: latest.latest ?? "",
    stage_definitions: STAGE_DEFINITIONS,
    queries: METRIC_QUERIES,
    overall: {
      metrics: toMetrics(overallRow),
      bottleneck: toBottleneck(overallRow, undefined, slowestReviewSquad(squads)),
    },
    squads,
  };
}
