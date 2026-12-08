import { createRequire } from "node:module";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { renderJson, renderMarkdown, renderTerminal } from "./core/report";
import { scan } from "./core/scanner";
import { rules } from "./rules";

const require = createRequire(import.meta.url);
const packageJson = require("../package.json") as { version: string };
const VERSION = packageJson.version;

const USAGE = `ProdReady: audit a repository for production readiness.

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

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: "string", short: "f", default: "terminal" },
      "fail-under": { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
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
  let output: string;
  if (format === "json") {
    output = renderJson(report);
  } else if (format === "markdown") {
    output = renderMarkdown(report, VERSION);
  } else {
    output = renderTerminal(report, VERSION);
  }
  console.log(output);

  const failUnderValue = values["fail-under"];
  if (failUnderValue !== undefined) {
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
