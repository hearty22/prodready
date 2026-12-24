import { basename } from "node:path";

import { getScanFs } from "../../core/fs";
import type { Rule } from "../../core/types";

const ALLOWED_ENV_TEMPLATES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.defaults",
  ".env.dist",
  ".env.schema",
]);

function isForbiddenEnvFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (lower === ".env") return true;
  if (!lower.startsWith(".env.")) return false;
  return !ALLOWED_ENV_TEMPLATES.has(lower);
}

export const envFilesRule: Rule = {
  id: "security/env-files",
  title: "No committed env files",
  category: "security",
  weight: 10,
  async run(context) {
    const fs = await getScanFs(context);
    const found = fs.files.filter((file) => isForbiddenEnvFile(basename(file)));

    if (found.length > 0) {
      return {
        status: "fail",
        findings: found.map((file) => ({
          severity: "error",
          message: `Environment file found: ${file}.`,
          path: file,
          fix: "Remove it from the repository and document variables in .env.example.",
        })),
      };
    }

    const unreadableDir = fs.fsErrors.find((err) => err.operation === "readdir");
    if (unreadableDir) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "Env-file scan incomplete: some directories could not be listed.",
            path: unreadableDir.path,
            fix: "Fix directory permissions so nested .env files can be checked.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
