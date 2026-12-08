import { ciRule } from "./build/ci";
import { dockerignoreRule } from "./build/dockerignore";
import { lockfileRule } from "./build/lockfile";
import { licenseRule } from "./docs/license";
import { readmeRule } from "./docs/readme";
import { dockerfileRule } from "./operate/dockerfile";
import { dependencyAuditRule } from "./security/dependency-audit";
import { envFilesRule } from "./security/env-files";
import { securityPolicyRule } from "./security/policy";
import { secretsRule } from "./security/secrets";
import { updatesRule } from "./security/updates";
import { testsRule } from "./tests/tests";
import type { Rule } from "../core/types";

export const rules: Rule[] = [
  readmeRule,
  licenseRule,
  lockfileRule,
  ciRule,
  dockerignoreRule,
  testsRule,
  dockerfileRule,
  secretsRule,
  dependencyAuditRule,
  securityPolicyRule,
  envFilesRule,
  updatesRule,
];
