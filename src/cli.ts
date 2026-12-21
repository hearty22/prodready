import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import packageJson from "../package.json";
import { ConfigError, loadConfig } from "./core/config";
import { InvalidTargetError, validateRootDirectory } from "./core/fs";
import { renderJson, renderMarkdown, renderTerminal } from "./core/report";
import { scan } from "./core/scanner";
import { rules } from "./rules";

const VERSION = packageJson.version;

const USAGE = `ProdReady: audit a repository for production readiness.

Usage:
  prodready [path] [options]

Options:
  -f, --format <terminal|markdown|json>
                                Output format (default: terminal)
  -c, --config <path>           Path to config file (default: .prodready.yml)
      --fail-under <score>      Exit 1 when the score is below this value
      --list-rules              List registered rules, categories, and weights
  -h, --help                    Show this help
  -v, --version                 Show the version

Examples:
  prodready .
  prodready ./service --format json
  prodready . --config .prodready.yml --fail-under 80`;

export interface CliIo {
  stdout(message: string): void;
  stderr(message: string): void;
}

const defaultIo: CliIo = {
  stdout: (message) => console.log(message),
  stderr: (message) => console.error(message),
};

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        format: { type: "string", short: "f", default: "terminal" },
        config: { type: "string", short: "c" },
        "fail-under": { type: "string" },
        "list-rules": { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }

  const { values, positionals } = parsed;

  if (values.help) {
    io.stdout(USAGE);
    return 0;
  }

  if (values.version) {
    io.stdout(VERSION);
    return 0;
  }

  if (values["list-rules"]) {
    for (const { id, category, weight } of rules) {
      io.stdout(`${id}\t${category}\t${weight}`);
    }
    return 0;
  }

  const format = values.format;
  if (format !== "terminal" && format !== "markdown" && format !== "json") {
    io.stderr(`Unknown format: ${format}. Use terminal, markdown, or json.`);
    return 2;
  }

  let cliFailUnder: number | undefined;
  if (values["fail-under"] !== undefined) {
    cliFailUnder = Number(values["fail-under"]);
    if (!Number.isFinite(cliFailUnder) || cliFailUnder < 0 || cliFailUnder > 100) {
      io.stderr("--fail-under must be a number between 0 and 100.");
      return 2;
    }
  }

  const root = resolve(positionals[0] ?? process.cwd());
  const knownRuleIds = new Set(rules.map((rule) => rule.id));

  try {
    await validateRootDirectory(root);
    const config = await loadConfig(root, values.config, knownRuleIds);
    const report = await scan(root, rules, { config, strictRoot: true });

    let output: string;
    if (format === "json") {
      output = renderJson(report);
    } else if (format === "markdown") {
      output = renderMarkdown(report, VERSION);
    } else {
      output = renderTerminal(report, VERSION);
    }
    io.stdout(output);

    const threshold = cliFailUnder ?? config.failUnder;
    if (threshold !== undefined && report.score < threshold) {
      return 1;
    }
    return 0;
  } catch (error) {
    if (error instanceof InvalidTargetError || error instanceof ConfigError) {
      io.stderr(error.message);
      return 2;
    }
    io.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
