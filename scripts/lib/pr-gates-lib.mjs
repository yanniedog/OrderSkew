/**
 * Shared helpers for npm run pr:gates:check (merge-blocking PR gate audit).
 */
import { spawnSync } from 'node:child_process';
import { hasGh, ghJson, repoSlug } from './gh-pr-review-threads.mjs';
import { fetchPrMergeMeta, gateAutoMergeEnabled, gateBranchFreshMeta } from './pr-branch-sync.mjs';
import { gateExemptReason } from './pr-gate-exempt.mjs';
import { fetchRequiredCheckState } from './required-ci-checks.mjs';
import { runWorkflowScript } from './workflow-paths.mjs';

export const BOT_GATE_CHECK_NAMES = ['bot-feedback-gate'];

const FEEDBACK_PLAN_RE = /##\s*feedback\s+plan\b/i;

const DEFAULT_TIMEOUT_MIN = 35;
const DEFAULT_POLL_SEC = 45;
const MAX_TIMEOUT_MIN = 180;
const MAX_POLL_SEC = 600;

/** Positive finite number or fallback (avoids NaN watch loops). */
export function normalizePositiveNumber(value, fallback, max = Infinity) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

export function parseGateArgs(argv) {
  const out = {
    pr: null,
    watch: false,
    json: false,
    quiet: false,
    skipFeedbackPlan: false,
    preArm: false,
    timeoutMin: normalizePositiveNumber(
      process.env.PR_GATES_WATCH_MAX_MIN,
      DEFAULT_TIMEOUT_MIN,
      MAX_TIMEOUT_MIN,
    ),
    help: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--watch' || a === '-w') out.watch = true;
    else if (a === '--json') out.json = true;
    else if (a === '--quiet' || a === '-q') out.quiet = true;
    else if (a === '--skip-feedback-plan') out.skipFeedbackPlan = true;
    else if (a === '--pre-arm') out.preArm = true;
    else if (a === '--pr' && argv[i + 1]) out.pr = Number(argv[++i]);
    else if (a.startsWith('--pr=')) out.pr = Number(a.slice(5));
    else if (a === '--timeout-min' && argv[i + 1]) {
      out.timeoutMin = normalizePositiveNumber(argv[++i], DEFAULT_TIMEOUT_MIN, MAX_TIMEOUT_MIN);
    } else if (a.startsWith('--timeout-min=')) {
      out.timeoutMin = normalizePositiveNumber(
        a.slice('--timeout-min='.length),
        DEFAULT_TIMEOUT_MIN,
        MAX_TIMEOUT_MIN,
      );
    }
  }
  if (out.pr != null) {
    const pr = Number(out.pr);
    if (!Number.isInteger(pr) || pr <= 0) {
      out.pr = null;
      out.prError = 'invalid --pr (must be a positive integer)';
    } else {
      out.pr = pr;
    }
  }
  return out;
}

export function prForBranch(branch) {
  if (!branch || branch === 'main') return null;
  try {
    const rows = ghJson(['pr', 'list', '--state', 'open', '--head', branch, '--json', 'number,headRefName,baseRefName,state']);
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

export function resolvePrNumber(prArg) {
  if (prArg && Number.isFinite(prArg) && prArg > 0) {
    const view = ghJson(['pr', 'view', String(prArg), '--json', 'number,state,title,headRefName,baseRefName']);
    if (view.state !== 'OPEN') {
      return { error: `PR #${prArg} is not open (state=${view.state})` };
    }
    return { pr: view };
  }
  const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout?.trim();
  const row = prForBranch(branch);
  if (!row) {
    return { error: branch === 'main' ? 'on main — pass --pr <n>' : `no open PR for branch ${branch}` };
  }
  const view = ghJson(['pr', 'view', String(row.number), '--json', 'number,state,title,headRefName,baseRefName']);
  return { pr: view, branch };
}

export function fetchRequiredCi(prNumber, { ignoredNames = [] } = {}) {
  let pr;
  let repo;
  try {
    pr = ghJson([
      'pr',
      'view',
      String(prNumber),
      '--json',
      'headRefOid,baseRefName',
    ]);
    repo = repoSlug();
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const fallbackRequiredNames = (process.env.PR_REQUIRED_CHECKS || 'bot-feedback-gate')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const result = fetchRequiredCheckState({
    prNumber,
    repo: `${repo.owner}/${repo.name}`,
    headSha: pr.headRefOid,
    baseRefName: pr.baseRefName,
    fallbackRequiredNames,
    ignoredNames,
  });
  if (result.error) return { ok: false, error: result.error };
  return {
    ok: true,
    ...result,
    missing: result.missingNames.length > 0,
  };
}

export function gateCiRequired(prNumber) {
  const ci = fetchRequiredCi(prNumber);
  if (!ci.ok) {
    return { id: 'ci-required', pass: false, detail: ci.error, action: 'Fix gh auth or repo access; run gh pr checks <n>' };
  }
  if (ci.failed) {
    return {
      id: 'ci-required',
      pass: false,
      detail: `Failed: ${ci.failedNames.join(', ')}`,
      action: 'Fix failing required checks, then re-run pr:arm-and-park once',
    };
  }
  if (ci.pending) {
    return {
      id: 'ci-required',
      pass: false,
      detail: ci.missing
        ? 'Required checks have not reported on the current head yet'
        : 'Required checks still pending',
      pending: true,
      action: 'CI is pending; park without polling and re-run pr:arm-and-park on wake',
    };
  }
  return { id: 'ci-required', pass: true, detail: 'All required checks passed' };
}

export function gateGithubBotChecks(prNumber) {
  const exact = fetchRequiredCi(prNumber);
  if (!exact.ok) {
    return {
      id: 'github-bot-gates',
      pass: false,
      detail: exact.error,
      action: 'Ensure the pr-bot-feedback-check workflow ran on the PR head',
    };
  }
  const failed = new Set(exact.failedNames || []);
  const pending = new Set(exact.pendingNames || []);
  const missing = new Set(exact.missingNames || []);
  const parts = [];
  let pass = true;
  for (const name of BOT_GATE_CHECK_NAMES) {
    if (missing.has(name)) {
      parts.push(`${name}: not reported yet`);
      pass = false;
    } else if (failed.has(name)) {
      parts.push(`${name}: failure`);
      pass = false;
    } else if (pending.has(name)) {
      parts.push(`${name}: pending`);
      pass = false;
    } else {
      parts.push(`${name}: pass`);
    }
  }
  return {
    id: 'github-bot-gates',
    pass,
    detail: parts.join('; '),
    action: pass
      ? undefined
      : 'Resolve substantive review threads and refresh bot-feedback-gate on the PR head',
  };
}

export function runNodeScript(scriptName, extraArgs = [], opts = {}) {
  return runWorkflowScript(scriptName, extraArgs, opts);
}

export function gateWaitForBots(prNumber, githubBotGate) {
  const exempt = gateExemptReason(prNumber);
  if (exempt) {
    return {
      id: 'wait-for-bots',
      pass: true,
      detail: `Skipped (${exempt} — gate-exempt chore PR)`,
      skipped: true,
    };
  }
  const { exitCode, stderr, stdout } = runNodeScript('wait_for_bots.mjs', ['--pr', String(prNumber)]);
  if (exitCode === 0) {
    return { id: 'wait-for-bots', pass: true, detail: 'Bot wait satisfied (exit 0)', exitCode };
  }
  const msg = stderr || stdout || `exit ${exitCode}`;
  return {
    id: 'wait-for-bots',
    pass: false,
    detail: msg.split('\n').slice(-3).join(' '),
    exitCode,
    action:
      exitCode === 2
        ? `Re-run npm run wait-for-bots -- --pr ${prNumber} after CI settles`
        : `npm run wait-for-bots -- --pr ${prNumber} (exit 1 = missing bots or error — do not merge)`,
  };
}

export function gateBotFeedback(prNumber) {
  const exempt = gateExemptReason(prNumber);
  if (exempt) {
    return {
      id: 'pr-bot-feedback-check',
      pass: true,
      detail: `Skipped (${exempt} — gate-exempt chore PR)`,
      skipped: true,
    };
  }
  const { exitCode, stderr, stdout } = runNodeScript('pr-bot-feedback-check.mjs', [
    '--pr',
    String(prNumber),
    '--quiet',
    '--skip-bot-presence',
  ]);
  if (exitCode === 0) {
    return { id: 'pr-bot-feedback-check', pass: true, detail: 'Thread closure gate passed', exitCode };
  }
  return {
    id: 'pr-bot-feedback-check',
    pass: false,
    detail: (stderr || stdout || `exit ${exitCode}`).split('\n').slice(0, 4).join(' '),
    exitCode,
    action: `Close substantive threads in-thread; npm run pr:bot-feedback-check -- --pr ${prNumber}`,
  };
}

export function hasFeedbackPlanComment(prNumber) {
  const { owner, name } = repoSlug();
  const r = spawnSync(
    'gh',
    ['api', `repos/${owner}/${name}/issues/${prNumber}/comments`, '--paginate', '--slurp'],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    throw new Error((r.stderr || r.stdout || 'gh api issue comments failed').trim());
  }
  const comments = JSON.parse(r.stdout || '[]');
  const list = (Array.isArray(comments) ? comments : []).flatMap((page) =>
    Array.isArray(page) ? page : [],
  );
  return list.some((c) => FEEDBACK_PLAN_RE.test(c.body || ''));
}

export function gateFeedbackPlan(prNumber, { skip, waitPass, feedbackPass }) {
  if (skip) {
    return { id: 'feedback-plan', pass: true, detail: 'Skipped (--skip-feedback-plan)', skipped: true };
  }
  if (feedbackPass) {
    return { id: 'feedback-plan', pass: true, detail: 'Thread gate passed — synthesis complete' };
  }
  if (!waitPass) {
    return {
      id: 'feedback-plan',
      pass: true,
      detail: 'Deferred until wait-for-bots exit 0 (WORKFLOW.md step 5b)',
      waived: true,
    };
  }
  if (hasFeedbackPlanComment(prNumber)) {
    return { id: 'feedback-plan', pass: true, detail: '## Feedback plan found on PR' };
  }
  return {
    id: 'feedback-plan',
    pass: false,
    detail: 'Bot wait ready but no ## Feedback plan comment and threads still open',
    action: `Post one ## Feedback plan on PR #${prNumber} before in-thread replies (WORKFLOW.md step 5b)`,
  };
}

export function gateShipCloseoutSubgates(waitGate, feedbackGate) {
  const pass = waitGate.pass && feedbackGate.pass;
  const waiting = !pass && waitGate.exitCode === 2 && feedbackGate.pass;
  return {
    id: 'ship-closeout-subgates',
    pass,
    exitCode: pass ? 0 : waiting ? 2 : 1,
    detail: pass
      ? 'Same checks ship:closeout:strict runs on topic branches (merge blockers clear)'
      : 'ship:closeout:strict would exit 2 until wait-for-bots and pr:bot-feedback-check pass',
    action: pass ? undefined : 'npm run ship:closeout:strict (after fixes above)',
    note: 'ship:closeout:strict exit 0 on an open PR branch only after merge/close; use pr:gates:check for merge readiness',
  };
}

export function evaluateGates(prNumber, options = {}) {
  if (!hasGh()) {
    return {
      prNumber,
      pass: false,
      gates: [
        {
          id: 'gh-auth',
          pass: false,
          detail: 'gh CLI missing or not on PATH',
          action: 'Install GitHub CLI and run gh auth login',
        },
      ],
    };
  }

  // Pre-arm evaluation (before enabling auto-merge): auto-merge and
  // branch-fresh are resolved by the arming/sync step itself, so requiring
  // them up front would deadlock. Everything else must already pass.
  const preArm = Boolean(options.preArm);
  let branchFresh = { id: 'branch-fresh', pass: true, skipped: true };
  let autoMergeGate = { id: 'auto-merge', pass: true, skipped: true };
  if (!preArm) {
    try {
      const meta = fetchPrMergeMeta(prNumber);
      branchFresh = gateBranchFreshMeta(meta);
      autoMergeGate = gateAutoMergeEnabled(meta);
    } catch (e) {
      branchFresh = { id: 'branch-fresh', pass: false, detail: e.message };
    }
  }

  const ci = gateCiRequired(prNumber);
  const ghBot = gateGithubBotChecks(prNumber);
  const wait = gateWaitForBots(prNumber, ghBot);
  const feedback = gateBotFeedback(prNumber);
  const plan = gateFeedbackPlan(prNumber, {
    skip: options.skipFeedbackPlan,
    waitPass: wait.pass,
    feedbackPass: feedback.pass,
  });
  const closeout = gateShipCloseoutSubgates(wait, feedback);

  const gates = [
    { id: 'gh-auth', pass: true, detail: 'gh available' },
    branchFresh,
    autoMergeGate,
    ci,
    ghBot,
    wait,
    feedback,
    plan,
    closeout,
  ];

  return {
    prNumber,
    pass: gates.every((g) => g.pass),
    gates,
  };
}

export { hasGh, repoSlug };
