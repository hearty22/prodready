import { join } from "node:path";

import { pathExists } from "../../core/fs";
import type { Rule } from "../../core/types";

const DOCKERFILES = ["Dockerfile", "dockerfile"];

export const dockerignoreRule: Rule = {
  id: "build/dockerignore",
  title: "Docker build context",
  category: "build",
  weight: 4,
  async run({ root }) {
    let hasDockerfile = false;
    for (const candidate of DOCKERFILES) {
      if (await pathExists(join(root, candidate))) {
        hasDockerfile = true;
        break;
      }
    }

    if (!hasDockerfile) {
      return {
        status: "skip",
        findings: [
          {
            severity: "info",
            message: "No Dockerfile found; .dockerignore check skipped.",
          },
        ],
      };
    }

    if (await pathExists(join(root, ".dockerignore"))) {
      return { status: "pass", findings: [] };
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "Dockerfile exists but .dockerignore is missing.",
          fix: "Add .dockerignore to keep node_modules, .git, and build output out of the image context.",
        },
      ],
    };
  },
};
