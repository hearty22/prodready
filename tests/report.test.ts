import { describe, expect, it } from "vitest";

import { renderJson, renderMarkdown, renderTerminal } from "../src/core/report";
import type { Report } from "../src/core/types";

describe("report rendering", () => {
  it("renders the score, category table, and rule results in Markdown", () => {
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

  it("highlights incomplete scans when filesystem errors occur", () => {
    const report: Report = {
      root: "/tmp/example",
      score: 70,
      incomplete: true,
      fsErrors: [
        { path: "restricted/dir", operation: "readdir", code: "EACCES", message: "denied" },
      ],
      categories: [
        {
          category: "security",
          label: "Security",
          status: "warn",
          earned: 5,
          max: 10,
          percent: 50,
        },
      ],
      results: [],
      counts: { pass: 0, warn: 1, fail: 0, skip: 0 },
      generatedAt: "2026-01-01T00:00:00.000Z",
    };

    expect(renderTerminal(report, "0.1.0")).toContain("Incomplete scan: 1 unreadable path(s)");
    expect(renderMarkdown(report, "0.1.0")).toContain("Incomplete scan");
    expect(renderMarkdown(report, "0.1.0")).toContain("`restricted/dir`");
  });

  it("preserves the JSON report contract", () => {
    const report: Report = {
      root: "/tmp/example",
      score: 50,
      incomplete: true,
      fsErrors: [
        { path: "restricted/dir", operation: "readdir", code: "EACCES", message: "denied" },
      ],
      categories: [
        { category: "build", label: "Build", status: "warn", earned: 5, max: 10, percent: 50 },
      ],
      results: [
        {
          ruleId: "build/ci",
          title: "CI workflow",
          category: "build",
          weight: 10,
          status: "warn",
          findings: [{ severity: "warning", message: "Example finding" }],
        },
      ],
      counts: { pass: 0, warn: 1, fail: 0, skip: 0 },
      generatedAt: "2026-01-01T00:00:00.000Z",
    };

    const parsed = JSON.parse(renderJson(report)) as Report;

    expect(Object.keys(parsed).sort()).toEqual([
      "categories",
      "counts",
      "fsErrors",
      "generatedAt",
      "incomplete",
      "results",
      "root",
      "score",
    ]);
    expect(Object.keys(parsed.results[0] ?? {}).sort()).toEqual([
      "category",
      "findings",
      "ruleId",
      "status",
      "title",
      "weight",
    ]);
    expect(Object.keys(parsed.categories[0] ?? {}).sort()).toEqual([
      "category",
      "earned",
      "label",
      "max",
      "percent",
      "status",
    ]);
    expect(parsed).toStrictEqual(report);
  });
});
