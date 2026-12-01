#!/usr/bin/env node
// Refuse an automated PR that touches anything outside app code.
// Reads changed paths (one per line) on stdin; exits 1 and lists offenders if any.
//
// Why: the change was written from a public Discord message. PRs from a branch
// in this repo run CI with repo secrets, and CI runs the PR's own workflow
// files and package scripts — so CI config, deps and infra are off-limits here.

import { readFileSync } from 'node:fs';
import { disallowedPaths } from './lib.mjs';

const paths = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
const bad = disallowedPaths(paths);
if (bad.length) {
  console.error(`Refusing automated PR — it touches paths outside the allowlist:\n${bad.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`guard ok (${paths.length} path${paths.length === 1 ? '' : 's'})`);
