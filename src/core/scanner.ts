import { scoreResults } from "./score";
import type { Report, Rule, RuleResult } from "./types";

export async function scan(root: string, rules: Rule[]): Promise<Report> {
  const results: RuleResult[] = [];

  for (const rule of rules) {
    try {
      const outcome = await rule.run({ root });
      results.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        weight: rule.weight,
        status: outcome.status,
        findings: outcome.findings,
      });
    } catch (error) {
      results.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        weight: rule.weight,
        status: "fail",
        findings: [
          {
            severity: "error",
            message: `Rule crashed: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      });
    }
  }

  return {
    root,
    ...scoreResults(results),
    results,
    generatedAt: new Date().toISOString(),
  };
}
