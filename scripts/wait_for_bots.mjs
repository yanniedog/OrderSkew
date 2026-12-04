#!/usr/bin/env node
import { writeJsonAtomically, readJsonState } from './lib/bot-wait-state.mjs';
import { fetchRequiredCi } from './lib/pr-gates-lib.mjs';
import { requiredCiWaitResult, applyReviewerPolicy, reviewWaitIgnoredChecks } from './lib/bot-wait-ci.mjs';
/**
 * Dynamic pre-merge settlement gate (WORKFLOW.md step 5).
 * Reviewers are advisory by default, so exit 0 means required CI has settled.
 * Repositories may explicitly require reviewers, in which case their activity
 * and the quiet window are also enforced.
 * Exit 2 = still waiting; exit 1 = error or an explicit requirement timed out.
 */
import { startHeadWaitClock, elapsedHeadWait, setExplicitWaitClock } from './lib/bot-wait-clock.mjs';
import { isBotNoise } from './lib/bot-noise.mjs';
import { readReviewActivity } from './lib/pr-review-activity.mjs';
import { reviewActivityEvents } from './lib/bot-wait-presence.mjs';
import { fetchReviewHistory } from './lib/pr-review-history.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleepMs } from 'node:timers/promises';
import {
  allKnownBotLogins,
  formatRequiredKeys,
  blockingMissingRequiredKeys,
  eventSatisfiesRequiredKey,
  isReviewerNonsenseFailure,
  missingRequiredKeysFromEvents,
  parseRequiredKeys,
  resolveRequiredKeys,
} from './lib/bot-wait-config.mjs';

const POLL_INTERVAL_SEC = Number(process.env.BOT_WAIT_POLL_SEC || 45);
const QUIET_WINDOW_SEC = Number(process.env.BOT_WAIT_QUIET_SEC || 90);
const MIN_WAIT_SEC = Number(process.env.BOT_WAIT_MIN_SEC || 60);
const MAX_WAIT_MIN = Number(process.env.BOT_WAIT_MAX_MIN || 28);

function sh(file, args) {
  try {
    return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function gh(args, { json = false } = {}) {
  const r = spawnSync('gh', args, { encoding: 'utf8' });
  if (r.error) return { ok: false, error: r.error.message };
  if (r.status !== 0) {
    return { ok: false, error: (r.stderr || '').trim() || `gh exit ${r.status}` };
  }
  const stdout = (r.stdout || '').trim();
  if (json && stdout) {
    try {
      return { ok: true, data: JSON.parse(stdout) };
    } catch (e) {
      return { ok: false, error: `Invalid JSON from gh: ${e.message}` };
    }
  }
  return { ok: true, data: stdout };
}

function hasGh() {
  return spawnSync('gh', ['--version'], { stdio: 'ignore' }).status === 0;
}

function repoRoot() {
  return sh('git', ['rev-parse', '--show-toplevel']) || process.cwd();
}

function currentBranch() {
  return sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
}

function isTopicBranch(b) {
  return /^(agent|feat|fix)\//.test(b);
}

function parseArgs(argv) {
  const out = {
    pr: null,
    watch: false,
    botTag: false,
    since: null,
    help: false,
    requireBots: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--watch' || a === '-w') out.watch = true;
    else if (a === '--bot-tag') out.botTag = true;
    else if (a === '--pr' && argv[i + 1]) out.pr = Number(argv[++i]);
    else if (a.startsWith('--pr=')) out.pr = Number(a.slice(5));
    else if ((a === '--since' || a === '--anchor') && argv[i + 1]) out.since = argv[++i];
    else if (a.startsWith('--since=') || a.startsWith('--anchor=')) out.since = a.split('=').slice(1).join('=');
    else if (a === '--require-bots' && argv[i + 1]) {
      out.requireBots = parseRequiredKeys(argv[++i]);
    } else if (a.startsWith('--require-bots=')) {
      out.requireBots = parseRequiredKeys(a.slice('--require-bots='.length));
    }
  }
  return out;
}

function statePath(prNumber) {
  const relative = path.join('ar-bot-wait', `${prNumber}.json`);
  const resolved = spawnSync('git', ['rev-parse', '--git-path', relative], {
    encoding: 'utf8',
  });
  const gitPath = (resolved.stdout || '').trim();
  if (resolved.status === 0 && gitPath) {
    return path.isAbsolute(gitPath) ? gitPath : path.resolve(repoRoot(), gitPath);
  }
  return path.join(repoRoot(), '.git', relative);
}

function readState(prNumber) {
  const p = statePath(prNumber);
  if (!fs.existsSync(p)) return null;
  try {
    return readJsonState(p);
  } catch {
    return null;
  }
}

function writeState(prNumber, state) {
  const p = statePath(prNumber);
  writeJsonAtomically(p, state);
}

function resolveRepo() {
  const r = gh(['repo', 'view', '--json', 'nameWithOwner'], { json: true });
  if (!r.ok || !r.data?.nameWithOwner) return null;
  const [owner, name] = r.data.nameWithOwner.split('/');
  return { owner, name };
}

function resolvePr(prArg, branch) {
  const fields = 'number,createdAt,updatedAt,headRefName,headRefOid';
  if (prArg) {
    const r = gh(['pr', 'view', String(prArg), '--json', fields], { json: true });
    if (!r.ok) return { error: r.error };
    return { pr: r.data };
  }
  if (!branch) return { pr: null };
  const r = gh(['pr', 'list', '--state', 'open', '--head', branch, '--json', fields], {
    json: true,
  });
  if (!r.ok) return { error: r.error };
  const arr = Array.isArray(r.data) ? r.data : [];
  return { pr: arr.length > 0 ? arr[0] : null };
}

function isKnownBotLogin(login, knownSet) {
  if (!login) return false;
  return knownSet.has(login.toLowerCase());
}

function fetchBotActivity(owner, name, prNumber) {
  let pr;
  try { pr = readReviewActivity(owner, name, prNumber); }
  catch (error) { return { error: error.message, events: [] }; }


  try { pr.reviews = { nodes: fetchReviewHistory(owner, name, prNumber) }; }
  catch (error) { return { error: error.message, events: [] }; }
  const events = reviewActivityEvents(pr);
  events.sort((a, b) => new Date(a.at) - new Date(b.at));
  return { events };
}

function ignoredCheckNames() {
  return reviewWaitIgnoredChecks(process.env.BOT_WAIT_IGNORE_CHECK_NAMES);
}

/** Match full `gh pr checks` name or trailing job segment (e.g. `workflow / job`). */
function checkNameMatchesIgnore(checkName, ignore) {
  const lower = (checkName || '').toLowerCase();
  if (ignore.has(lower)) return true;
  const slash = lower.lastIndexOf('/');
  const tail = slash >= 0 ? lower.slice(slash + 1).trim() : lower;
  return ignore.has(tail);
}

function fetchChecks(prNumber) {
  const r = spawnSync('gh', ['pr', 'checks', String(prNumber), '--required', '--json', 'name,bucket,state'], {
    encoding: 'utf8',
  });
  if (r.status === 8) return { pending: true };
  if (r.status !== 0) {
    const msg = (r.stderr || '').trim() || `gh pr checks exit ${r.status}`;
    if (/no required checks reported|no checks reported/i.test(msg)) return { pending: false };
    return { pending: true, error: msg };
  }
  const stdout = (r.stdout || '').trim();
  if (!stdout) return { pending: true };
  try {
    const checks = JSON.parse(stdout);
    const ignore = ignoredCheckNames();
    const pending =
      Array.isArray(checks) &&
      checks.some((c) => {
        if (checkNameMatchesIgnore(c.name, ignore)) return false;
        return c.bucket === 'pending';
      });
    return { pending };
  } catch (e) {
    return { pending: true, error: `Invalid JSON from gh pr checks: ${e.message}` };
  }
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function evaluate({ prNumber, anchorIso, expectedHeadSha, state, repo: repoIn, requiredKeys }) {
  const anchor = new Date(anchorIso);
  if (!Number.isFinite(anchor.getTime())) {
    return { status: 'error', message: `Invalid anchor time: ${anchorIso}` };
  }

  const repo = repoIn || resolveRepo();
  if (!repo) return { status: 'error', message: 'Could not resolve repository (gh repo view).' };

  if (requiredKeys.length === 0) return requiredCiWaitResult(fetchRequiredCi(prNumber, { ignoredNames: [...ignoredCheckNames()] }));
  const checks = fetchChecks(prNumber);
  if (checks.error && !checks.pending) return { status: 'error', message: checks.error };

  const knownBots = allKnownBotLogins(requiredKeys);
  const elapsedMs = elapsedHeadWait(state, anchor);
  const maxMs = MAX_WAIT_MIN * 60 * 1000;

  const activity = fetchBotActivity(repo.owner, repo.name, prNumber);
  if (activity.error) return { status: 'error', message: activity.error };

  const anchorMs = anchor.getTime();
  const knownEvents = activity.events.filter(
    (e) => isKnownBotLogin(e.login, knownBots) && new Date(e.at).getTime() >= anchorMs,
  );
  const botEventsSinceAnchor = knownEvents.filter(
    (e) => !isBotNoise(e.body) && !isReviewerNonsenseFailure(e.body),
  );
  const seenLogins = [...new Set(botEventsSinceAnchor.map((e) => e.login))];
  const unsatisfied = missingRequiredKeysFromEvents(requiredKeys, knownEvents, {
    expectedHeadSha,
  });
  const missing = blockingMissingRequiredKeys(unsatisfied, knownEvents, {
    expectedHeadSha,
  });
  const allRequiredPosted = missing.length === 0;
  const lastBotAt =
    botEventsSinceAnchor.length > 0
      ? new Date(botEventsSinceAnchor[botEventsSinceAnchor.length - 1].at)
      : null;
  const quiet =
    allRequiredPosted &&
    (lastBotAt === null ||
      Date.now() - lastBotAt.getTime() >= QUIET_WINDOW_SEC * 1000);


  const checksReady = !checks.pending;
  const minElapsed = elapsedMs >= MIN_WAIT_SEC * 1000;

  if (state?.readyAt) {
    const readyAt = new Date(state.readyAt);
    if (Number.isFinite(readyAt.getTime()) && readyAt >= anchor && allRequiredPosted && quiet && checksReady) {
      return {
        status: 'ready',
        message: `Bot wait already satisfied at ${state.readyAt} (cached; required bots present).`,
        botsSeen: seenLogins,
        missing: [],
      };
    }
  }

  if (checksReady && minElapsed && allRequiredPosted && quiet) {
    const posted = requiredKeys.filter(
      (key) => knownEvents.some((event) => eventSatisfiesRequiredKey(event.login, event.body, key, { expectedHeadSha })),
    );
    const excused = requiredKeys.filter((key) => !posted.includes(key));
    const message = excused.length
      ? `Bot wait satisfied (${QUIET_WINDOW_SEC}s quiet). Posted: ${posted.join(', ') || 'none'}. Non-blocking or excused: ${excused.join(', ')}.`
      : `Bot wait satisfied (required bots posted since anchor; ${QUIET_WINDOW_SEC}s quiet). Clear to sweep threads.`;
    return {
      status: 'ready',
      message,
      lastBotAt: lastBotAt?.toISOString() || null,
      botsSeen: seenLogins,
      missing: [],
    };
  }

  if (elapsedMs > maxMs) {
    if (missing.length) {
      return {
        status: 'timeout',
        message:
          `Required bot(s) never posted before safety cap (${MAX_WAIT_MIN} min): ${missing.join(', ')}. ` +
          `DO NOT MERGE. Tag bots or extend cap; expected: ${formatRequiredKeys(requiredKeys)}.`,
        missing,
        botsSeen: seenLogins,
      };
    }
    return {
      status: 'timeout',
      message:
        `Bot wait safety cap (${MAX_WAIT_MIN} min) exceeded since wait start ${state?.waitStartedAt || anchor.toISOString()} ` +
        'without satisfying quiet window. Re-sweep manually or tag bots again.',
    };
  }

  const waitParts = [];
  if (!checksReady) waitParts.push('CI checks still pending');
  if (missing.length) {
    waitParts.push(`waiting for required bot(s): ${missing.join(', ')} (${formatRequiredKeys(missing)})`);
  }
  if (allRequiredPosted && !quiet) {
    if (lastBotAt) {
      waitParts.push(
        `need ${QUIET_WINDOW_SEC}s quiet after last bot (last activity ${formatDuration(Date.now() - lastBotAt.getTime())} ago)`,
      );
    } else {
      waitParts.push(`need ${QUIET_WINDOW_SEC}s quiet after required bots post`);
    }
  }
  if (!minElapsed) {
    waitParts.push(`${Math.ceil((MIN_WAIT_SEC * 1000 - elapsedMs) / 1000)}s until minimum wait`);
  }

  return {
    status: 'waiting',
    message: `PR #${prNumber}: ${waitParts.join('; ')}.`,
    elapsedMs,
    remainingCapMs: maxMs - elapsedMs,
    lastBotAt: lastBotAt?.toISOString() || null,
    botsSeen: seenLogins,
    missing,
  };
}

function printHelp(requiredKeys) {
  console.log(`Usage: npm run wait-for-bots -- [options]

Check required CI. When reviewers are explicitly required, also wait for their activity.

Options:
  --pr <n>              Pull request number (default: open PR for current branch)
  --watch, -w           Poll every ${POLL_INTERVAL_SEC}s until ready or cap
  --bot-tag             Reset wait anchor to now (after @mentioning bots)
  --since <iso>         Anchor wait window to timestamp (ISO 8601)
  --require-bots <list> Comma-separated required keys (default: off)
  --help, -h            Show this help

Exit codes: 0 ready | 2 still waiting | 1 error or required bots missing at cap (DO NOT MERGE)

Env: BOT_WAIT_POLL_SEC, BOT_WAIT_QUIET_SEC, BOT_WAIT_MIN_SEC, BOT_WAIT_MAX_MIN,
     AR_BOT_WAIT_REQUIRED (or BOT_WAIT_REQUIRED) — comma-separated bot keys or off
     BOT_WAIT_IGNORE_CHECK_NAMES — comma-separated gh pr checks names to ignore (CI self-gate)

Required bots: ${formatRequiredKeys(requiredKeys)}
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const requiredKeys = resolveRequiredKeys(args.requireBots);

  if (args.help) {
    printHelp(requiredKeys);
    process.exit(0);
  }

  const branch = currentBranch();
  const prArg = args.pr;

  if (!prArg && (!branch || !isTopicBranch(branch))) {
    process.exit(0);
  }

  if (!hasGh()) {
    console.error('>>> BOT WAIT ERROR: gh CLI required on topic branches (install gh and gh auth login).');
    process.exit(1);
  }

  const resolved = resolvePr(prArg, branch);
  if (resolved.error) {
    console.error(`>>> BOT WAIT ERROR: ${resolved.error}`);
    process.exit(1);
  }
  if (!resolved.pr?.number) {
    process.exit(0);
  }

  const prNumber = resolved.pr.number;
  const headSha = resolved.pr.headRefOid;
  const repo = resolveRepo();
  if (!repo) {
    console.error('>>> BOT WAIT ERROR: Could not resolve repository (gh repo view).');
    process.exit(1);
  }
  let state = readState(prNumber) || {};
  const previousWaitStartedAt = state.waitStartedAt;
  startHeadWaitClock(state, headSha, Boolean(args.botTag));
  let clockNeedsPersistence = state.waitStartedAt !== previousWaitStartedAt;
  const persistWaitState = () => {
    writeState(prNumber, state);
    clockNeedsPersistence = false;
  };
  const anchorFromPr = resolved.pr.createdAt;
  // Head identity scopes Qwen reviews; PR-wide updatedAt includes unrelated comments.
  // Retain all potentially valid reviews when migrating or switching heads.
  const anchorFromHead = anchorFromPr;

  if (args.botTag) {
    const anchorIso = new Date().toISOString();
    Object.assign(state, { anchor: anchorIso, readyAt: null, requiredKeys, headSha, waitStartedAt: state.waitStartedAt });
    persistWaitState();
    console.log(`>>> BOT WAIT: anchor reset (bot-tag) at ${anchorIso} for PR #${prNumber}`);
    console.log(`>>> Required: ${formatRequiredKeys(requiredKeys)}`);
    console.log('>>> Re-run wait-for-bots until exit 0 before synthesis or merge.');
  } else if (args.since) {
    try { setExplicitWaitClock(state, args.since); }
    catch (error) { console.error(error.message); process.exit(1); }
    state.anchor = args.since;
    state.headSha = headSha;
    state.readyAt = null;
    state.requiredKeys = requiredKeys;
    persistWaitState();
  } else if (!state.headSha && state.anchor && new Date(state.anchor) >= new Date(anchorFromPr)) {
    state.headSha = headSha;
    state.requiredKeys = requiredKeys;
    persistWaitState();
  } else if (state.headSha !== headSha) {
    state.anchor = anchorFromHead;
    state.readyAt = null;
    state.headSha = headSha;
    state.requiredKeys = requiredKeys;
    persistWaitState();
  } else if (!state.anchor || new Date(state.anchor) < new Date(anchorFromPr)) {
    state.anchor = anchorFromPr;
    state.headSha = headSha;
    state.requiredKeys = requiredKeys;
    persistWaitState();
  } else if (!state.requiredKeys) {
    state.requiredKeys = requiredKeys;
    persistWaitState();
  }

  if (clockNeedsPersistence) persistWaitState();
  const effectiveRequired = applyReviewerPolicy(state, requiredKeys);
  writeState(prNumber, state);

  const finish = (result) => {
    const st = readState(prNumber) || state;
    if (result.status === 'ready') {
      if (st.headSha && st.headSha !== headSha) {
        console.log(`>>> BOT WAIT: evaluated ${headSha} but saved state is ${st.headSha}; not recording ready.`);
        process.exit(2);
      }
      console.log(`>>> ${result.message}`);
      if (result.botsSeen?.length) console.log(`>>> Bots seen since anchor: ${result.botsSeen.join(', ')}`);
      st.readyAt = new Date().toISOString();
      st.lastBotAt = result.lastBotAt || st.lastBotAt;
      st.requiredKeys = effectiveRequired;
      writeState(prNumber, st);
      process.exit(0);
    }
    if (result.status === 'timeout' || result.status === 'error') {
      console.error(`>>> BOT WAIT ${result.status.toUpperCase()}: ${result.message}`);
      if (result.missing?.length) {
        console.error(`>>> Missing required bots: ${result.missing.join(', ')} — merge is blocked.`);
      }
      process.exit(1);
    }
    console.log(`>>> BOT WAIT: ${result.message}`);
    if (result.remainingCapMs != null) {
      console.log(
        `>>> Elapsed ${formatDuration(result.elapsedMs)}; cap remaining ~${formatDuration(result.remainingCapMs)}`,
      );
    }
    console.log(`>>> PR #${prNumber} — retry: npm run wait-for-bots -- --pr ${prNumber}`);
    process.exit(2);
  };

  const runOnce = () => {
    const st = readState(prNumber) || state;
    const keys = effectiveRequired;
    return evaluate({
      prNumber,
      anchorIso: st.anchor || anchorFromPr,
      expectedHeadSha: headSha,
      state: st,
      repo,
      requiredKeys: keys,
    });
  };

  if (!args.watch) {
    finish(runOnce());
    return;
  }

  console.log(
    `>>> Watching PR #${prNumber} (required: ${effectiveRequired.join(', ')}; poll ${POLL_INTERVAL_SEC}s, quiet ${QUIET_WINDOW_SEC}s, cap ${MAX_WAIT_MIN} min)`,
  );
  for (;;) {
    const result = runOnce();
    if (result.status === 'ready' || result.status === 'timeout' || result.status === 'error') {
      finish(result);
      return;
    }
    console.log(`>>> ${result.message}`);
    await sleepMs(POLL_INTERVAL_SEC * 1000);
  }
}

main().catch((err) => {
  console.error(`>>> BOT WAIT ERROR: ${err.message}`);
  process.exit(1);
});
