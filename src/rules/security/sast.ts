import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";
import type { CiStep } from "../shared/ci-config";

const SAST_RUN_PATTERNS = [
  /\bsemgrep\b/i,
  /\bcodeql\s+database\s+(?:create|analyze)\b/i,
  /\bsonar-scanner\b/i,
  /\bsnyk\s+code(?:\s+test)?\b/i,
  /\bbandit\b/i,
  /\bgosec\b/i,
];

const SAST_USES_PATTERN =
  /(?:github\/codeql-action|semgrep\/semgrep(?:-action)?|returntocorp\/semgrep-action|sonarsource\/|sast\.gitlab-ci|semgrep-sast)/i;

function isSastStep(step: CiStep): boolean {
  if (step.kind === "uses") {
    if (/snyk\/actions/i.test(step.value)) {
      return /\bcode\b/i.test(step.inputs?.command ?? "");
    }
    return SAST_USES_PATTERN.test(step.value);
  }
  return SAST_RUN_PATTERNS.some((pattern) => pattern.test(step.value));
}

export const sastRule: Rule = {
  id: "security/sast",
  title: "Static analysis in CI",
  category: "security",
  weight: 8,
  async run(context) {
    const fs = await getScanFs(context);
    const ci = await loadCiConfig(fs);
    const sastSteps = ci.steps.filter(isSastStep);

    if (sastSteps.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No static analysis (SAST) step found in CI.",
            fix: "Run Semgrep, CodeQL, SonarQube, Snyk Code, Bandit, or gosec in CI.",
          },
        ],
      };
    }

    if (sastSteps.every((step) => step.softFail)) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "Static analysis runs in CI, but failures are ignored.",
            path: sastSteps[0]?.file,
            fix: "Remove continue-on-error, allow_failure, or '|| true' from the SAST step.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
