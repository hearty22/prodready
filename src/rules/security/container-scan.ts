import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";
import type { CiStep } from "../shared/ci-config";
import { findDockerfiles } from "../shared/docker";

const CONTAINER_SCAN_RUN_PATTERNS = [
  /\btrivy\s+(?:image|rootfs|config)\b/i,
  /\bgrype\b/i,
  /\bdocker\s+scout\b/i,
  /\bsnyk\s+container\s+(?:test|monitor)\b/i,
];

const CONTAINER_SCAN_USES_PATTERN =
  /(?:anchore\/scan-action|docker\/scout-action|trivy-action|trivy-task|grype|container-scanning\.gitlab-ci)/i;

function isContainerScanStep(step: CiStep): boolean {
  if (step.kind === "uses") {
    if (/aquasecurity\/trivy-action/i.test(step.value)) {
      const scanType = (step.inputs?.["scan-type"] ?? "image").trim().toLowerCase();
      return scanType === "image" || scanType === "rootfs" || scanType === "config";
    }
    if (/snyk\/actions/i.test(step.value)) {
      return /container/i.test(step.inputs?.command ?? "");
    }
    return CONTAINER_SCAN_USES_PATTERN.test(step.value);
  }
  return CONTAINER_SCAN_RUN_PATTERNS.some((pattern) => pattern.test(step.value));
}

export const containerScanRule: Rule = {
  id: "security/container-scan",
  title: "Container image scanning",
  category: "security",
  weight: 6,
  async run(context) {
    const fs = await getScanFs(context);
    const dockerfiles = findDockerfiles(fs.files);

    if (dockerfiles.length === 0) {
      return {
        status: "skip",
        findings: [
          {
            severity: "info",
            message: "No Dockerfile found; container scan check skipped.",
          },
        ],
      };
    }

    const ci = await loadCiConfig(fs);
    const scanSteps = ci.steps.filter(isContainerScanStep);

    if (scanSteps.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No container image vulnerability scan found in CI.",
            fix: "Run Trivy, Grype, Docker Scout, or Snyk Container in CI to scan built images.",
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
            message: "Container image scanning runs in CI, but failures are ignored.",
            path: scanSteps[0]?.file,
            fix: "Remove continue-on-error, allow_failure, or '|| true' from the container scan step.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
