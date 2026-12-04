const { test } = require('node:test');
const assert = require('node:assert/strict');

test('quota and usage-limit bot bodies are low-signal noise (PR #43 bodies)', async () => {
    const { isBotNoise } = await import('../scripts/lib/bot-noise.mjs');
    assert.equal(isBotNoise('Sorry @yanniedog, this account has used its review budget of 2,500,000 diff characters for the last 7 days. You can request another review in 1 day and 4 hours by commenting `@sourcery-ai review`.'), true);
    assert.equal(isBotNoise('You have reached your Codex usage limits for code reviews. You can see your limits in the Codex usage dashboard.'), true);
    assert.equal(isBotNoise('This branch changes the parser retry path and deletes the handler fallback.'), false);
});

test('quota noise threads do not fail the feedback gate classification', async () => {
    const { classifyThreads } = await import('../scripts/lib/gh-pr-review-threads.mjs');
    const bot = { login: 'sourcery-ai', __typename: 'Bot' };
    const threads = [{
        isResolved: false,
        comments: { nodes: [{ author: bot, body: 'Sorry, this account has used its review budget of 2,500,000 diff characters for the last 7 days.', createdAt: '2026-12-04T10:00:00Z' }] },
    }];
    assert.deepEqual(classifyThreads(threads), []);
    const substantive = [{
        isResolved: false,
        comments: { nodes: [{ author: { login: 'copilot-pull-request-reviewer[bot]', __typename: 'Bot' }, body: 'This branch changes the parser retry path and deletes the handler fallback. Please fix the timeout handling before merging this pull request.', createdAt: '2026-12-04T10:00:00Z' }] },
    }];
    assert.equal(classifyThreads(substantive).length, 1);
});

test('arm-and-park never arms auto-merge while pre-arm gates are not green', async () => {
    const { armAndParkOnce } = await import('../scripts/lib/pr-arm-and-park-lib.mjs');
    let progressed = false;
    const result = armAndParkOnce(99, {
        fetchPrMergeMeta: () => ({ number: 99, state: 'OPEN', baseRefName: 'main' }),
        baseGuard: { covered: true },
        evaluateGates: (n, opts) => opts.preArm
            ? { prNumber: n, pass: false, gates: [{ id: 'ci-required', pass: false, detail: 'pending', pending: true }] }
            : { prNumber: n, pass: false, gates: [] },
        progressPullRequest: () => { progressed = true; return { ok: true }; },
    });
    assert.equal(progressed, false);
    assert.equal(result.autoMergeArmed, false);
    assert.equal(result.mode, 'waiting');
});

test('arm-and-park arms when pre-arm gates pass', async () => {
    const { armAndParkOnce } = await import('../scripts/lib/pr-arm-and-park-lib.mjs');
    let progressed = false;
    const meta = { number: 99, state: 'OPEN', baseRefName: 'main', mergeable: 'MERGEABLE' };
    const result = armAndParkOnce(99, {
        fetchPrMergeMeta: () => meta,
        baseGuard: { covered: true },
        evaluateGates: () => ({ prNumber: 99, pass: true, gates: [] }),
        progressPullRequest: () => { progressed = true; return { ok: true, autoMerge: { ok: true } }; },
    });
    assert.equal(progressed, true);
    assert.equal(result.autoMergeArmed, true);
    assert.equal(result.mode, 'ready');
});

test('unresolved short human threads are still gate violations', async () => {
    const { classifyThreads } = await import('../scripts/lib/gh-pr-review-threads.mjs');
    const threads = [{
        isResolved: false,
        comments: { nodes: [{ author: { login: 'yanniedog', __typename: 'User' }, body: 'Please add a test.', createdAt: '2026-12-04T10:00:00Z' }] },
    }];
    assert.equal(classifyThreads(threads).length, 1);
});

test('arm-and-park rechecks gates after a head sync before arming', async () => {
    const { armAndParkOnce } = await import('../scripts/lib/pr-arm-and-park-lib.mjs');
    const calls = [];
    let gateCalls = 0;
    const result = armAndParkOnce(99, {
        fetchPrMergeMeta: () => ({ number: 99, state: 'OPEN', baseRefName: 'main' }),
        baseGuard: { covered: true },
       evaluateGates: (n, opts) => {
            gateCalls += 1;
            if (gateCalls === 1) return { prNumber: n, pass: true, gates: [] };
            return { prNumber: n, pass: false, gates: [{ id: 'ci-required', pass: false, detail: 'pending', pending: true }] };
        },
        progressPullRequest: (n, opts) => {
            calls.push(opts);
            if (!opts.enableAuto) return { ok: true, sync: { ok: true, action: 'updated' } };
            return { ok: true, autoMerge: { ok: true } };
        },
    });
    assert.equal(calls.length, 1); // phase 2 never ran
    assert.equal(calls[0].enableAuto, false);
    assert.equal(result.autoMergeArmed, false);
    assert.equal(result.mode, 'waiting');
});
