import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ciRule } from "../src/rules/build/ci";
import { dockerignoreRule } from "../src/rules/build/dockerignore";
import { lockfileRule } from "../src/rules/build/lockfile";
import { licenseRule } from "../src/rules/docs/license";
import { readmeRule } from "../src/rules/docs/readme";
import { dockerfileRule } from "../src/rules/operate/dockerfile";
import { dependencyAuditRule } from "../src/rules/security/dependency-audit";
import { envFilesRule } from "../src/rules/security/env-files";
import { securityPolicyRule } from "../src/rules/security/policy";
import { secretsRule } from "../src/rules/security/secrets";
import { updatesRule } from "../src/rules/security/updates";
import { testsRule } from "../src/rules/tests/tests";

const directories: string[] = [];

async function makeRepo(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prodready-"));
  directories.push(root);

  for (const [file, content] of Object.entries(files)) {
    const fullPath = join(root, file);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content, "utf8");
  }

  return root;
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("readmeRule", () => {
  it("passes with a heading and enough content", async () => {
    const root = await makeRepo({ "README.md": `# Demo\n\n${"x".repeat(300)}\n` });
    await expect(readmeRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails without a README", async () => {
    const root = await makeRepo({});
    await expect(readmeRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("licenseRule", () => {
  it("passes when a license file exists", async () => {
    const root = await makeRepo({ LICENSE: "MIT" });
    await expect(licenseRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails without a license", async () => {
    const root = await makeRepo({});
    await expect(licenseRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("lockfileRule", () => {
  it("passes with one lockfile", async () => {
    const root = await makeRepo({ "pnpm-lock.yaml": "" });
    await expect(lockfileRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("warns with multiple lockfiles", async () => {
    const root = await makeRepo({ "pnpm-lock.yaml": "", "package-lock.json": "{}" });
    await expect(lockfileRule.run({ root })).resolves.toMatchObject({ status: "warn" });
  });

  it("detects lockfiles from other ecosystems", async () => {
    const root = await makeRepo({ "Cargo.lock": "" });
    await expect(lockfileRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });
});

describe("ciRule", () => {
  it("passes when the workflow runs tests", async () => {
    const root = await makeRepo({
      ".github/workflows/ci.yml": "jobs:\n  test:\n    steps:\n      - run: pnpm test\n",
    });
    await expect(ciRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("warns when the workflow has no test step", async () => {
    const root = await makeRepo({
      ".github/workflows/ci.yml": "jobs:\n  build:\n    steps:\n      - run: pnpm build\n",
    });
    await expect(ciRule.run({ root })).resolves.toMatchObject({ status: "warn" });
  });
});

describe("testsRule", () => {
  it("passes when test files exist", async () => {
    const root = await makeRepo({ "src/example.test.ts": "" });
    await expect(testsRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("detects inline Rust tests", async () => {
    const root = await makeRepo({
      "src/lib.rs": "#[cfg(test)]\nmod tests {\n  #[test]\n  fn works() {}\n}\n",
    });
    await expect(testsRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("detects pytest functions", async () => {
    const root = await makeRepo({ "src/example.py": "def test_works():\n    assert True\n" });
    await expect(testsRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails without test files", async () => {
    const root = await makeRepo({ "src/index.ts": "" });
    await expect(testsRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("dockerfileRule", () => {
  it("passes with a multi-stage build and a non-root user", async () => {
    const root = await makeRepo({
      Dockerfile: [
        "FROM node:22 AS build",
        "RUN pnpm build",
        "FROM node:22",
        "COPY --from=build /app/dist ./dist",
        "USER node",
        'CMD ["node", "dist/cli.js"]',
      ].join("\n"),
    });
    await expect(dockerfileRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails when the image runs as root in a single stage", async () => {
    const root = await makeRepo({
      Dockerfile: 'FROM node:22\nCMD ["node", "index.js"]\n',
    });
    await expect(dockerfileRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });

  it("skips when there is no Dockerfile", async () => {
    const root = await makeRepo({});
    await expect(dockerfileRule.run({ root })).resolves.toMatchObject({ status: "skip" });
  });
});

describe("securityPolicyRule", () => {
  it("passes when SECURITY.md exists", async () => {
    const root = await makeRepo({ "SECURITY.md": "Report vulnerabilities privately." });
    await expect(securityPolicyRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails without a security policy", async () => {
    const root = await makeRepo({});
    await expect(securityPolicyRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("envFilesRule", () => {
  it("passes with no env files", async () => {
    const root = await makeRepo({ ".env.example": "PORT=3000" });
    await expect(envFilesRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails when a .env file is committed", async () => {
    const root = await makeRepo({ ".env": "SECRET=value" });
    await expect(envFilesRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });

  it("fails when a nested .env file is committed", async () => {
    const root = await makeRepo({ "backend/.env": "SECRET=value" });
    await expect(envFilesRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("updatesRule", () => {
  it("passes with Dependabot", async () => {
    const root = await makeRepo({ ".github/dependabot.yml": "version: 2" });
    await expect(updatesRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails without an update config", async () => {
    const root = await makeRepo({});
    await expect(updatesRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});

describe("dockerignoreRule", () => {
  it("passes with a Dockerfile and .dockerignore", async () => {
    const root = await makeRepo({ Dockerfile: "FROM node:22", ".dockerignore": "node_modules" });
    await expect(dockerignoreRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails with a Dockerfile and no .dockerignore", async () => {
    const root = await makeRepo({ Dockerfile: "FROM node:22" });
    await expect(dockerignoreRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });

  it("skips when there is no Dockerfile", async () => {
    const root = await makeRepo({});
    await expect(dockerignoreRule.run({ root })).resolves.toMatchObject({ status: "skip" });
  });
});

describe("secretsRule", () => {
  it("detects an AWS access key", async () => {
    const fakeKey = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const root = await makeRepo({ "src/config.ts": `const key = "${fakeKey}";` });
    await expect(secretsRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });

  it("passes when no secret pattern matches", async () => {
    const root = await makeRepo({ "src/config.ts": "export const name = 'demo';" });
    await expect(secretsRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });
});

describe("dependencyAuditRule", () => {
  it("passes when CI runs an audit", async () => {
    const root = await makeRepo({
      ".github/workflows/ci.yml": "steps:\n  - run: pnpm audit --audit-level high\n",
    });
    await expect(dependencyAuditRule.run({ root })).resolves.toMatchObject({ status: "pass" });
  });

  it("fails when CI does not run an audit", async () => {
    const root = await makeRepo({
      ".github/workflows/ci.yml": "steps:\n  - run: pnpm test\n",
    });
    await expect(dependencyAuditRule.run({ root })).resolves.toMatchObject({ status: "fail" });
  });
});
