/**
 * Fetch and classify PR review threads via GitHub GraphQL (gh api).
 */
import { spawnSync } from 'node:child_process';
import { isBotNoise } from './bot-noise.mjs';

const BOT_LOGIN_RE =
  /(?:gemini|codex|sourcery|coderabbit|copilot|greptile|chatgpt|github-actions\[bot\])/i;
const QWEN_CODE_REVIEW_RE = /<!--\s*(qwen-code-review|cursor-auto-review)\s*-->/i;
const GEMINI_CODE_REVIEW_RE =
  /<!--\s*gemini-code-review\s*-->|#\s*Code Review by Gemini|\bCode Review by Gemini\b/i;

const CLOSURE_BODY_RE =
  /\b(implemented|deferred|declined|won't fix|wontfix|post-merge|not applicable|n\/a)\b/i;

const REVIEW_THREADS_QUERY = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number
      title
      state
      merged
      mergedAt
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          comments(first: 50) {
            pageInfo { hasNextPage endCursor }
            nodes {
              author { login __typename }
              body
              createdAt
            }
          }
        }
      }
    }
  }
}
`;

const THREAD_COMMENTS_QUERY = `
query($id: ID!, $after: String) {
  node(id: $id) {
    ... on PullRequestReviewThread {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { author { login __typename } body createdAt }
      }
    }
  }
}
`;

export function hasGh() {
  return spawnSync('gh', ['--version'], { encoding: 'utf8', stdio: 'ignore' }).status === 0;
}

export function ghJson(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    const err = (r.stderr || r.stdout || r.error?.message || 'gh failed').trim();
    throw new Error(err);
  }
  return JSON.parse(r.stdout || '{}');
}

export function repoSlug() {
  const json = ghJson(['repo', 'view', '--json', 'nameWithOwner']);
  const [owner, name] = (json.nameWithOwner || '').split('/');
  if (!owner || !name) throw new Error('Could not resolve repo owner/name from gh');
  return { owner, name };
}

export function isBotLogin(login) {
  return BOT_LOGIN_RE.test(login || '');
}

export function isClosureReply(body) {
  return CLOSURE_BODY_RE.test(body || '');
}

export function isLowSignalBotThread(comments) {
  if (!comments?.length) return true;
  const first = comments[0];
  const body = (first.body || '').trim();
  if (body.length < 40) return true;
  if (/^Useful\?\s*React with/m.test(body) && body.length < 200) return true;
  return isBotNoise(body);
}

function completeThreadComments(thread) {
  let page = thread.comments?.pageInfo;
  while (page?.hasNextPage) {
    const data = ghJson([
      'api', 'graphql',
      '-f', `id=${thread.id}`,
      '-f', `after=${page.endCursor}`,
      '-f', `query=${THREAD_COMMENTS_QUERY.replace(/\s+/g, ' ').trim()}`,
    ]);
    const next = data?.data?.node?.comments;
    if (!next) throw new Error(`Could not read remaining comments for review thread ${thread.id}`);
    thread.comments.nodes.push(...(next.nodes || []));
    page = next.pageInfo;
  }
}

export function fetchPullRequestThreads(owner, name, prNumber) {
  const threads = [];
  let after = null;
  let prMeta = null;
  const queryOneLine = REVIEW_THREADS_QUERY.replace(/\s+/g, ' ').trim();

  for (;;) {
    const vars = [
      'api',
      'graphql',
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${name}`,
      '-F',
      `number=${prNumber}`,
      '-f',
      `query=${queryOneLine}`,
    ];
    if (after) vars.push('-f', `after=${after}`);

    const data = ghJson(vars);
    const pr = data?.data?.repository?.pullRequest;
    if (!pr) throw new Error(`PR #${prNumber} not found or not accessible`);

    if (!prMeta) {
      prMeta = {
        number: pr.number,
        title: pr.title,
        state: pr.state,
        merged: pr.merged,
        mergedAt: pr.mergedAt,
      };
    }

    for (const thread of pr.reviewThreads?.nodes || []) {
      completeThreadComments(thread);
      threads.push(thread);
    }
    const page = pr.reviewThreads?.pageInfo;
    if (!page?.hasNextPage) break;
    after = page.endCursor;
  }

  return { ...prMeta, threads };
}

function threadHasOwnerClosure(comments, botAt) {
  for (const c of comments.slice(1)) {
    const { login, __typename } = c.author;
    if (isBotLogin(login) && __typename === 'Bot') continue;
    if (new Date(c.createdAt).getTime() < botAt) continue;
    if (isClosureReply(c.body)) return true;
  }
  return false;
}

/** @param {{ mergedAudit?: boolean }} opts */
export function classifyThreads(threads, opts = {}) {
  const { mergedAudit = false } = opts;
  const violations = [];

  for (let i = 0; i < threads.length; i++) {
    const t = threads[i];
    const comments = (t.comments?.nodes || []).filter((c) => c?.author?.login);
    if (!comments.length) continue;

    const first = comments[0];
    const starterLogin = first.author.login;
    if (
      starterLogin.toLowerCase() === 'github-actions[bot]' &&
      !QWEN_CODE_REVIEW_RE.test(first.body || '') &&
      !GEMINI_CODE_REVIEW_RE.test(first.body || '')
    ) {
      continue;
    }
    const starterIsBot = isBotLogin(starterLogin) || first.author.__typename === 'Bot';
    const excerpt = (first.body || '').replace(/\s+/g, ' ').slice(0, 120);
    const botAt = new Date(first.createdAt).getTime();
    const hasClosure =
      starterIsBot && !isLowSignalBotThread(comments)
        ? threadHasOwnerClosure(comments, botAt)
        : false;

    if (!t.isResolved) {
      if (starterIsBot && isLowSignalBotThread(comments)) continue;
      if (mergedAudit && (hasClosure || !starterIsBot)) continue;
      violations.push({
        threadIndex: i + 1,
        kind: 'unresolved',
        starter: starterLogin,
        isBot: starterIsBot,
        excerpt,
      });
      continue;
    }

    if (!starterIsBot) continue;
    if (isLowSignalBotThread(comments)) continue;

    if (!hasClosure) {
      violations.push({
        threadIndex: i + 1,
        kind: 'missing_closure_reply',
        starter: starterLogin,
        isBot: true,
        excerpt,
      });
    }
  }

  return violations;
}
