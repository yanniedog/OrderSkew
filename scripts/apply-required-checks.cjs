'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const REQUIRED_CHECKS = 'calculator,bot-feedback-gate';
const result = spawnSync(
  process.execPath,
  [path.join(__dirname, 'apply-branch-protection.mjs'), ...process.argv.slice(2)],
  { stdio: 'inherit', env: { ...process.env, PR_REQUIRED_CHECKS: REQUIRED_CHECKS } },
);
process.exit(result.status ?? 1);
