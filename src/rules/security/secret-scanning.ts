import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";
import type { CiStep } from "../shared/ci-config";

const SECRET_SCAN_RUN_PATTERNS = [
  /\bgitleaks\b/i,
  /\btrufflehog\b/i,
  /\bdetect-secrets\s+scan\b/i,
  /\bsecretlint\b/i,
  /\bggshield\s+secret\s+scan\b/i,
];

const SECRET_SCAN_USES_PATTERN =
  /(?:gitleaks\/gitleaks-action|trufflesecurity\/trufflehog|secretlint\/|detect-secrets|ggshield|secret-detection\.gitlab-ci)/i;

function isSecretScanStep(step: CiStep): boolean {
  if (step.kind === "uses") {
    return SECRET_SCAN_USES_PATTERN.test(step.value);
  }
  return SECRET_SCAN_RUN_PATTERNS.some((pattern) => pattern.test(step.value));
}

export const secretScanningRule: Rule = {
  id: "security/secret-scanning",
  title: "Secret scanning in CI",
  category: "security",
  weight: 6,
  async run(context) {
    const fs = await getScanFs(context);
    const ci = await loadCiConfig(fs);
    const scanSteps = ci.steps.filter(isSecretScanStep);

    if (scanSteps.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No secret scanning step found in CI.",
            fix: "Run Gitleaks, TruffleHog, detect-secrets, or secretlint in CI to catch secrets before merge.",
          },
        ],
      };
    }

    if (scanSteps.every((step) => step.softFail)) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "Secret scanning runs in CI, but failures are ignored.",
            path: scanSteps[0]?.file,
            fix: "Remove continue-on-error, allow_failure, or '|| true' from the secret scanning step.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
