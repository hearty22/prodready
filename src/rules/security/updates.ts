import { join } from "node:path";

import { readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const CANDIDATES = [
  ".github/dependabot.yml",
  ".github/dependabot.yaml",
  "renovate.json",
  ".renovaterc",
  ".renovaterc.json",
  "renovate.json5",
];

export const updatesRule: Rule = {
  id: "security/updates",
  title: "Dependency updates",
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
          message: "No automated dependency update config found.",
          fix: "Add Dependabot or Renovate to keep dependencies current.",
        },
      ],
    };
  },
};
