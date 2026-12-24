import { basename } from "node:path";

import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";
import type { CiStep } from "../shared/ci-config";

const SBOM_RUN_PATTERNS = [
  /\bsyft\b/i,
  /\bcdxgen\b/i,
  /\bcyclonedx(?:-bom|-npm|-py|-gomod)?\b/i,
  /\btrivy\b[^\n]*(?:--format|-f)(?:\s+|=)\s*(?:cyclonedx|spdx)\b/i,
  /\bdocker\s+sbom\b/i,
  /\bnpm\s+sbom\b/i,
];

const SBOM_USES_PATTERN = /(?:anchore\/sbom-action|cyclonedx|sbom-action|syft)/i;

function isSbomCandidate(file: string): boolean {
  const name = basename(file).toLowerCase();
  return (
    name.endsWith(".cdx.json") ||
    name.endsWith(".cdx.xml") ||
    name.endsWith(".spdx.json") ||
    name.endsWith(".spdx") ||
    name === "bom.json" ||
    name === "bom.xml" ||
    name === "sbom.json" ||
    name === "sbom.xml"
  );
}

function isValidSbom(file: string, content: string): boolean {
  const name = basename(file).toLowerCase();

  if (name.endsWith(".json")) {
    let doc: unknown;
    try {
      doc = JSON.parse(content);
    } catch {
      return false;
    }
    if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return false;
    const record = doc as Record<string, unknown>;
    if (record.bomFormat === "CycloneDX" && typeof record.specVersion === "string") {
      return true;
    }
    return typeof record.spdxVersion === "string" && record.spdxVersion.startsWith("SPDX-");
  }

  if (name.endsWith(".spdx")) {
    return /^SPDXVersion:\s*SPDX-/im.test(content) && /^SPDXID:\s*SPDXRef-/im.test(content);
  }

  return /<(?:bom|SpdxDocument)\b/i.test(content) && /cyclonedx|spdx/i.test(content);
}

function isSbomStep(step: CiStep): boolean {
  if (step.kind === "uses") {
    if (/aquasecurity\/trivy-action/i.test(step.value)) {
      return /\b(?:cyclonedx|spdx)\b/i.test(step.inputs?.format ?? "");
    }
    return SBOM_USES_PATTERN.test(step.value);
  }
  return SBOM_RUN_PATTERNS.some((pattern) => pattern.test(step.value));
}

export const sbomRule: Rule = {
  id: "security/sbom",
  title: "Software bill of materials",
  category: "security",
  weight: 6,
  async run(context) {
    const fs = await getScanFs(context);
    const invalidArtifacts: string[] = [];

    for (const file of fs.files) {
      if (!isSbomCandidate(file)) continue;
      const content = await fs.readText(file);
      if (content !== undefined && isValidSbom(file, content)) {
        return { status: "pass", findings: [] };
      }
      invalidArtifacts.push(file);
    }

    const ci = await loadCiConfig(fs);
    const sbomSteps = ci.steps.filter(isSbomStep);

    if (sbomSteps.length > 0) {
      if (sbomSteps.every((step) => step.softFail)) {
        return {
          status: "warn",
          findings: [
            {
              severity: "warning",
              message: "SBOM generation runs in CI, but failures are ignored.",
              path: sbomSteps[0]?.file,
              fix: "Remove continue-on-error, allow_failure, or '|| true' from the SBOM step.",
            },
          ],
        };
      }
      return { status: "pass", findings: [] };
    }

    if (invalidArtifacts.length > 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "Found an SBOM-named file without valid CycloneDX or SPDX metadata.",
            path: invalidArtifacts[0],
            fix: "Regenerate the SBOM in CycloneDX or SPDX format, or remove the invalid file.",
          },
        ],
      };
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No SBOM artifact found and no SBOM generation step in CI.",
          fix: "Generate a CycloneDX or SPDX SBOM in CI (for example with Syft, Trivy, or cdxgen), or commit a valid SBOM file.",
        },
      ],
    };
  },
};
