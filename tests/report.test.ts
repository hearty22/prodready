import { describe, expect, it } from "vitest";

import { renderMarkdown } from "../src/core/report";
import type { Report } from "../src/core/types";

describe("renderMarkdown", () => {
  it("renders the score, category table, and rule results", () => {
    const report: Report = {
      root: "/tmp/example",
      score: 50,
      categories: [
        { category: "build", label: "Build", status: "warn", earned: 5, max: 10, percent: 50 },
        { category: "tests", label: "Tests", status: "skip", earned: 0, max: 0, percent: 100 },
      ],
      results: [
        {
          ruleId: "build/ci",
          title: "CI workflow",
          category: "build",
          weight: 10,
          status: "pass",
          findings: [],
        },
      ],
      counts: { pass: 1, warn: 0, fail: 0, skip: 0 },
      generatedAt: "2026-01-01T00:00:00.000Z",
    };

    const markdown = renderMarkdown(report, "0.1.0");

    expect(markdown).toContain("Score: 50/100");
    expect(markdown).toContain("| Build | 5/10 (50%) |");
    expect(markdown).toContain("| Tests | n/a |");
    expect(markdown).toContain("### ✓ CI workflow");
    expect(markdown).toContain("ProdReady v0.1.0");
  });
});
