import { join } from "node:path";

import { listFiles, readText } from "../../core/fs";
import type { Rule } from "../../core/types";

const SOURCE_EXTENSIONS = new Set([
  ".c",
  ".cc",
  ".cs",
  ".cpp",
  ".go",
  ".java",
  ".js",
  ".jsx",
  ".kt",
  ".php",
  ".py",
  ".rb",
  ".rs",
  ".ts",
  ".tsx",
]);

const TEST_MARKERS = [
  /#\[cfg\(test\)\]/,
  /#\[test\]/,
  /\bdef test_/,
  /\bfunc Test/,
  /\bdescribe\(/,
  /\bit\(/,
  /\btest\(/,
];

export const testsRule: Rule = {
  id: "tests/present",
  title: "Automated tests",
  category: "tests",
  weight: 16,
  async run({ root }) {
    const files = await listFiles(root);
    const testFiles = files.filter(
      (file) => /(^|\/)(tests?|__tests__)\//.test(file) || /\.(test|spec)\.[^.]+$/.test(file),
    );

    if (testFiles.length > 0) {
      return { status: "pass", findings: [] };
    }

    const sourceFiles = files.filter((file) => {
      const extension = file.slice(file.lastIndexOf("."));
      return SOURCE_EXTENSIONS.has(extension);
    });

    for (const file of sourceFiles) {
      const content = await readText(join(root, file));
      if (content && TEST_MARKERS.some((marker) => marker.test(content))) {
        return { status: "pass", findings: [] };
      }
    }

    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No test files or test annotations found.",
          fix: "Add unit or integration tests and a test script.",
        },
      ],
    };
  },
};
