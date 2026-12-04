#!/usr/bin/env node
/**
 * Enable squash auto-merge for a PR (WORKFLOW.md step 7).
 * Syncs branch when behind, then enables gh pr merge --auto --squash --delete-branch.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchPrMergeMeta, progressPullRequest } from './lib/pr-branch-sync.mjs';
import { checkDefaultBase } from './lib/pr-base-guard.mjs';
import { mergeCommandLine, PR_MERGE_FLAGS } from './lib/pr-merge.mjs';
import { hasGh } from './lib/gh-pr-review-threads.mjs';

function parseArgs(argv) {
  const out = { pr: null, dryRun: false, enableOnly: false, noSync: false, help: false };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--enable-only') out.enableOnly = true;
    else if (a === '--no-sync') out.noSync = true;
    else if (a === '--pr' && argv[i + 1]) out.pr = Number(argv[++i]);
    else if (a.startsWith('--pr=')) out.pr = Number(a.slice(5));
  }
  if (out.pr != null && (!Number.isInteger(out.pr) || out.pr <= 0)) {
    out.prError = 'invalid --pr (positive integer required)';
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(`Usage: npm run pr:merge -- --pr <n> [--enable-only] [--no-sync] [--dry-run]

Default merge: ${mergeCommandLine('<n>')}
Flags: ${PR_MERGE_FLAGS.join(' ')}

Runs npm run pr:gates:check --pre-arm first (all gates except auto-merge/branch-fresh, which arming itself resolves) and refuses to arm auto-merge unless it exits 0.`);
    process.exit(0);
  }
  if (!hasGh()) {
    console.error('pr-merge: install gh CLI and authenticate (gh auth login)');
    process.exit(1);
  }
  if (args.prError) {
    console.error(`pr-merge: ${args.prError}`);
    process.exit(1);
  }
  if (!args.pr) {
    console.error('pr-merge: --pr <n> required');
    process.exit(1);
  }

  let meta;
  try {
    meta = fetchPrMergeMeta(args.pr);
  } catch (error) {
    console.error(`pr-merge: ${error.message}`);
    process.exit(1);
  }
  const baseGuard = checkDefaultBase(meta.baseRefName);
  if (!baseGuard.covered) {
    console.error(`pr-merge: ${baseGuard.detail}`);
    process.exit(3);
  }

  const gates = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./pr-gates-check.mjs', import.meta.url)), '--pr', String(args.pr), '--quiet', '--pre-arm'],
    { stdio: 'inherit' },
  );
  if (gates.status !== 0) {
    console.error('pr-merge: gates are not green (npm run pr:gates:check); refusing to arm auto-merge');
    process.exit(gates.status === 2 ? 2 : 3);
  }

  const syncBranch = !args.noSync && !args.enableOnly;
  const r = progressPullRequest(args.pr, {
    dryRun: args.dryRun,
    syncBranch,
    enableAuto: true,
    markReady: true,
  });
  if (r.ready) console.log(`ready ${r.ready.action}: ${r.ready.detail}`);
  if (r.sync && syncBranch) console.log(`sync ${r.sync.action}: ${r.sync.detail}`);
  if (r.autoMerge) console.log(`auto-merge ${r.autoMerge.action}: ${r.autoMerge.detail}`);
  if (r.blocked) process.exit(r.sync?.exitCode === 2 ? 2 : 1);
  process.exit(r.ok ? 0 : 1);
}

main();
