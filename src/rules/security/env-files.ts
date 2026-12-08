import { basename } from "node:path";

import { listFiles } from "../../core/fs";
import type { Rule } from "../../core/types";

const FORBIDDEN = new Set([
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".env.test",
]);

export const envFilesRule: Rule = {
  id: "security/env-files",
  title: "No committed env files",
  category: "security",
  weight: 10,
  async run({ root }) {
    const files = await listFiles(root);
    const found = files.filter((file) => FORBIDDEN.has(basename(file)));

    if (found.length === 0) {
      return { status: "pass", findings: [] };
    }

    return {
      status: "fail",
      findings: found.map((file) => ({
        severity: "error",
        message: `Environment file found: ${file}.`,
        path: file,
        fix: "Remove it from the repository and document variables in .env.example.",
      })),
    };
  },
};
