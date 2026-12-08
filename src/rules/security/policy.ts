import { join } from "node:path";

import { readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const CANDIDATES = ["SECURITY.md", "security.md", ".github/SECURITY.md"];

export const securityPolicyRule: Rule = {
  id: "security/policy",
  title: "Security policy",
  category: "security",
  weight: 6,
  async run({ root }) {
    for (const candidate of CANDIDATES) {
      if ((await readText(join(root, candidate))) !== undefined) {
        return { status: "pass", findings: [] };
      }
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No SECURITY.md found.",
          fix: "Add a security policy with a private reporting channel.",
        },
      ],
    };
  },
};
