# ProdReady

[![CI](https://github.com/hearty22/prodready-/actions/workflows/ci.yml/badge.svg)](https://github.com/hearty22/prodready-/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@hearty22/prodready)](https://www.npmjs.com/package/@hearty22/prodready)

Audit a repository for production readiness.

ProdReady reads a project, checks the files and commands that matter for shipping, and returns one score with a list of fixes. It runs locally and in CI. No server, no account, no telemetry.

> Status: v0.1.0. Twelve deterministic rules. Expect the rule set to grow.

## Why

Production readiness lives in a dozen places: CI config, tests, lockfiles, Dockerfiles, security policy, dependency updates. Small teams check a few of those and forget the rest.

ProdReady gives you one report and a score you can put on a PR. Each finding explains the problem and the fix.

## Install

```bash
pnpm add -D @hearty22/prodready
pnpm exec prodready .
```

Or run it without installing:

```bash
pnpm dlx @hearty22/prodready .
```

Requires Node.js 22 or newer.

## Usage

```bash
prodready [path] [options]
```

| Option                                | Description                                             |
| ------------------------------------- | ------------------------------------------------------- |
| `--format <terminal\|markdown\|json>` | Output format. Defaults to `terminal`.                  |
| `--fail-under <score>`                | Exit with code 1 when the score is below the threshold. |
| `--help`                              | Show usage.                                             |
| `--version`                           | Show the version.                                       |

Examples:

```bash
prodready .
prodready ./service --format json
prodready . --format markdown
prodready . --fail-under 80
```

Sample output:

```text
ProdReady v0.1.0
/home/facundo/projects/example-service

✓ Build       20/20  (100%)
✓ Tests       16/16  (100%)
✗ Security    22/42  (52%)
- Operate      n/a    (no rules)
✓ Docs        12/12  (100%)

✓ README has content
✓ License file
✓ Dependency lockfile
✓ CI workflow
- Docker build context
    No Dockerfile found; .dockerignore check skipped.
✓ Automated tests
- Dockerfile hardening
    No Dockerfile found; image checks skipped.
✓ No obvious secrets
✗ Dependency audit in CI
    No dependency audit step found in CI.
    fix: Run pnpm audit, npm audit, pip-audit, cargo audit, or govulncheck in CI.
✗ Security policy
    No SECURITY.md found.
    fix: Add a security policy with a private reporting channel.
✓ No committed env files
✗ Dependency updates
    No automated dependency update config found.
    fix: Add Dependabot or Renovate to keep dependencies current.

Score: 78/100
7 passed, 0 warnings, 3 failed, 2 skipped
```

## GitHub Action

```yaml
name: ProdReady

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hearty22/prodready-@main
        with:
          fail-under: 80
```

The action runs the committed `dist/cli.js` with Node 22, writes a Markdown report, posts or updates a PR comment, and fails when the score is below `fail-under`. It needs `pull-requests: write` to comment.

The action runs on GitHub-hosted runners. It does not need a self-hosted runner or a server.

## Rules

| Rule                        | Category | Weight | Checks                                                                               |
| --------------------------- | -------- | -----: | ------------------------------------------------------------------------------------ |
| `docs/readme`               | Docs     |      8 | `README.md` exists and has content and a heading.                                    |
| `docs/license`              | Docs     |      4 | A license file exists.                                                               |
| `build/lockfile`            | Build    |      8 | A dependency lockfile is committed (Node, Rust, Python, Go). Warns on more than one. |
| `build/ci`                  | Build    |     12 | A GitHub Actions workflow exists. Warns when it has no test step.                    |
| `build/dockerignore`        | Build    |      4 | A `.dockerignore` exists when there is a Dockerfile.                                 |
| `tests/present`             | Tests    |     16 | Test files or test annotations exist (pytest, cargo, Go, JS).                        |
| `operate/dockerfile`        | Operate  |      8 | Dockerfile is multi-stage and does not run as root. Skipped when absent.             |
| `security/secrets`          | Security |     12 | No obvious hardcoded secrets (AWS, GitHub, Slack, Stripe, private keys).             |
| `security/dependency-audit` | Security |      8 | CI runs a dependency audit.                                                          |
| `security/policy`           | Security |      6 | `SECURITY.md` exists.                                                                |
| `security/env-files`        | Security |     10 | No committed `.env*` files.                                                          |
| `security/updates`          | Security |      6 | Dependabot or Renovate is configured.                                                |

## Scoring

Each rule returns one status:

- `pass`: full weight.
- `warn`: half weight.
- `fail`: zero.
- `skip`: excluded from the total.

The score is the weighted average across all evaluated rules, rounded to an integer. The report shows the score per category, so a high total score cannot hide a weak security section.

## Development

```bash
pnpm install
pnpm dev .
pnpm test
pnpm typecheck
pnpm lint
pnpm build
node dist/cli.js .
```

The CLI is built with tsup. Tests use Vitest. `dist/cli.js` is committed because the GitHub Action runs that bundle directly. Run `pnpm build` before committing changes that affect the CLI.

## Architecture

```text
src/
├── cli.ts              # argument parsing, exit codes
├── core/
│   ├── fs.ts           # filesystem helpers
│   ├── report.ts       # terminal, Markdown, and JSON reports
│   ├── scanner.ts      # runs rules and builds the report
│   ├── score.ts        # weighted scoring
│   └── types.ts        # rule and report contracts
└── rules/
    ├── build/          # lockfile, CI, dockerignore
    ├── docs/           # README, license
    ├── operate/        # Dockerfile
    ├── security/       # secrets, audit, policy, env files, updates
    └── tests/          # test files
```

A rule is an object with `id`, `title`, `category`, `weight`, and `run(context)`. `run` returns a status and a list of findings. Adding a rule means dropping a file in `src/rules` and registering it in `src/rules/index.ts`.

## Roadmap

- Badge endpoint with the latest score.
- `.prodready.yml` config to disable rules or change weights.
- Deeper Python support (`pyproject.toml`, pytest, pip-audit).
- Optional checks for health endpoints, backups, and SBOMs.

## License

MIT
