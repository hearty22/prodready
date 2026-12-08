import { describe, expect, it } from "vitest";

import { scan } from "../src/core/scanner";
import type { Rule } from "../src/core/types";

describe("scan", () => {
  it("runs rules and builds a report", async () => {
    const rule: Rule = {
      id: "docs/readme",
      title: "README",
      category: "docs",
      weight: 10,
      run: () => ({ status: "pass", findings: [] }),
    };

    const report = await scan("/tmp/example", [rule]);

    expect(report.root).toBe("/tmp/example");
    expect(report.score).toBe(100);
    expect(report.results).toHaveLength(1);
  });

  it("turns a crashed rule into a failure", async () => {
    const rule: Rule = {
      id: "build/ci",
      title: "CI",
      category: "build",
      weight: 10,
      run: () => {
        throw new Error("boom");
      },
    };

    const report = await scan("/tmp/example", [rule]);

    expect(report.results[0]?.status).toBe("fail");
    expect(report.results[0]?.findings[0]?.message).toContain("boom");
  });
});
