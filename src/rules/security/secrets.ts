import { join } from "node:path";

import { listFiles, readText } from "../../core/fs";
import type { Finding, Rule } from "../../core/types";

const PATTERNS = [
  { name: "AWS access key", regex: /AKIA[0-9A-Z]{16}/ },
  { name: "private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "GitHub token", regex: /gh[pousr]_[A-Za-z0-9_]{36,}/ },
  { name: "Slack token", regex: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "Stripe live key", regex: /sk_live_[0-9a-zA-Z]{24,}/ },
  {
    name: "generic secret assignment",
    regex: /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{12,}["']/i,
  },
];

const SKIP_EXTENSIONS = new Set([
  ".gif",
  ".jpeg",
  ".jpg",
  ".lock",
  ".map",
  ".pdf",
  ".png",
  ".svg",
  ".webp",
  ".zip",
]);

const SKIP_FILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "Cargo.lock",
  "go.sum",
]);

export const secretsRule: Rule = {
  id: "security/secrets",
  title: "No obvious secrets",
  category: "security",
  weight: 12,
  async run({ root }) {
    const files = await listFiles(root);
    const findings: Finding[] = [];

    for (const file of files) {
      if (SKIP_FILES.has(file)) continue;
      if (file.endsWith(".example") || file.endsWith(".sample") || file.endsWith(".template")) {
        continue;
      }

      const extension = file.slice(file.lastIndexOf("."));
      if (SKIP_EXTENSIONS.has(extension)) continue;

      const content = await readText(join(root, file));
      if (!content) continue;

      for (const pattern of PATTERNS) {
        if (!pattern.regex.test(content)) continue;
        findings.push({
          severity: "error",
          message: `Possible ${pattern.name} found.`,
          path: file,
          fix: "Remove the secret, rotate it, and load it from an environment variable.",
        });
        break;
      }

      if (findings.length >= 10) break;
    }

    if (findings.length > 0) {
      return { status: "fail", findings };
    }

    return { status: "pass", findings: [] };
  },
};
