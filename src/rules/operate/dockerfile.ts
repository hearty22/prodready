import { join } from "node:path";

import { readText } from "../../core/fs";
import type { Finding, Rule } from "../../core/types";

const CANDIDATES = ["Dockerfile", "dockerfile"];

export const dockerfileRule: Rule = {
  id: "operate/dockerfile",
  title: "Dockerfile hardening",
  category: "operate",
  weight: 8,
  async run({ root }) {
    let content: string | undefined;
    let path: string | undefined;

    for (const candidate of CANDIDATES) {
      content = await readText(join(root, candidate));
      if (content !== undefined) {
        path = candidate;
        break;
      }
    }

    if (content === undefined) {
      return {
        status: "skip",
        findings: [
          {
            severity: "info",
            message: "No Dockerfile found; image checks skipped.",
          },
        ],
      };
    }

    const findings: Finding[] = [];
    const hasNonRootUser = /^\s*USER\s+(?!root\b)/im.test(content);
    const stageCount = (content.match(/^\s*FROM\s+/gim) ?? []).length;

    if (!hasNonRootUser) {
      findings.push({
        severity: "error",
        message: "Dockerfile does not set a non-root USER.",
        path,
        fix: "Add a non-root USER before the final CMD.",
      });
    }

    if (stageCount < 2) {
      findings.push({
        severity: "warning",
        message: "Dockerfile does not use a multi-stage build.",
        path,
        fix: "Separate build and runtime stages to shrink the image.",
      });
    }

    if (findings.some((finding) => finding.severity === "error")) {
      return { status: "fail", findings };
    }

    if (findings.length > 0) {
      return { status: "warn", findings };
    }

    return { status: "pass", findings: [] };
  },
};
