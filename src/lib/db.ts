import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const DATA_DIR = path.join(process.cwd(), "data");
export const DB_PATH = path.join(DATA_DIR, "metrics.db");

export type DeploymentStatus = "success" | "failed";

export interface Deployment {
  id: number;
  squad_name: string;
  service_name: string;
  pr_opened_at: string;
  pr_merged_at: string;
  deployed_at: string;
  status: DeploymentStatus;
  incident_resolved_at: string | null;
}

export interface PullRequest {
  id: number;
  squad_name: string;
  author: string;
  opened_at: string;
  first_review_at: string | null;
  merged_at: string | null;
  lines_changed: number;
}

const globalForDb = globalThis as unknown as { sqlite?: Database.Database };

/**
 * ISO-8601 text timestamps so lexicographic comparisons match chronological order.
 * Deployments carry their own PR timestamps for cycle time; pull_requests carries
 * review timing. The tables are separate fact tables and are not foreign-keyed.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    squad_name TEXT NOT NULL,
    service_name TEXT NOT NULL,
    pr_opened_at TEXT NOT NULL,
    pr_merged_at TEXT NOT NULL,
    deployed_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
    incident_resolved_at TEXT,
    CHECK (pr_merged_at >= pr_opened_at),
    CHECK (deployed_at >= pr_merged_at),
    CHECK (
      (status = 'success' AND incident_resolved_at IS NULL) OR
      (status = 'failed' AND incident_resolved_at IS NOT NULL AND incident_resolved_at >= deployed_at)
    )
  );

  CREATE TABLE IF NOT EXISTS pull_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    squad_name TEXT NOT NULL,
    author TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    first_review_at TEXT,
    merged_at TEXT,
    lines_changed INTEGER NOT NULL,
    CHECK (lines_changed >= 0),
    CHECK (first_review_at IS NULL OR first_review_at >= opened_at),
    CHECK (
      merged_at IS NULL OR
      (first_review_at IS NOT NULL AND merged_at >= first_review_at)
    )
  );

  CREATE INDEX IF NOT EXISTS idx_deployments_squad_deployed
    ON deployments (squad_name, deployed_at);
  CREATE INDEX IF NOT EXISTS idx_pull_requests_squad_opened
    ON pull_requests (squad_name, opened_at);
`;

export function getDb(): Database.Database {
  if (!globalForDb.sqlite) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const database = new Database(DB_PATH);
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    database.exec(SCHEMA);
    globalForDb.sqlite = database;
  }

  return globalForDb.sqlite;
}

export function closeDb(): void {
  globalForDb.sqlite?.close();
  globalForDb.sqlite = undefined;
}
