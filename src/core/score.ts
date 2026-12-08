import { CATEGORY_LABELS, CATEGORY_ORDER } from "./types";
import type { Category, CategoryScore, ReportCounts, RuleResult, RuleStatus } from "./types";

const STATUS_VALUE: Record<RuleStatus, number | null> = {
  pass: 1,
  warn: 0.5,
  fail: 0,
  skip: null,
};

export interface ScoreResult {
  score: number;
  categories: CategoryScore[];
  counts: ReportCounts;
}

export function scoreResults(results: RuleResult[]): ScoreResult {
  const buckets = new Map<Category, { earned: number; max: number }>();
  const statuses = new Map<Category, RuleStatus>();
  for (const category of CATEGORY_ORDER) {
    buckets.set(category, { earned: 0, max: 0 });
    statuses.set(category, "skip");
  }

  const counts: ReportCounts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  let earned = 0;
  let max = 0;

  for (const result of results) {
    counts[result.status] += 1;
    const value = STATUS_VALUE[result.status];
    if (value === null) continue;

    const bucket = buckets.get(result.category);
    if (!bucket) continue;

    const points = result.weight * value;
    bucket.earned += points;
    bucket.max += result.weight;
    earned += points;
    max += result.weight;

    const current = statuses.get(result.category) ?? "skip";
    if (result.status === "fail") {
      statuses.set(result.category, "fail");
    } else if (result.status === "warn" && current !== "fail") {
      statuses.set(result.category, "warn");
    } else if (result.status === "pass" && current === "skip") {
      statuses.set(result.category, "pass");
    }
  }

  const categories = CATEGORY_ORDER.map((category) => {
    const bucket = buckets.get(category) ?? { earned: 0, max: 0 };
    return {
      category,
      label: CATEGORY_LABELS[category],
      status: statuses.get(category) ?? "skip",
      earned: round(bucket.earned),
      max: round(bucket.max),
      percent: bucket.max === 0 ? 100 : Math.round((bucket.earned / bucket.max) * 100),
    };
  });

  return {
    score: max === 0 ? 0 : Math.round((earned / max) * 100),
    categories,
    counts,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
