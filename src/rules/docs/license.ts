import { join } from "node:path";

import { readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const CANDIDATES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING", "COPYING.md"];

export const licenseRule: Rule = {
  id: "docs/license",
  title: "License file",
  category: "docs",
  weight: 4,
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
          message: "No license file found.",
          fix: "Add a LICENSE file so others know how they can use the project.",
        },
      ],
    };
  },
};
