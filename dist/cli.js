#!/usr/bin/env node

// src/cli.ts
import { createRequire } from "module";
import { resolve } from "path";
import { parseArgs } from "util";

// src/core/report.ts
var STATUS_ICON = {
  pass: "\u2713",
  warn: "!",
  fail: "\u2717",
  skip: "-"
};
function renderTerminal(report, version) {
  const lines = [`ProdReady v${version}`, report.root, ""];
  for (const category of report.categories) {
    lines.push(`${categoryIcon(category)} ${category.label.padEnd(10)} ${formatScore(category)}`);
  }
  lines.push("");
  for (const result of report.results) {
    lines.push(`${STATUS_ICON[result.status]} ${result.title}`);
    for (const finding of result.findings) {
      lines.push(`    ${finding.message}`);
      if (finding.path) lines.push(`    at ${finding.path}`);
      if (finding.fix) lines.push(`    fix: ${finding.fix}`);
    }
  }
  lines.push("");
  lines.push(`Score: ${report.score}/100`);
  lines.push(
    `${report.counts.pass} passed, ${report.counts.warn} warnings, ${report.counts.fail} failed, ${report.counts.skip} skipped`
  );
  return lines.join("\n");
}
function renderJson(report) {
  return JSON.stringify(report, null, 2);
}
function renderMarkdown(report, version) {
  const lines = [
    "## ProdReady report",
    "",
    `**Score: ${report.score}/100** \xB7 ${report.counts.pass} passed \xB7 ${report.counts.warn} warnings \xB7 ${report.counts.fail} failed \xB7 ${report.counts.skip} skipped`,
    "",
    "| Category | Score |",
    "| --- | ---: |"
  ];
  for (const category of report.categories) {
    const score = category.max === 0 ? "n/a" : `${category.earned}/${category.max} (${category.percent}%)`;
    lines.push(`| ${category.label} | ${score} |`);
  }
  lines.push("");
  for (const result of report.results) {
    lines.push(`### ${STATUS_ICON[result.status]} ${result.title}`);
    if (result.findings.length === 0) {
      lines.push("");
      continue;
    }
    for (const finding of result.findings) {
      lines.push(`- ${finding.message}`);
      if (finding.path) lines.push(`  - Path: \`${finding.path}\``);
      if (finding.fix) lines.push(`  - Fix: ${finding.fix}`);
    }
    lines.push("");
  }
  lines.push(`<sub>ProdReady v${version}</sub>`);
  return lines.join("\n").trimEnd();
}
function categoryIcon(category) {
  return STATUS_ICON[category.status];
}
function formatScore(category) {
  if (category.max === 0) return "  n/a      (no rules)";
  return `${String(category.earned).padStart(4)}/${String(category.max).padEnd(3)} (${category.percent}%)`;
}

// src/core/types.ts
var CATEGORY_ORDER = ["build", "tests", "security", "operate", "docs"];
var CATEGORY_LABELS = {
  build: "Build",
  tests: "Tests",
  security: "Security",
  operate: "Operate",
  docs: "Docs"
};

// src/core/score.ts
var STATUS_VALUE = {
  pass: 1,
  warn: 0.5,
  fail: 0,
  skip: null
};
function scoreResults(results) {
  const buckets = /* @__PURE__ */ new Map();
  const statuses = /* @__PURE__ */ new Map();
  for (const category of CATEGORY_ORDER) {
    buckets.set(category, { earned: 0, max: 0 });
    statuses.set(category, "skip");
  }
  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  let earned = 0;
  let max = 0;
  for (const result of results) {
    counts[result.status] += 1;
    const value = STATUS_VALUE[result.status];
    if (value === null) continue;
    const bucket = buckets.get(result.category);
    if (!bucket) continue;
    const points = result.weight * value;
    bucket.earned += points;
    bucket.max += result.weight;
    earned += points;
    max += result.weight;
    const current = statuses.get(result.category) ?? "skip";
    if (result.status === "fail") {
      statuses.set(result.category, "fail");
    } else if (result.status === "warn" && current !== "fail") {
      statuses.set(result.category, "warn");
    } else if (result.status === "pass" && current === "skip") {
      statuses.set(result.category, "pass");
    }
  }
  const categories = CATEGORY_ORDER.map((category) => {
    const bucket = buckets.get(category) ?? { earned: 0, max: 0 };
    return {
      category,
      label: CATEGORY_LABELS[category],
      status: statuses.get(category) ?? "skip",
      earned: round(bucket.earned),
      max: round(bucket.max),
      percent: bucket.max === 0 ? 100 : Math.round(bucket.earned / bucket.max * 100)
    };
  });
  return {
    score: max === 0 ? 0 : Math.round(earned / max * 100),
    categories,
    counts
  };
}
function round(value) {
  return Math.round(value * 10) / 10;
}

// src/core/scanner.ts
async function scan(root, rules2) {
  const results = [];
  for (const rule of rules2) {
    try {
      const outcome = await rule.run({ root });
      results.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        weight: rule.weight,
        status: outcome.status,
        findings: outcome.findings
      });
    } catch (error) {
      results.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        weight: rule.weight,
        status: "fail",
        findings: [
          {
            severity: "error",
            message: `Rule crashed: ${error instanceof Error ? error.message : String(error)}`
          }
        ]
      });
    }
  }
  return {
    root,
    ...scoreResults(results),
    results,
    generatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// src/rules/build/ci.ts
import { join as join2 } from "path";

// src/core/fs.ts
import { readdir, readFile, stat } from "fs/promises";
import { join, relative } from "path";
var IGNORED_DIRECTORIES = /* @__PURE__ */ new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  ".output",
  ".turbo",
  ".venv",
  "venv",
  "__pycache__",
  "vendor",
  "target"
]);
async function pathExists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}
async function readText(target) {
  try {
    return await readFile(target, "utf8");
  } catch {
    return void 0;
  }
}
async function listFiles(root) {
  const files = [];
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name)) continue;
        await walk(fullPath);
        continue;
      }
      if (entry.isFile()) files.push(relative(root, fullPath));
    }
  }
  await walk(root);
  return files;
}

// src/rules/build/ci.ts
var ciRule = {
  id: "build/ci",
  title: "CI workflow",
  category: "build",
  weight: 12,
  async run({ root }) {
    const workflows = (await listFiles(root)).filter(
      (file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file)
    );
    if (workflows.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No GitHub Actions workflow found.",
            fix: "Add .github/workflows/ci.yml with install, test, and build steps."
          }
        ]
      };
    }
    const contents = await Promise.all(workflows.map((file) => readText(join2(root, file))));
    const hasTests = contents.some(
      (content) => /\b(test|vitest|jest|pytest)\b/i.test(content ?? "")
    );
    if (!hasTests) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: "CI exists but no workflow runs tests.",
            path: workflows[0],
            fix: "Add a test step to the workflow."
          }
        ]
      };
    }
    return { status: "pass", findings: [] };
  }
};

// src/rules/build/dockerignore.ts
import { join as join3 } from "path";
var DOCKERFILES = ["Dockerfile", "dockerfile"];
var dockerignoreRule = {
  id: "build/dockerignore",
  title: "Docker build context",
  category: "build",
  weight: 4,
  async run({ root }) {
    let hasDockerfile = false;
    for (const candidate of DOCKERFILES) {
      if (await pathExists(join3(root, candidate))) {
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
            message: "No Dockerfile found; .dockerignore check skipped."
          }
        ]
      };
    }
    if (await pathExists(join3(root, ".dockerignore"))) {
      return { status: "pass", findings: [] };
    }
    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "Dockerfile exists but .dockerignore is missing.",
          fix: "Add .dockerignore to keep node_modules, .git, and build output out of the image context."
        }
      ]
    };
  }
};

// src/rules/build/lockfile.ts
import { join as join4 } from "path";
var CANDIDATES = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "go.sum",
  "composer.lock",
  "Gemfile.lock",
  "poetry.lock",
  "uv.lock",
  "Pipfile.lock",
  "packages.lock.json",
  "paket.lock"
];
var lockfileRule = {
  id: "build/lockfile",
  title: "Dependency lockfile",
  category: "build",
  weight: 8,
  async run({ root }) {
    const found = [];
    for (const candidate of CANDIDATES) {
      if (await pathExists(join4(root, candidate))) found.push(candidate);
    }
    if (found.length === 0) {
      return {
        status: "fail",
        findings: [
          {
            severity: "error",
            message: "No dependency lockfile found.",
            fix: "Commit the lockfile generated by your package manager."
          }
        ]
      };
    }
    if (found.length > 1) {
      return {
        status: "warn",
        findings: [
          {
            severity: "warning",
            message: `Multiple lockfiles found: ${found.join(", ")}.`,
            fix: "Keep one lockfile and remove the others."
          }
        ]
      };
    }
    return { status: "pass", findings: [] };
  }
};

// src/rules/docs/license.ts
import { join as join5 } from "path";
var CANDIDATES2 = ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING", "COPYING.md"];
var licenseRule = {
  id: "docs/license",
  title: "License file",
  category: "docs",
  weight: 4,
  async run({ root }) {
    for (const candidate of CANDIDATES2) {
      if (await readText(join5(root, candidate)) !== void 0) {
        return { status: "pass", findings: [] };
      }
    }
    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No license file found.",
          fix: "Add a LICENSE file so others know how they can use the project."
        }
      ]
    };
  }
};

// src/rules/docs/readme.ts
import { join as join6 } from "path";
var CANDIDATES3 = ["README.md", "README.markdown", "readme.md"];
var readmeRule = {
  id: "docs/readme",
  title: "README has content",
  category: "docs",
  weight: 8,
  async run({ root }) {
    for (const candidate of CANDIDATES3) {
      const content = await readText(join6(root, candidate));
      if (!content) continue;
      if (content.trim().length < 200) {
        return {
          status: "warn",
          findings: [
            {
              severity: "warning",
              message: "README exists but has little content.",
              path: candidate,
              fix: "Document install, usage, and deployment."
            }
          ]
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
              fix: "Add a # heading with the project name."
            }
          ]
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
          fix: "Add a README with install, usage, and deployment steps."
        }
      ]
    };
  }
};

// src/rules/operate/dockerfile.ts
import { join as join7 } from "path";
var CANDIDATES4 = ["Dockerfile", "dockerfile"];
var dockerfileRule = {
  id: "operate/dockerfile",
  title: "Dockerfile hardening",
  category: "operate",
  weight: 8,
  async run({ root }) {
    let content;
    let path;
    for (const candidate of CANDIDATES4) {
      content = await readText(join7(root, candidate));
      if (content !== void 0) {
        path = candidate;
        break;
      }
    }
    if (content === void 0) {
      return {
        status: "skip",
        findings: [
          {
            severity: "info",
            message: "No Dockerfile found; image checks skipped."
          }
        ]
      };
    }
    const findings = [];
    const hasNonRootUser = /^\s*USER\s+(?!root\b)/im.test(content);
    const stageCount = (content.match(/^\s*FROM\s+/gim) ?? []).length;
    if (!hasNonRootUser) {
      findings.push({
        severity: "error",
        message: "Dockerfile does not set a non-root USER.",
        path,
        fix: "Add a non-root USER before the final CMD."
      });
    }
    if (stageCount < 2) {
      findings.push({
        severity: "warning",
        message: "Dockerfile does not use a multi-stage build.",
        path,
        fix: "Separate build and runtime stages to shrink the image."
      });
    }
    if (findings.some((finding) => finding.severity === "error")) {
      return { status: "fail", findings };
    }
    if (findings.length > 0) {
      return { status: "warn", findings };
    }
    return { status: "pass", findings: [] };
  }
};

// src/rules/security/dependency-audit.ts
import { join as join8 } from "path";
var AUDIT_PATTERN = /\b(?:pnpm|npm|yarn|bun)\s+audit\b|\bpip-audit\b|\bcargo\s+audit\b|\bgovulncheck\b|\bbundle\s+audit\b/i;
var dependencyAuditRule = {
  id: "security/dependency-audit",
  title: "Dependency audit in CI",
  category: "security",
  weight: 8,
  async run({ root }) {
    const files = await listFiles(root);
    const workflows = files.filter((file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file));
    for (const file of workflows) {
      const content = await readText(join8(root, file));
      if (content && AUDIT_PATTERN.test(content)) {
        return { status: "pass", findings: [] };
      }
    }
    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No dependency audit step found in CI.",
          fix: "Run pnpm audit, npm audit, pip-audit, cargo audit, or govulncheck in CI."
        }
      ]
    };
  }
};

// src/rules/security/env-files.ts
import { basename } from "path";
var FORBIDDEN = /* @__PURE__ */ new Set([
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".env.test"
]);
var envFilesRule = {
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
        fix: "Remove it from the repository and document variables in .env.example."
      }))
    };
  }
};

// src/rules/security/policy.ts
import { join as join9 } from "path";
var CANDIDATES5 = ["SECURITY.md", "security.md", ".github/SECURITY.md"];
var securityPolicyRule = {
  id: "security/policy",
  title: "Security policy",
  category: "security",
  weight: 6,
  async run({ root }) {
    for (const candidate of CANDIDATES5) {
      if (await readText(join9(root, candidate)) !== void 0) {
        return { status: "pass", findings: [] };
      }
    }
    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No SECURITY.md found.",
          fix: "Add a security policy with a private reporting channel."
        }
      ]
    };
  }
};

// src/rules/security/secrets.ts
import { join as join10 } from "path";
var PATTERNS = [
  { name: "AWS access key", regex: /AKIA[0-9A-Z]{16}/ },
  { name: "private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "GitHub token", regex: /gh[pousr]_[A-Za-z0-9_]{36,}/ },
  { name: "Slack token", regex: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "Stripe live key", regex: /sk_live_[0-9a-zA-Z]{24,}/ },
  {
    name: "generic secret assignment",
    regex: /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{12,}["']/i
  }
];
var SKIP_EXTENSIONS = /* @__PURE__ */ new Set([
  ".gif",
  ".jpeg",
  ".jpg",
  ".lock",
  ".map",
  ".pdf",
  ".png",
  ".svg",
  ".webp",
  ".zip"
]);
var SKIP_FILES = /* @__PURE__ */ new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "Cargo.lock",
  "go.sum"
]);
var secretsRule = {
  id: "security/secrets",
  title: "No obvious secrets",
  category: "security",
  weight: 12,
  async run({ root }) {
    const files = await listFiles(root);
    const findings = [];
    for (const file of files) {
      if (SKIP_FILES.has(file)) continue;
      if (file.endsWith(".example") || file.endsWith(".sample") || file.endsWith(".template")) {
        continue;
      }
      const extension = file.slice(file.lastIndexOf("."));
      if (SKIP_EXTENSIONS.has(extension)) continue;
      const content = await readText(join10(root, file));
      if (!content) continue;
      for (const pattern of PATTERNS) {
        if (!pattern.regex.test(content)) continue;
        findings.push({
          severity: "error",
          message: `Possible ${pattern.name} found.`,
          path: file,
          fix: "Remove the secret, rotate it, and load it from an environment variable."
        });
        break;
      }
      if (findings.length >= 10) break;
    }
    if (findings.length > 0) {
      return { status: "fail", findings };
    }
    return { status: "pass", findings: [] };
  }
};

// src/rules/security/updates.ts
import { join as join11 } from "path";
var CANDIDATES6 = [
  ".github/dependabot.yml",
  ".github/dependabot.yaml",
  "renovate.json",
  ".renovaterc",
  ".renovaterc.json",
  "renovate.json5"
];
var updatesRule = {
  id: "security/updates",
  title: "Dependency updates",
  category: "security",
  weight: 6,
  async run({ root }) {
    for (const candidate of CANDIDATES6) {
      if (await readText(join11(root, candidate)) !== void 0) {
        return { status: "pass", findings: [] };
      }
    }
    return {
      status: "fail",
      findings: [
        {
          severity: "error",
          message: "No automated dependency update config found.",
          fix: "Add Dependabot or Renovate to keep dependencies current."
        }
      ]
    };
  }
};

// src/rules/tests/tests.ts
import { join as join12 } from "path";
var SOURCE_EXTENSIONS = /* @__PURE__ */ new Set([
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
  ".tsx"
]);
var TEST_MARKERS = [
  /#\[cfg\(test\)\]/,
  /#\[test\]/,
  /\bdef test_/,
  /\bfunc Test/,
  /\bdescribe\(/,
  /\bit\(/,
  /\btest\(/
];
var testsRule = {
  id: "tests/present",
  title: "Automated tests",
  category: "tests",
  weight: 16,
  async run({ root }) {
    const files = await listFiles(root);
    const testFiles = files.filter(
      (file) => /(^|\/)(tests?|__tests__)\//.test(file) || /\.(test|spec)\.[^.]+$/.test(file)
    );
    if (testFiles.length > 0) {
      return { status: "pass", findings: [] };
    }
    const sourceFiles = files.filter((file) => {
      const extension = file.slice(file.lastIndexOf("."));
      return SOURCE_EXTENSIONS.has(extension);
    });
    for (const file of sourceFiles) {
      const content = await readText(join12(root, file));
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
          fix: "Add unit or integration tests and a test script."
        }
      ]
    };
  }
};

// src/rules/index.ts
var rules = [
  readmeRule,
  licenseRule,
  lockfileRule,
  ciRule,
  dockerignoreRule,
  testsRule,
  dockerfileRule,
  secretsRule,
  dependencyAuditRule,
  securityPolicyRule,
  envFilesRule,
  updatesRule
];

// src/cli.ts
var require2 = createRequire(import.meta.url);
var packageJson = require2("../package.json");
var VERSION = packageJson.version;
var USAGE = `ProdReady: audit a repository for production readiness.

Usage:
  prodready [path] [options]

Options:
  -f, --format <terminal|markdown|json>
                                Output format (default: terminal)
      --fail-under <score>      Exit 1 when the score is below this value
  -h, --help                    Show this help
  -v, --version                 Show the version

Examples:
  prodready .
  prodready ./service --format json
  prodready . --fail-under 80`;
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: "string", short: "f", default: "terminal" },
      "fail-under": { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" }
    }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values.version) {
    console.log(VERSION);
    return;
  }
  const format = values.format;
  if (format !== "terminal" && format !== "markdown" && format !== "json") {
    console.error(`Unknown format: ${format}. Use terminal, markdown, or json.`);
    process.exitCode = 2;
    return;
  }
  const root = resolve(positionals[0] ?? process.cwd());
  const report = await scan(root, rules);
  let output;
  if (format === "json") {
    output = renderJson(report);
  } else if (format === "markdown") {
    output = renderMarkdown(report, VERSION);
  } else {
    output = renderTerminal(report, VERSION);
  }
  console.log(output);
  const failUnderValue = values["fail-under"];
  if (failUnderValue !== void 0) {
    const failUnder = Number(failUnderValue);
    if (!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 100) {
      console.error("--fail-under must be a number between 0 and 100.");
      process.exitCode = 2;
      return;
    }
    if (report.score < failUnder) process.exitCode = 1;
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
//# sourceMappingURL=cli.js.map