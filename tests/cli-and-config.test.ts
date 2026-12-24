import { execFile } from "node:child_process";
import { chmod, copyFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import { runCli } from "../src/cli";
import { compileIgnoreMatcher, createScanFs, toPosixPath } from "../src/core/fs";
import { rules } from "../src/rules";

const execFileAsync = promisify(execFile);
const directories: string[] = [];

async function makeRepo(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prodready-cli-"));
  directories.push(root);

  for (const [file, content] of Object.entries(files)) {
    const fullPath = join(root, file);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content, "utf8");
  }

  return root;
}

function captureIo(): {
  out: string[];
  err: string[];
  stdout(msg: string): void;
  stderr(msg: string): void;
} {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    stdout: (msg) => out.push(msg),
    stderr: (msg) => err.push(msg),
  };
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => {
      await chmod(join(directory, "unreadable"), 0o755).catch(() => undefined);
      await rm(directory, { recursive: true, force: true });
    }),
  );
});

describe("filesystem helpers & ignore matching", () => {
  it("normalizes Windows paths and matches ignore globs", () => {
    expect(toPosixPath("packages\\api\\Dockerfile")).toBe("packages/api/Dockerfile");
    const isIgnored = compileIgnoreMatcher(["fixtures/**", "**/*.snap", "legacy\\service"]);
    expect(isIgnored("fixtures/aws-key.ts")).toBe(true);
    expect(isIgnored("tests/__snapshots__/ui.snap")).toBe(true);
    expect(isIgnored("legacy/service/index.ts")).toBe(true);
    expect(isIgnored("src/index.ts")).toBe(false);
  });

  it("re-includes paths only where a later negated ignore rule matches", () => {
    const isIgnored = compileIgnoreMatcher([
      "fixtures/**",
      "!fixtures/keep/**",
      "fixtures/keep/private/**",
    ]);
    expect(isIgnored("fixtures/a.ts")).toBe(true);
    expect(isIgnored("fixtures/keep/b.ts")).toBe(false);
    expect(isIgnored("fixtures/keep/private/c.ts")).toBe(true);
    expect(compileIgnoreMatcher(["!fixtures/**"])("fixtures/a.ts")).toBe(false);
    expect(compileIgnoreMatcher(["\\!literal"])("!literal")).toBe(true);
  });

  it("walks an ignored directory to find explicitly re-included descendants", async () => {
    const root = await makeRepo({
      "fixtures/a.ts": "ignored",
      "fixtures/skip/nested.ts": "inherited ignore",
      "fixtures/keep/b.ts": "kept",
      "fixtures/keep/private/c.ts": "ignored again",
      "node_modules/example/index.ts": "built-in ignore",
    });

    const fs = await createScanFs(root, {
      ignore: ["fixtures/*", "!fixtures/keep/**", "fixtures/keep/private/**", "!node_modules/**"],
    });

    expect(fs.files).toEqual(["fixtures/keep/b.ts"]);
    expect(await fs.readText("fixtures/skip/nested.ts")).toBeUndefined();
    expect(await fs.readText("fixtures/keep/b.ts")).toBe("kept");
    expect(await fs.pathExists("fixtures/keep/private/c.ts")).toBe(false);
  });

  it("records readdir permission errors instead of silently returning clean", async () => {
    if (process.platform === "win32" || process.getuid?.() === 0) return;

    const root = await makeRepo({
      "src/index.ts": "export const ok = true;\n",
      "unreadable/.env": "SECRET=123\n",
    });
    await chmod(join(root, "unreadable"), 0o000);

    const fs = await createScanFs(root);
    expect(fs.fsErrors.length).toBeGreaterThan(0);
    expect(fs.fsErrors[0]).toMatchObject({ path: "unreadable", operation: "readdir" });
  });
});

describe("CLI & .prodready.yml configuration", () => {
  it("lists all registered rules without scanning the target", async () => {
    const root = await makeRepo({});
    const io = captureIo();
    expect(await runCli([join(root, "missing"), "--list-rules"], io)).toBe(0);
    const expected = rules.map(({ id, category, weight }) => `${id}\t${category}\t${weight}`);
    expect(io.out).toEqual(expected);
    expect(io.err).toEqual([]);
  });

  it.each([
    ["--help", "Usage:"],
    ["--version", /^\d+\.\d+\.\d+/],
  ])("prints %s and exits successfully", async (flag, output) => {
    const io = captureIo();

    expect(await runCli([flag], io)).toBe(0);
    expect(io.out.join("\n")).toMatch(output);
    expect(io.err).toEqual([]);
  });

  it.each([
    [["--format", "xml"], "Unknown format: xml"],
    [["--fail-under", "invalid"], "--fail-under must be a number between 0 and 100"],
    [["--fail-under=-1"], "--fail-under must be a number between 0 and 100"],
    [["--fail-under", "101"], "--fail-under must be a number between 0 and 100"],
  ])("rejects invalid arguments %j", async (args, message) => {
    const io = captureIo();

    expect(await runCli(args, io)).toBe(2);
    expect(io.err.join("\n")).toContain(message);
    expect(io.out).toEqual([]);
  });

  it.each([
    ["unknownKey: true", 'Unknown option "unknownKey"'],
    ["rules: [", "Invalid YAML"],
  ])("reports invalid .prodready.yml content: %s", async (config, message) => {
    const root = await makeRepo({ ".prodready.yml": config });
    const io = captureIo();

    expect(await runCli([root], io)).toBe(2);
    expect(io.err.join("\n")).toContain(message);
    expect(io.err.join("\n")).toContain(".prodready.yml");
    expect(io.out).toEqual([]);
  });

  it("reports an explicitly requested config file that does not exist", async () => {
    const root = await makeRepo({});
    const io = captureIo();

    expect(await runCli([root, "--config", "missing.yml"], io)).toBe(2);
    expect(io.err.join("\n")).toMatch(/Cannot load config.*missing\.yml/i);
    expect(io.out).toEqual([]);
  });

  it("exits with code 2 when target path does not exist or is a file", async () => {
    const missingIo = captureIo();
    const missingCode = await runCli(["/tmp/prodready-definitely-missing-path"], missingIo);
    expect(missingCode).toBe(2);
    expect(missingIo.err.join("\n")).toContain("path does not exist");

    const root = await makeRepo({ "file.txt": "hello" });
    const fileIo = captureIo();
    const fileCode = await runCli([join(root, "file.txt")], fileIo);
    expect(fileCode).toBe(2);
    expect(fileIo.err.join("\n")).toContain("not a directory");
  });

  it("applies .prodready.yml rule overrides, ignore globs, and failUnder", async () => {
    const fakeAwsKey = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const root = await makeRepo({
      "README.md": `# Service\n\n${"Documentation ".repeat(25)}\n`,
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      ".github/workflows/ci.yml": [
        "permissions:",
        "  contents: read",
        "jobs:",
        "  ci:",
        "    steps:",
        "      - run: pnpm audit",
        "      - run: pnpm test",
        "      - run: semgrep ci",
        "      - run: gitleaks detect --source .",
        "      - run: syft . -o cyclonedx-json=sbom.json",
      ].join("\n"),
      ".github/dependabot.yml": "version: 2\n",
      "tests/app.test.ts": "test('ok', () => expect(1).toBe(1));\n",
      "fixtures/fake-secret.ts": `export const k = "${fakeAwsKey}";\n`,
      ".prodready.yml": [
        "failUnder: 95",
        "ignore:",
        '  - "fixtures/**"',
        "rules:",
        "  docs/license: off",
        "  security/policy:",
        "    enabled: false",
      ].join("\n"),
    });

    const io = captureIo();
    const exitCode = await runCli([root, "--format", "json"], io);
    expect(exitCode).toBe(0);

    const parsed = JSON.parse(io.out.join("\n")) as {
      score: number;
      incomplete: boolean;
      results: Array<{ ruleId: string; status: string }>;
    };

    expect(parsed.score).toBe(100);
    expect(parsed.incomplete).toBe(false);
    expect(parsed.results.find((r) => r.ruleId === "docs/license")?.status).toBe("skip");
    expect(parsed.results.find((r) => r.ruleId === "security/policy")?.status).toBe("skip");
    expect(parsed.results.find((r) => r.ruleId === "security/secrets")?.status).toBe("pass");
  });

  it("fails with exit code 2 on unknown rule IDs in .prodready.yml", async () => {
    const root = await makeRepo({
      ".prodready.yml": "rules:\n  security/not-a-real-rule: off\n",
    });

    const io = captureIo();
    const code = await runCli([root], io);
    expect(code).toBe(2);
    expect(io.err.join("\n")).toContain('Unknown rule "security/not-a-real-rule"');
  });

  it("runs dist/cli.js standalone outside the repository without node_modules", async () => {
    const isolatedDir = await mkdtemp(join(tmpdir(), "prodready-standalone-"));
    directories.push(isolatedDir);

    const standaloneCli = join(isolatedDir, "cli.js");
    await copyFile(resolve("dist/cli.js"), standaloneCli);

    const { stdout } = await execFileAsync(process.execPath, [
      standaloneCli,
      resolve("."),
      "--format",
      "json",
      "--fail-under",
      "95",
    ]);

    const report = JSON.parse(stdout) as { score: number; incomplete: boolean };
    expect(report.score).toBe(100);
    expect(report.incomplete).toBe(false);
  });
});
