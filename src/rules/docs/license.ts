import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";

const CANDIDATES = [
  "LICENSE",
  "LICENSE.md",
  "LICENSE.txt",
  "COPYING",
  "COPYING.md",
  "license",
  "license.md",
  "license.txt",
  "copying",
  "copying.md",
];

export const licenseRule: Rule = {
  id: "docs/license",
  title: "License file",
  category: "docs",
  weight: 4,
  async run(context) {
    const fs = await getScanFs(context);

    for (const candidate of CANDIDATES) {
      const content = await fs.readText(candidate);
      if (content !== undefined && content.trim().length > 0) {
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
