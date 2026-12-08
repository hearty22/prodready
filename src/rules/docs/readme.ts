import { join } from "node:path";

import { readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const CANDIDATES = ["README.md", "README.markdown", "readme.md"];

export const readmeRule: Rule = {
  id: "docs/readme",
  title: "README has content",
  category: "docs",
  weight: 8,
  async run({ root }) {
    for (const candidate of CANDIDATES) {
      const content = await readText(join(root, candidate));
      if (!content) continue;

      if (content.trim().length < 200) {
        return {
          status: "warn",
          findings: [
            {
              severity: "warning",
              message: "README exists but has little content.",
              path: candidate,
              fix: "Document install, usage, and deployment.",
            },
          ],
        };
      }

      if (!/^#\s+/m.test(content)) {
        return {
          status: "warn",
          findings: [
            {
              severity: "warning",
              message: "README has no top-level heading.",
              path: candidate,
              fix: "Add a # heading with the project name.",
            },
          ],
        };
      }

      return { status: "pass", findings: [] };
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No README found in the repository root.",
          fix: "Add a README with install, usage, and deployment steps.",
        },
      ],
    };
  },
};
