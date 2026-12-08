export const CATEGORY_ORDER = ["build", "tests", "security", "operate", "docs"] as const;

export type Category = (typeof CATEGORY_ORDER)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  build: "Build",
  tests: "Tests",
  security: "Security",
  operate: "Operate",
  docs: "Docs",
};

export type Severity = "error" | "warning" | "info";
export type RuleStatus = "pass" | "warn" | "fail" | "skip";

export interface Finding {
  severity: Severity;
  message: string;
  fix?: string;
  path?: string;
}

export interface RuleOutcome {
  status: RuleStatus;
  findings: Finding[];
}

export interface ScanContext {
  root: string;
}

export interface Rule {
  id: string;
  title: string;
  category: Category;
  weight: number;
  run(context: ScanContext): RuleOutcome | Promise<RuleOutcome>;
}

export interface RuleResult {
  ruleId: string;
  title: string;
  category: Category;
  weight: number;
  status: RuleStatus;
  findings: Finding[];
}

export interface CategoryScore {
  category: Category;
  label: string;
  status: RuleStatus;
  earned: number;
  max: number;
  percent: number;
}

export interface ReportCounts {
  pass: number;
  warn: number;
  fail: number;
  skip: number;
}

export interface Report {
  root: string;
  score: number;
  categories: CategoryScore[];
  results: RuleResult[];
  counts: ReportCounts;
  generatedAt: string;
}
