import { closeDb, getDb, type DeploymentStatus } from "../src/lib/db.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RNG_SEED = 20261127;

type SquadProfile = "healthy" | "review-bottleneck";

interface Squad {
  name: string;
  services: readonly string[];
  authors: readonly string[];
  profile: SquadProfile;
}

interface DeploymentSeed {
  squad_name: string;
  service_name: string;
  pr_opened_at: string;
  pr_merged_at: string;
  deployed_at: string;
  status: DeploymentStatus;
  incident_resolved_at: string | null;
}

interface PullRequestSeed {
  squad_name: string;
  author: string;
  opened_at: string;
  first_review_at: string | null;
  merged_at: string | null;
  lines_changed: number;
}

const SQUADS: readonly Squad[] = [
  {
    name: "Checkout",
    services: ["checkout-api", "checkout-web", "cart-service"],
    authors: ["ana.silva", "bruno.costa", "carla.mendes"],
    profile: "healthy",
  },
  {
    name: "Catalog",
    services: ["catalog-api", "search-service", "product-sync"],
    authors: ["diego.alves", "elena.rocha", "felipe.nunes"],
    profile: "healthy",
  },
  {
    name: "Payments",
    services: ["payments-api", "billing-service", "fraud-service"],
    authors: ["gabriela.lima", "henrique.souza", "iris.martins"],
    profile: "review-bottleneck",
  },
];

const DEPLOYMENTS_PER_SQUAD = 10;
const PULL_REQUESTS_PER_SQUAD = 10;
const PAYMENTS_UNREVIEWED = 3;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function between(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function slot(
  rng: () => number,
  index: number,
  count: number,
  startMs: number,
  endMs: number,
): number {
  if (endMs <= startMs) {
    throw new Error(`Empty time window: ${new Date(startMs).toISOString()} .. ${new Date(endMs).toISOString()}`);
  }
  return startMs + ((index + rng()) / count) * (endMs - startMs);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function hoursBetween(startIso: string, endIso: string): number {
  return (Date.parse(endIso) - Date.parse(startIso)) / HOUR_MS;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function buildDeployments(rng: () => number, now: number): DeploymentSeed[] {
  const windowStart = now - 30 * DAY_MS;
  const rows: DeploymentSeed[] = [];

  for (const squad of SQUADS) {
    const bottleneck = squad.profile === "review-bottleneck";
    const latestOpen = now - (bottleneck ? 7 : 2) * DAY_MS;

    for (let index = 0; index < DEPLOYMENTS_PER_SQUAD; index += 1) {
      const openedMs = slot(rng, index, DEPLOYMENTS_PER_SQUAD, windowStart, latestOpen);
      const cycleHours = bottleneck ? between(rng, 72, 144) : between(rng, 5, 20);
      const deployLagHours = between(rng, 0.25, 2);
      const mergedMs = openedMs + cycleHours * HOUR_MS;
      const deployedMs = mergedMs + deployLagHours * HOUR_MS;
      const failed = index === 4;
      const recoveryHours = failed ? between(rng, 0.5, 4) : 0;

      rows.push({
        squad_name: squad.name,
        service_name: squad.services[index % squad.services.length] ?? squad.services[0],
        pr_opened_at: iso(openedMs),
        pr_merged_at: iso(mergedMs),
        deployed_at: iso(deployedMs),
        status: failed ? "failed" : "success",
        incident_resolved_at: failed ? iso(deployedMs + recoveryHours * HOUR_MS) : null,
      });
    }
  }

  return rows;
}

function buildPullRequests(rng: () => number, now: number): PullRequestSeed[] {
  const windowStart = now - 30 * DAY_MS;
  const rows: PullRequestSeed[] = [];

  for (const squad of SQUADS) {
    const bottleneck = squad.profile === "review-bottleneck";
    const mergedCount = bottleneck
      ? PULL_REQUESTS_PER_SQUAD - PAYMENTS_UNREVIEWED
      : PULL_REQUESTS_PER_SQUAD;

    for (let index = 0; index < mergedCount; index += 1) {
      const latestOpen = now - (bottleneck ? 8 : 2) * DAY_MS;
      const openedMs = slot(rng, index, mergedCount, windowStart, latestOpen);
      const reviewWaitHours = bottleneck ? between(rng, 48, 120) : between(rng, 0.4, 6);
      const reviewToMergeHours = bottleneck ? between(rng, 1, 8) : between(rng, 1, 10);
      const reviewedMs = openedMs + reviewWaitHours * HOUR_MS;
      const mergedMs = reviewedMs + reviewToMergeHours * HOUR_MS;
      const lines = bottleneck
        ? Math.round(between(rng, 280, 900))
        : Math.round(rng() < 0.15 ? between(rng, 180, 360) : between(rng, 18, 160));

      rows.push({
        squad_name: squad.name,
        author: squad.authors[index % squad.authors.length] ?? squad.authors[0],
        opened_at: iso(openedMs),
        first_review_at: iso(reviewedMs),
        merged_at: iso(mergedMs),
        lines_changed: lines,
      });
    }

    if (!bottleneck) {
      continue;
    }

    for (let index = 0; index < PAYMENTS_UNREVIEWED; index += 1) {
      const openedMs = slot(rng, index, PAYMENTS_UNREVIEWED, now - 6 * DAY_MS, now - DAY_MS);
      rows.push({
        squad_name: squad.name,
        author: squad.authors[index % squad.authors.length] ?? squad.authors[0],
        opened_at: iso(openedMs),
        first_review_at: null,
        merged_at: null,
        lines_changed: Math.round(between(rng, 320, 850)),
      });
    }
  }

  return rows;
}

function assertInWindow(label: string, timestamp: string, now: number): void {
  const ms = Date.parse(timestamp);
  const oldest = now - 30 * DAY_MS;
  if (ms < oldest || ms > now) {
    throw new Error(`${label} is outside the last 30 days: ${timestamp}`);
  }
}

function assertDataset(deployments: DeploymentSeed[], pullRequests: PullRequestSeed[], now: number): void {
  if (deployments.length + pullRequests.length !== 60) {
    throw new Error(`Expected 60 records, built ${deployments.length + pullRequests.length}.`);
  }

  for (const row of deployments) {
    assertInWindow(`${row.squad_name} deployment opened`, row.pr_opened_at, now);
    assertInWindow(`${row.squad_name} deployment merged`, row.pr_merged_at, now);
    assertInWindow(`${row.squad_name} deployment deployed`, row.deployed_at, now);
    if (row.incident_resolved_at) {
      assertInWindow(`${row.squad_name} incident resolved`, row.incident_resolved_at, now);
    }
  }

  for (const row of pullRequests) {
    assertInWindow(`${row.squad_name} pull request opened`, row.opened_at, now);
    if (row.first_review_at) {
      assertInWindow(`${row.squad_name} first review`, row.first_review_at, now);
    }
    if (row.merged_at) {
      assertInWindow(`${row.squad_name} pull request merged`, row.merged_at, now);
    }
  }

  const reviewWaits = new Map<string, number[]>();
  for (const row of pullRequests) {
    if (!row.first_review_at) {
      continue;
    }
    const waits = reviewWaits.get(row.squad_name) ?? [];
    waits.push(hoursBetween(row.opened_at, row.first_review_at));
    reviewWaits.set(row.squad_name, waits);
  }

  const checkout = median(reviewWaits.get("Checkout") ?? []);
  const catalog = median(reviewWaits.get("Catalog") ?? []);
  const payments = median(reviewWaits.get("Payments") ?? []);
  if (checkout > 8 || catalog > 8 || payments < 48) {
    throw new Error(
      `Review bottleneck is not distinct enough (Checkout ${checkout.toFixed(1)}h, Catalog ${catalog.toFixed(1)}h, Payments ${payments.toFixed(1)}h).`,
    );
  }
}

function summarize(pullRequests: PullRequestSeed[]): void {
  console.log("Review wait and cycle time by squad (merged pull requests):");
  for (const squad of SQUADS) {
    const merged = pullRequests.filter((row) => row.squad_name === squad.name && row.merged_at && row.first_review_at);
    const waiting = pullRequests.filter((row) => row.squad_name === squad.name && row.first_review_at === null);
    const reviewWait = median(merged.map((row) => hoursBetween(row.opened_at, row.first_review_at as string)));
    const cycleTime = median(merged.map((row) => hoursBetween(row.opened_at, row.merged_at as string)));
    const waitingNote = waiting.length > 0 ? `, ${waiting.length} still awaiting first review` : "";
    console.log(
      `  ${squad.name.padEnd(10)} review wait ${reviewWait.toFixed(1)}h, cycle time ${cycleTime.toFixed(1)}h${waitingNote}`,
    );
  }
}

function seed(): void {
  const now = Date.now();
  const rng = createRng(RNG_SEED);
  const deployments = buildDeployments(rng, now);
  const pullRequests = buildPullRequests(rng, now);
  assertDataset(deployments, pullRequests, now);

  const db = getDb();
  db.exec("DELETE FROM deployments; DELETE FROM pull_requests;");
  const sequence = db
    .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
    .get();
  if (sequence) {
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('deployments', 'pull_requests')").run();
  }

  const insertDeployment = db.prepare(`
    INSERT INTO deployments (
      squad_name, service_name, pr_opened_at, pr_merged_at,
      deployed_at, status, incident_resolved_at
    ) VALUES (
      @squad_name, @service_name, @pr_opened_at, @pr_merged_at,
      @deployed_at, @status, @incident_resolved_at
    )
  `);
  const insertPullRequest = db.prepare(`
    INSERT INTO pull_requests (
      squad_name, author, opened_at, first_review_at, merged_at, lines_changed
    ) VALUES (
      @squad_name, @author, @opened_at, @first_review_at, @merged_at, @lines_changed
    )
  `);

  const write = db.transaction((nextDeployments: DeploymentSeed[], nextPullRequests: PullRequestSeed[]) => {
    for (const row of nextDeployments) {
      insertDeployment.run(row);
    }
    for (const row of nextPullRequests) {
      insertPullRequest.run(row);
    }
  });
  write(deployments, pullRequests);

  const counts = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM deployments) AS deployments,
         (SELECT COUNT(*) FROM pull_requests) AS pull_requests`,
    )
    .get() as { deployments: number; pull_requests: number };

  console.log(`Seeded ${counts.deployments} deployments and ${counts.pull_requests} pull requests.`);
  summarize(pullRequests);
}

try {
  seed();
} finally {
  closeDb();
}
