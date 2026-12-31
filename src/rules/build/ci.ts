import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";
import type { CiStep } from "../shared/ci-config";

const TEST_RUN_PATTERNS = [
  /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?test(?::[\w:-]+)?\b/i,
  /\b(?:vitest|jest|mocha|ava|tap|pytest|py\.test|tox|nox|phpunit|rspec|minitest|ctest)\b/,
  /\b(?:playwright\s+test|cypress\s+run|node\s+--test)\b/,
  /\bpython(?:3)?\s+-m\s+(?:pytest|unittest)\b|\bmanage\.py\s+test\b/,
  /\bcargo\s+(?:test|nextest)\b/,
  /\bgo\s+test\b/,
  /\bdotnet\s+test\b/i,
  /\b(?:deno|swift)\s+test\b/,
  /\b(?:\.\/)?(?:mvn|mvnw)\s+[^\n]*\b(?:test|verify)\b/,
  /\b(?:\.\/)?(?:gradle|gradlew)\s+[^\n]*\b(?:test|check)\b/,
  /\b(?:bundle\s+exec\s+)?rake\s+test\b/,
  /\b(?:make|just|task)\s+(?:test|check)\b/,
];

const TEST_USES_PATTERN =
  /(?:cypress-io\/github-action|playwright|pytest|vitest|jest|vstest|dotnet.*test|go-test|cargo-test)/i;

function isTestStep(step: CiStep): boolean {
  if (step.kind === "uses") {
    return TEST_USES_PATTERN.test(step.value);
  }
  return TEST_RUN_PATTERNS.some((pattern) => pattern.test(step.value));
}

export const ciRule: Rule = {
  id: "build/ci",
  title: "CI workflow",
  category: "build",
  weight: 12,
  async run(context) {
    const fs = await getScanFs(context);
    const ci = await loadCiConfig(fs);

    if (ci.files.length === 0) {
      if (fs.fsErrors.some((err) => err.operation === "readdir")) {
        return {
          status: "warn",
          findings: [
            {
              severity: "warning",
              message: "No CI config found, and some directories could not be read.",
              path: fs.fsErrors[0]?.path,
              fix: "Fix directory permissions and ensure a CI pipeline is committed.",
            },
          ],
        };
      }

      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No CI pipeline configuration found.",
            fix: "Add a CI config (.github/workflows/ci.yml, .gitlab-ci.yml, .circleci/config.yml, azure-pipelines.yml, or bitbucket-pipelines.yml).",
          },
        ],
      };
    }

    if (ci.steps.length === 0 && ci.parseErrors.length > 0) {
      const firstError = ci.parseErrors[0]!;
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: `Invalid YAML in CI configuration: ${firstError.message}`,
            path: firstError.file,
            fix: "Fix the YAML syntax in the CI workflow.",
          },
        ],
      };
    }

    const testSteps = ci.steps.filter(isTestStep);

    if (testSteps.length === 0) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "CI exists but no active step runs tests.",
            path: ci.files[0],
            fix: "Add an active test step (e.g., pnpm test, pytest, cargo test, or go test).",
          },
        ],
      };
    }

    if (testSteps.every((step) => step.softFail)) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "CI runs tests, but test failures are ignored.",
            path: testSteps[0]?.file,
            fix: "Remove continue-on-error, allow_failure, or '|| true' from test steps.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
