import { parse as parseYaml } from "yaml";

import type { ScanFs } from "../../core/types";

export type CiProvider =
  "github-actions" | "gitlab-ci" | "circleci" | "azure-pipelines" | "bitbucket-pipelines";

export interface CiStep {
  file: string;
  provider: CiProvider;
  kind: "run" | "uses";
  value: string;
  softFail: boolean;
  inputs?: Record<string, string>;
}

export interface GitHubWorkflow {
  file: string;
  hasPermissions: boolean;
}

export interface ParsedCiConfig {
  files: string[];
  steps: CiStep[];
  parseErrors: Array<{ file: string; message: string }>;
  githubWorkflows: GitHubWorkflow[];
}

const GITLAB_RESERVED_KEYS = new Set([
  "stages",
  "variables",
  "default",
  "include",
  "workflow",
  "image",
  "services",
  "before_script",
  "after_script",
  "cache",
]);

export async function loadCiConfig(fs: ScanFs): Promise<ParsedCiConfig> {
  const candidates: Array<{ file: string; provider: CiProvider }> = [];

  for (const file of fs.files) {
    const provider = detectProvider(file);
    if (provider) candidates.push({ file, provider });
  }

  const steps: CiStep[] = [];
  const parseErrors: Array<{ file: string; message: string }> = [];
  const githubWorkflows: GitHubWorkflow[] = [];

  for (const { file, provider } of candidates) {
    const content = await fs.readText(file);
    if (content === undefined) continue;

    let doc: unknown;
    try {
      doc = parseYaml(content);
    } catch (error) {
      parseErrors.push({
        file,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    if (!isRecord(doc)) continue;

    if (provider === "github-actions") {
      extractGitHubSteps(file, doc, steps);
      githubWorkflows.push({
        file,
        hasPermissions:
          Object.hasOwn(doc, "permissions") &&
          doc.permissions !== null &&
          doc.permissions !== undefined,
      });
    } else if (provider === "gitlab-ci") {
      extractGitLabSteps(file, doc, steps);
    } else if (provider === "circleci") {
      extractCircleCiSteps(file, doc, steps);
    } else if (provider === "azure-pipelines") {
      extractAzureSteps(file, doc, steps);
    } else if (provider === "bitbucket-pipelines") {
      extractBitbucketSteps(file, doc, steps);
    }
  }

  return {
    files: candidates.map((item) => item.file),
    steps,
    parseErrors,
    githubWorkflows,
  };
}

function detectProvider(file: string): CiProvider | undefined {
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)) return "github-actions";
  if (/^\.gitlab-ci\.ya?ml$/.test(file)) return "gitlab-ci";
  if (/^\.circleci\/config\.ya?ml$/.test(file)) return "circleci";
  if (/^azure-pipelines\.ya?ml$/.test(file)) return "azure-pipelines";
  if (/^bitbucket-pipelines\.ya?ml$/.test(file)) return "bitbucket-pipelines";
  return undefined;
}

function extractGitHubSteps(file: string, doc: Record<string, unknown>, out: CiStep[]): void {
  if (isRecord(doc.jobs)) {
    for (const job of Object.values(doc.jobs)) {
      if (!isRecord(job) || isDisabledIf(job.if)) continue;
      const jobSoft = job["continue-on-error"] === true;

      if (typeof job.uses === "string" && job.uses.trim()) {
        out.push({
          file,
          provider: "github-actions",
          kind: "uses",
          value: job.uses.trim(),
          softFail: jobSoft,
          inputs: parseInputs(job.with),
        });
      }

      if (Array.isArray(job.steps)) {
        extractGitHubStepList(file, job.steps, jobSoft, out);
      }
    }
  }

  if (Array.isArray(doc.steps)) {
    extractGitHubStepList(file, doc.steps, false, out);
  }
}

function extractGitHubStepList(
  file: string,
  stepList: unknown[],
  inheritedSoftFail: boolean,
  out: CiStep[],
): void {
  for (const step of stepList) {
    if (!isRecord(step) || isDisabledIf(step.if)) continue;
    const stepSoft = inheritedSoftFail || step["continue-on-error"] === true;

    if (typeof step.uses === "string" && step.uses.trim()) {
      out.push({
        file,
        provider: "github-actions",
        kind: "uses",
        value: step.uses.trim(),
        softFail: stepSoft,
        inputs: parseInputs(step.with),
      });
    }

    if (typeof step.run === "string") {
      const cleaned = stripShellComments(step.run);
      if (cleaned) {
        out.push({
          file,
          provider: "github-actions",
          kind: "run",
          value: cleaned,
          softFail: stepSoft || hasShellSoftFail(cleaned),
        });
      }
    }
  }
}

function extractGitLabSteps(file: string, doc: Record<string, unknown>, out: CiStep[]): void {
  collectGitLabIncludes(file, doc.include, out);

  for (const [key, job] of Object.entries(doc)) {
    if (key.startsWith(".") || GITLAB_RESERVED_KEYS.has(key) || !isRecord(job)) continue;
    if (job.when === "never") continue;

    const jobSoft =
      job.allow_failure === true ||
      (isRecord(job.allow_failure) && Object.keys(job.allow_failure).length > 0);

    for (const field of ["before_script", "script"] as const) {
      const raw = toCommandText(job[field]);
      const cleaned = raw ? stripShellComments(raw) : "";
      if (cleaned) {
        out.push({
          file,
          provider: "gitlab-ci",
          kind: "run",
          value: cleaned,
          softFail: jobSoft || hasShellSoftFail(cleaned),
        });
      }
    }
  }
}

function collectGitLabIncludes(file: string, includeNode: unknown, out: CiStep[]): void {
  if (!includeNode) return;
  if (typeof includeNode === "string") {
    out.push({ file, provider: "gitlab-ci", kind: "uses", value: includeNode, softFail: false });
    return;
  }
  if (Array.isArray(includeNode)) {
    for (const item of includeNode) collectGitLabIncludes(file, item, out);
    return;
  }
  if (isRecord(includeNode)) {
    for (const key of ["template", "component", "local", "remote", "file"] as const) {
      const val = includeNode[key];
      if (typeof val === "string") {
        out.push({ file, provider: "gitlab-ci", kind: "uses", value: val, softFail: false });
      }
    }
  }
}

function extractCircleCiSteps(file: string, doc: Record<string, unknown>, out: CiStep[]): void {
  if (!isRecord(doc.jobs)) return;
  for (const job of Object.values(doc.jobs)) {
    if (!isRecord(job) || !Array.isArray(job.steps)) continue;
    for (const step of job.steps) {
      if (!isRecord(step)) continue;
      if (typeof step.run === "string") {
        const cleaned = stripShellComments(step.run);
        if (cleaned) {
          out.push({
            file,
            provider: "circleci",
            kind: "run",
            value: cleaned,
            softFail: hasShellSoftFail(cleaned),
          });
        }
      } else if (isRecord(step.run) && typeof step.run.command === "string") {
        const cleaned = stripShellComments(step.run.command);
        if (cleaned) {
          out.push({
            file,
            provider: "circleci",
            kind: "run",
            value: cleaned,
            softFail: hasShellSoftFail(cleaned),
          });
        }
      } else {
        for (const key of Object.keys(step)) {
          if (key !== "checkout") {
            out.push({ file, provider: "circleci", kind: "uses", value: key, softFail: false });
          }
        }
      }
    }
  }
}

function extractAzureSteps(file: string, doc: Record<string, unknown>, out: CiStep[]): void {
  const stepLists: unknown[][] = [];
  if (Array.isArray(doc.steps)) stepLists.push(doc.steps);
  if (Array.isArray(doc.jobs)) {
    for (const job of doc.jobs) {
      if (isRecord(job) && Array.isArray(job.steps)) stepLists.push(job.steps);
    }
  }
  if (Array.isArray(doc.stages)) {
    for (const stage of doc.stages) {
      if (isRecord(stage) && Array.isArray(stage.jobs)) {
        for (const job of stage.jobs) {
          if (isRecord(job) && Array.isArray(job.steps)) stepLists.push(job.steps);
        }
      }
    }
  }

  for (const list of stepLists) {
    for (const step of list) {
      if (!isRecord(step) || step.enabled === false) continue;
      const stepSoft = step.continueOnError === true;

      for (const key of ["script", "bash", "pwsh", "powershell"] as const) {
        if (typeof step[key] === "string") {
          const cleaned = stripShellComments(step[key]);
          if (cleaned) {
            out.push({
              file,
              provider: "azure-pipelines",
              kind: "run",
              value: cleaned,
              softFail: stepSoft || hasShellSoftFail(cleaned),
            });
          }
        }
      }

      if (typeof step.task === "string" && step.task.trim()) {
        out.push({
          file,
          provider: "azure-pipelines",
          kind: "uses",
          value: step.task.trim(),
          softFail: stepSoft,
          inputs: parseInputs(step.inputs),
        });
      }
    }
  }
}

function extractBitbucketSteps(file: string, doc: Record<string, unknown>, out: CiStep[]): void {
  function visit(node: unknown): void {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (!isRecord(node)) return;

    if (Array.isArray(node.script)) {
      const raw = toCommandText(node.script);
      const cleaned = raw ? stripShellComments(raw) : "";
      if (cleaned) {
        out.push({
          file,
          provider: "bitbucket-pipelines",
          kind: "run",
          value: cleaned,
          softFail: hasShellSoftFail(cleaned),
        });
      }
    }

    for (const [key, child] of Object.entries(node)) {
      if (key !== "script") visit(child);
    }
  }

  visit(doc.pipelines);
}

function toCommandText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.filter((line): line is string => typeof line === "string").join("\n");
  }
  return undefined;
}

function stripShellComments(command: string): string {
  return command
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .join("\n");
}

function hasShellSoftFail(command: string): boolean {
  return /\|\|\s*(?:true|:|exit\s+0)\b/.test(command);
}

function isDisabledIf(condition: unknown): boolean {
  if (condition === false) return true;
  if (typeof condition === "string") {
    const cleaned = condition.replace(/^\$\{\{\s*|\s*\}\}$/g, "").trim();
    return cleaned === "false";
  }
  return false;
}

function parseInputs(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value)
    .filter(
      (entry): entry is [string, string | number | boolean] =>
        typeof entry[1] === "string" ||
        typeof entry[1] === "number" ||
        typeof entry[1] === "boolean",
    )
    .map(([key, entryValue]) => [key.toLowerCase(), String(entryValue)]);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
