import { join } from "node:path";

import { listFiles, readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const AUDIT_PATTERN =
  /\b(?:pnpm|npm|yarn|bun)\s+audit\b|\bpip-audit\b|\bcargo\s+audit\b|\bgovulncheck\b|\bbundle\s+audit\b/i;

export const dependencyAuditRule: Rule = {
  id: "security/dependency-audit",
  title: "Dependency audit in CI",
  category: "security",
  weight: 8,
  async run({ root }) {
    const files = await listFiles(root);
    const workflows = files.filter((file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file));

    for (const file of workflows) {
      const content = await readText(join(root, file));
      if (content && AUDIT_PATTERN.test(content)) {
        return { status: "pass", findings: [] };
      }
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No dependency audit step found in CI.",
          fix: "Run pnpm audit, npm audit, pip-audit, cargo audit, or govulncheck in CI.",
        },
      ],
    };
  },
};
