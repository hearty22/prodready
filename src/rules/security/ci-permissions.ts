import { getScanFs } from "../../core/fs";
import type { Finding, Rule } from "../../core/types";
import { loadCiConfig } from "../shared/ci-config";

export const ciPermissionsRule: Rule = {
  id: "security/ci-permissions",
  title: "CI workflow permissions",
  category: "security",
  weight: 6,
  async run(context) {
    const fs = await getScanFs(context);
    const ci = await loadCiConfig(fs);

    if (ci.githubWorkflows.length === 0) {
      return {
        status: "skip",
        findings: [
          {
            severity: "info",
            message: "No GitHub Actions workflows found; permissions check skipped.",
          },
        ],
      };
    }

    const findings: Finding[] = ci.githubWorkflows
      .filter((workflow) => !workflow.hasPermissions)
      .map((workflow) => ({
        severity: "warning",
        message: "GitHub Actions workflow has no top-level permissions block.",
        path: workflow.file,
        fix: "Add top-level permissions (for example, permissions: contents: read) to grant only required access.",
      }));

    if (findings.length > 0) {
      return { status: "warn", findings };
    }

    return { status: "pass", findings: [] };
  },
};
