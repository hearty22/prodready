import type { CategoryScore, Report, RuleStatus } from "./types";

const STATUS_ICON: Record<RuleStatus, string> = {
  pass: "✓",
  warn: "!",
  fail: "✗",
  skip: "-",
};

export function renderTerminal(report: Report, version: string): string {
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
    `${report.counts.pass} passed, ${report.counts.warn} warnings, ${report.counts.fail} failed, ${report.counts.skip} skipped`,
  );

  return lines.join("\n");
}

export function renderJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

export function renderMarkdown(report: Report, version: string): string {
  const lines = [
    "## ProdReady report",
    "",
    `**Score: ${report.score}/100** · ${report.counts.pass} passed · ${report.counts.warn} warnings · ${report.counts.fail} failed · ${report.counts.skip} skipped`,
    "",
    "| Category | Score |",
    "| --- | ---: |",
  ];

  for (const category of report.categories) {
    const score =
      category.max === 0 ? "n/a" : `${category.earned}/${category.max} (${category.percent}%)`;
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

function categoryIcon(category: CategoryScore): string {
  return STATUS_ICON[category.status];
}

function formatScore(category: CategoryScore): string {
  if (category.max === 0) return "  n/a      (no rules)";
  return `${String(category.earned).padStart(4)}/${String(category.max).padEnd(3)} (${category.percent}%)`;
}
