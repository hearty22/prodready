import { compileIgnoreMatcher, getScanFs } from "../../core/fs";
import type { Finding, Rule, ScanFs } from "../../core/types";
import { findDockerfiles, getDockerfileDir } from "../shared/docker";

const REQUIRED_EXCLUSIONS = ["node_modules", ".git"] as const;

function candidateIgnoreFiles(dockerfile: string, dir: string): string[] {
  const localIgnore = dir === "." ? ".dockerignore" : `${dir}/.dockerignore`;
  const specificIgnore = `${dockerfile}.dockerignore`;
  return [...new Set([specificIgnore, localIgnore, ".dockerignore"])];
}

async function existingRequiredExclusions(fs: ScanFs, dir: string): Promise<string[]> {
  const existing: string[] = [];
  for (const name of REQUIRED_EXCLUSIONS) {
    const candidates = dir === "." ? [name] : [`${dir}/${name}`, name];
    let found = false;
    for (const candidate of candidates) {
      if (await fs.pathExists(candidate)) {
        found = true;
        break;
      }
    }
    if (found) existing.push(name);
  }
  return existing;
}

function isExcluded(name: string, isIgnored: (path: string) => boolean): boolean {
  return isIgnored(name) || isIgnored(`${name}/placeholder`);
}

export const dockerignoreRule: Rule = {
  id: "build/dockerignore",
  title: "Docker build context",
  category: "build",
  weight: 4,
  async run(context) {
    const fs = await getScanFs(context);
    const dockerfiles = findDockerfiles(fs.files);

    if (dockerfiles.length === 0) {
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

    const findings: Finding[] = [];

    for (const dockerfile of dockerfiles) {
      const dir = getDockerfileDir(dockerfile);
      const ignoreFile = await findIgnoreFile(fs, dockerfile, dir);

      if (!ignoreFile) {
        findings.push({
          severity: "error",
          message: `Dockerfile exists (${dockerfile}) but .dockerignore is missing.`,
          path: dockerfile,
          fix: "Add .dockerignore to keep node_modules, .git, and secrets out of the image context.",
        });
        continue;
      }

      const required = await existingRequiredExclusions(fs, dir);
      if (required.length === 0) continue;

      const content = await fs.readText(ignoreFile);
      const isIgnored = compileIgnoreMatcher((content ?? "").split(/\r?\n/));
      const missing = required.filter((name) => !isExcluded(name, isIgnored));
      if (missing.length === 0) continue;

      findings.push({
        severity: "warning",
        message: `${ignoreFile} does not exclude ${missing.join(", ")}.`,
        path: ignoreFile,
        fix: `Add ${missing.join(", ")} to ${ignoreFile} so heavy or sensitive paths stay out of the image context.`,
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

async function findIgnoreFile(
  fs: ScanFs,
  dockerfile: string,
  dir: string,
): Promise<string | undefined> {
  for (const candidate of candidateIgnoreFiles(dockerfile, dir)) {
    if (await fs.pathExists(candidate)) return candidate;
  }
  return undefined;
}
