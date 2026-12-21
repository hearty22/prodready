import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

import type { FsError, ScanContext, ScanFs } from "./types";

const IGNORED_DIRECTORIES = new Set([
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
  "target",
]);

export class InvalidTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTargetError";
  }
}

export function toPosixPath(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

export async function validateRootDirectory(root: string): Promise<void> {
  let stats;
  try {
    stats = await stat(root);
  } catch (error) {
    const code = getErrorCode(error);
    const detail = code === "ENOENT" ? "path does not exist" : (code ?? "cannot access path");
    throw new InvalidTargetError(`Invalid target "${root}": ${detail}.`);
  }

  if (!stats.isDirectory()) {
    throw new InvalidTargetError(`Invalid target "${root}": path is not a directory.`);
  }
}

export function compileIgnoreMatcher(patterns: string[] = []): (relPath: string) => boolean {
  return compileIgnoreRules(patterns).isIgnored;
}

function compileIgnoreRules(patterns: string[] = []) {
  const rules: Array<{
    matches: (relPath: string) => boolean;
    negated: boolean;
    prefix: string;
  }> = [];

  for (const raw of patterns) {
    const pattern = raw.trim();
    if (!pattern || pattern.startsWith("#")) continue;
    const negated = pattern.startsWith("!");
    const cleaned = toPosixPath(negated || pattern.startsWith("\\!") ? pattern.slice(1) : pattern)
      .replace(/^(?:\.\/|\/)+/, "")
      .replace(/\/+$/, "");
    if (!cleaned || (!negated && cleaned.startsWith("#"))) continue;

    const segments = cleaned.split("/");
    const firstGlob = segments.findIndex((segment) => /[*?[\]]/.test(segment));
    const prefix = firstGlob < 0 ? cleaned : segments.slice(0, firstGlob).join("/");
    const regex = firstGlob < 0 ? undefined : globToRegExp(cleaned);
    const matches = regex
      ? (relPath: string) => regex.test(relPath)
      : (relPath: string) => relPath === cleaned || relPath.startsWith(`${cleaned}/`);
    rules.push({ matches, negated, prefix });
  }

  const hasNegation = rules.some((rule) => rule.negated);

  function lastMatch(relPath: string): number {
    const paths = [relPath];
    if (hasNegation) {
      for (let i = relPath.lastIndexOf("/"); i > 0; i = relPath.lastIndexOf("/", i - 1)) {
        paths.push(relPath.slice(0, i));
      }
    }
    for (let i = rules.length - 1; i >= 0; i -= 1) {
      if (paths.some(rules[i]!.matches)) return i;
    }
    return -1;
  }

  return {
    isIgnored(relPath: string): boolean {
      const normalized = toPosixPath(relPath).replace(/^(?:\.\/|\/)+/, "");
      const rule = rules[lastMatch(normalized)];
      return rule?.negated === false;
    },
    canSkipDirectory(relPath: string): boolean {
      const index = lastMatch(relPath);
      if (rules[index]?.negated !== false) return false;
      return !rules
        .slice(index + 1)
        .some(
          ({ negated, prefix }) =>
            negated &&
            (!prefix ||
              prefix === relPath ||
              prefix.startsWith(`${relPath}/`) ||
              relPath.startsWith(`${prefix}/`)),
        );
    },
  };
}

function globToRegExp(glob: string): RegExp {
  let pattern = "^";
  let i = 0;

  while (i < glob.length) {
    if (glob.slice(i, i + 3) === "**/") {
      pattern += "(?:.+/)?";
      i += 3;
      continue;
    }
    if (glob.slice(i) === "/**") {
      pattern += "(?:/.*)?";
      break;
    }
    if (glob.slice(i, i + 2) === "**") {
      pattern += ".*";
      i += 2;
      continue;
    }
    const ch = glob[i]!;
    if (ch === "*") {
      pattern += "[^/]*";
    } else if (ch === "?") {
      pattern += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(ch)) {
      pattern += `\\${ch}`;
    } else {
      pattern += ch;
    }
    i += 1;
  }

  pattern += "$";
  return new RegExp(pattern);
}

export async function createScanFs(
  root: string,
  options: { ignore?: string[] } = {},
): Promise<ScanFs> {
  const { isIgnored, canSkipDirectory } = compileIgnoreRules(options.ignore);
  const files: string[] = [];
  const fsErrors: FsError[] = [];
  const seenErrors = new Set<string>();

  function recordError(relPath: string, operation: FsError["operation"], error: unknown): void {
    const normalized = relPath ? toPosixPath(relPath) : ".";
    const code = getErrorCode(error);
    const key = `${operation}:${normalized}:${code ?? ""}`;
    if (seenErrors.has(key)) return;
    seenErrors.add(key);
    fsErrors.push({
      path: normalized,
      operation,
      code,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  async function walk(directory: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      recordError(relative(root, directory), "readdir", error);
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(directory, entry.name);
      const relPath = toPosixPath(relative(root, fullPath));

      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name) || canSkipDirectory(relPath)) continue;
        await walk(fullPath);
        continue;
      }

      if (entry.isFile() && !isIgnored(relPath)) {
        files.push(relPath);
      }
    }
  }

  await walk(root);
  files.sort();

  const filesSet = new Set(files);
  const textCache = new Map<string, string | null>();

  return {
    root,
    files,
    fsErrors,
    async readText(relPath: string): Promise<string | undefined> {
      const normalized = toPosixPath(relPath).replace(/^(?:\.\/|\/)+/, "");
      if (isIgnored(normalized)) return undefined;
      if (textCache.has(normalized)) {
        return textCache.get(normalized) ?? undefined;
      }

      try {
        const text = await readFile(join(root, normalized), "utf8");
        textCache.set(normalized, text);
        return text;
      } catch (error) {
        const code = getErrorCode(error);
        if (code !== "ENOENT" && code !== "EISDIR" && code !== "ENOTDIR") {
          recordError(normalized, "readFile", error);
        }
        textCache.set(normalized, null);
        return undefined;
      }
    },
    async pathExists(relPath: string): Promise<boolean> {
      const normalized = toPosixPath(relPath).replace(/^(?:\.\/|\/)+/, "");
      if (isIgnored(normalized)) return false;
      if (filesSet.has(normalized)) return true;

      try {
        await stat(join(root, normalized));
        return true;
      } catch (error) {
        const code = getErrorCode(error);
        if (code !== "ENOENT" && code !== "ENOTDIR") {
          recordError(normalized, "stat", error);
        }
        return false;
      }
    },
  };
}

export async function getScanFs(context: ScanContext): Promise<ScanFs> {
  if (context.fs) return context.fs;
  const fs = await createScanFs(context.root);
  context.fs = fs;
  return fs;
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

export async function readText(target: string): Promise<string | undefined> {
  try {
    return await readFile(target, "utf8");
  } catch {
    return undefined;
  }
}

export async function listFiles(root: string): Promise<string[]> {
  const scanFs = await createScanFs(root);
  return scanFs.files;
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}
