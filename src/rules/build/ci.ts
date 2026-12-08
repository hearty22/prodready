import { join } from "node:path";

import { listFiles, readText } from "../../core/fs";
import type { Rule } from "../../core/types";

export const ciRule: Rule = {
  id: "build/ci",
  title: "CI workflow",
  category: "build",
  weight: 12,
  async run({ root }) {
    const workflows = (await listFiles(root)).filter((file) =>
      /^\.github\/workflows\/.+\.ya?ml$/.test(file),
    );

    if (workflows.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No GitHub Actions workflow found.",
            fix: "Add .github/workflows/ci.yml with install, test, and build steps.",
          },
        ],
      };
    }

    const contents = await Promise.all(workflows.map((file) => readText(join(root, file))));
    const hasTests = contents.some((content) =>
      /\b(test|vitest|jest|pytest)\b/i.test(content ?? ""),
    );

    if (!hasTests) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "CI exists but no workflow runs tests.",
            path: workflows[0],
            fix: "Add a test step to the workflow.",
          },
        ],
      };
    }

    return { status: "pass", findings: [] };
  },
};
