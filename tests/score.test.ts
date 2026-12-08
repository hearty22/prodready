import { describe, expect, it } from "vitest";

import { scoreResults } from "../src/core/score";
import type { Category, RuleResult, RuleStatus } from "../src/core/types";

function result(category: Category, weight: number, status: RuleStatus): RuleResult {
  return {
    ruleId: `${category}/${status}`,
    title: `${category} ${status}`,
    category,
    weight,
    status,
    findings: [],
  };
}

describe("scoreResults", () => {
  it("returns 100 when every rule passes", () => {
    const scored = scoreResults([result("build", 10, "pass"), result("tests", 20, "pass")]);
    expect(scored.score).toBe(100);
    expect(scored.counts).toEqual({ pass: 2, warn: 0, fail: 0, skip: 0 });
  });

  it("gives half weight to warnings", () => {
    const scored = scoreResults([result("build", 10, "pass"), result("tests", 10, "warn")]);
    expect(scored.score).toBe(75);
  });

  it("excludes skipped rules from the total", () => {
    const scored = scoreResults([result("build", 10, "pass"), result("operate", 10, "skip")]);
    expect(scored.score).toBe(100);
    expect(scored.counts.skip).toBe(1);
  });

  it("computes category scores", () => {
    const scored = scoreResults([result("security", 10, "fail"), result("security", 10, "pass")]);
    const security = scored.categories.find((category) => category.category === "security");
    expect(security).toMatchObject({ status: "fail", earned: 10, max: 20, percent: 50 });
  });
});
