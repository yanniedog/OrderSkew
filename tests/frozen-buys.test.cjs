const test = require('node:test');
const assert = require('node:assert/strict');
const harness = require('./calculator-harness.cjs');
const mobileHarness = require('./mobile-controls-harness.cjs');

const plain = value => JSON.parse(JSON.stringify(value));
const buys = plan => plain(plan.buyLadder.map(row => [row.price, row.assetSize, row.capital, row.fee]));
const unfilled = plan => plain(plan.unfilledBuyLadder.map(row => [row.price, row.assetSize, row.capital, row.fee]));
const sells = plan => plan.sellLadder.map(row => [row.price, row.assetSize, row.fee]);

test('buy-sell partial fills pin the buy side so later edits only reshape the sell ladder', () => {
    const h = harness({ executedRungs: '4' }, 'buy-sell');
    const first = h.calculate();
    assert.ok(h.State.frozenBuys, 'buy side frozen once partial in buy-sell');
    const pinnedBuys = buys(first), pinnedUnfilled = unfilled(first);
    for (const [key, value] of [['skew', '90'], ['currPrice', '105'], ['rungsInput', '6'], ['startCap', '90000'], ['feeValue', '0.5']]) {
        const before = sells(h.State.currentPlanData);
        h.els[key].value = value;
        const plan = h.calculate();
        assert.ok(plan, `${key} edit keeps a valid plan`);
        assert.deepEqual(buys(plan), pinnedBuys, `${key} must not change filled buys`);
        assert.deepEqual(unfilled(plan), pinnedUnfilled, `${key} must not change unfilled buys`);
        if (key !== 'startCap') assert.notDeepEqual(sells(plan), before, `${key} reshapes the sell ladder`);
    }
    const plan = h.State.currentPlanData;
    assert.equal(plan.sellLadder.length, 6, 'Orders now sets the sell side only');
    assert.equal(plan.plannedBuyCount, 10);
    assert.equal(h.els.executedRungs.value, '4', 'Orders below the old count keeps Buys filled');
    assert.equal(plan.sellLadder[0].price, 105, 'sells start at the new first order');
    const qty = plan.buyLadder.reduce((total, row) => total + row.assetSize, 0);
    assert.ok(Math.abs(plan.summary.sellTotalVolume - qty) < 1e-9);
});

test('the freeze releases when all buys are filled or the mode leaves Buy and sell', () => {
    const h = harness({ executedRungs: '4' }, 'buy-sell');
    h.calculate();
    h.els.skew.value = '90';
    h.calculate();
    h.els.executedRungs.value = '';
    h.calculate();
    assert.equal(h.State.frozenBuys, null);
    const live = harness({ skew: '90' }, 'buy-sell').calculate();
    assert.deepEqual(buys(h.State.currentPlanData), buys(live), 'unfrozen buys follow current settings again');

    const m = harness({ executedRungs: '4' }, 'buy-sell');
    m.calculate();
    m.State.tradingMode = 'buy-only';
    m.calculate();
    assert.equal(m.State.frozenBuys, null);
});

test('releasing a pinned ladder with a different order count clears Buys filled', () => {
    const h = harness({ executedRungs: '2' }, 'buy-sell');
    h.calculate();
    h.els.rungsInput.value = '5';
    h.calculate();
    h.State.tradingMode = 'buy-only';
    const plan = h.calculate();
    assert.equal(h.els.executedRungs.value, '');
    assert.equal(plan.isPartialBuy, false);
});

test('the snapshot ignores unfinished sell fields and skips non-executable buy ladders', () => {
    const h = harness({ executedRungs: '4', priceRangeMode: 'floor', sellCeiling: '50' }, 'buy-sell');
    assert.equal(h.calculate(), null, 'Highest order below the first order is invalid');
    assert.ok(h.State.frozenBuys, 'buy side still pinned on entering the partial fill');
    const pinned = h.State.frozenBuys.S;
    h.els.skew.value = '90';
    h.els.sellCeiling.value = '120';
    h.calculate();
    assert.equal(h.State.frozenBuys.S, pinned);

    const bad = harness({ executedRungs: '4', feeType: 'fixed', feeValue: '100000' }, 'buy-sell');
    bad.calculate();
    assert.equal(bad.State.frozenBuys, null, 'a fee that consumes an order is never pinned');
    bad.els.feeValue.value = '1';
    assert.ok(bad.calculate());
    assert.equal(bad.State.frozenBuys.feeValue, 1);
});

test('half-typed or invalid fill counts keep the pinned buys; width-to-fixed keeps the pinned floor', () => {
    const h = harness({ executedRungs: '4' }, 'buy-sell');
    const pinned = buys(h.calculate());
    h.els.skew.value = '90';
    for (const value of ['0', '12', 'x']) {
        h.els.executedRungs.value = value;
        h.calculate();
        assert.ok(h.State.frozenBuys, `"${value}" keeps the freeze`);
    }
    h.els.executedRungs.value = '4';
    assert.deepEqual(buys(h.calculate()), pinned);
    h.els.currPrice.value = '105';
    h.App.fixedBoundsFromRange();
    assert.equal(Number(h.els.buyFloor.value), 80);
    assert.equal(Number(h.els.sellCeiling.value), 126);
});

test('buy-only partial fills stay live for planning', () => {
    const h = harness({ executedRungs: '4' }, 'buy-only');
    const before = buys(h.calculate());
    h.els.skew.value = '90';
    assert.notDeepEqual(buys(h.calculate()), before);
    assert.equal(h.State.frozenBuys, null);
});

function restorePlan(parsed) {
    const r = harness({}, 'buy-only');
    Object.assign(r.context, { Event, document: { getElementById: () => null } });
    Object.values(r.els).forEach(el => { el.dispatchEvent = () => true; });
    r.App.setTradingMode = mode => { r.State.tradingMode = mode; };
    require('node:vm').runInContext(require('node:fs').readFileSync('main.config.js', 'utf8'), r.context);
    r.context.window.OrderSkewModules.attachConfigMethods(r.App, r.els);
    r.App.applyConfig(parsed);
    return r;
}

test('saved plans carry the pinned buy side and reload it', () => {
    const h = harness({ executedRungs: '4' }, 'buy-sell');
    h.calculate();
    h.els.skew.value = '90';
    h.els.rungsInput.value = '3';
    const plan = h.calculate();
    require('node:vm').runInContext(require('node:fs').readFileSync('main.config.js', 'utf8'), h.context);
    const Config = h.context.window.OrderSkewConfig;
    const saved = JSON.parse(JSON.stringify(Config.capture(h.els)));
    assert.equal(saved.filledBuyPlan.N, 10);
    const parsed = Config.parse(JSON.stringify(saved));
    assert.equal(parsed.filledBuyPlan.S, 50);
    const r = restorePlan(parsed);
    assert.equal(r.State.frozenBuys.N, 10, 'loading restores the pinned buy side');
    assert.deepEqual(buys(r.State.currentPlanData), buys(plan));
    assert.equal(r.State.currentPlanData.sellLadder.length, 3);
    assert.throws(() => Config.parse(JSON.stringify({ ...saved, filledBuyPlan: { ...saved.filledBuyPlan, N: 1 } })), /filledBuyPlan/);
    for (const change of [{ executedRungs: '' }, { executedRungs: '10' }, { tradingMode: 'buy-only' }]) {
        assert.throws(() => Config.parse(JSON.stringify({ ...saved, ...change })), /filledBuyPlan/, JSON.stringify(change));
    }
});

test('the dial counts Buys filled against the pinned ladder and locks Capital', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'buy-sell';
    h.select('filled');
    h.slide(4);
    assert.ok(h.State.frozenBuys);
    h.els.rungsInput.value = '5';
    h.App.calculatePlan();
    h.select('filled');
    assert.equal(Number(h.slider.max), 10);
    h.select('amount');
    assert.equal(h.slider.disabled, true);
    assert.equal(h.els.startCap.readOnly, true);
});

test('positive standard skew gives every lower buy more dollars on wide ranges', () => {
    for (const spacingMode of ['absolute', 'relative', 'fibonacci']) for (const depth of ['80', '95', '99']) for (const skew of ['10', '50', '100']) {
        for (const rungs of ['2', '5', '10', '50']) {
            const plan = harness({ spacingMode, depth, depthInput: depth, skew, rungs, rungsInput: rungs }, 'buy-only').calculate();
            const equal = harness({ spacingMode, depth, depthInput: depth, skew: '0', rungs, rungsInput: rungs }, 'buy-only').calculate();
            plan.buyLadder.slice(1).forEach((row, i) => assert.ok(row.capital > plan.buyLadder[i].capital && row.netCapital > plan.buyLadder[i].netCapital,
                `${spacingMode} ${depth}% skew ${skew} rung ${i + 2} of ${rungs}`));
            assert.ok(plan.summary.avgBuy <= equal.summary.avgBuy + 1e-9, 'skew never raises the average entry');
        }
    }
});

test('Fibonacci fills keep their range, weights and order count across edits and file reload', () => {
    const opts = { priceRangeMode: 'fibonacci', fibLevel: '61.8', spacingMode: 'fibonacci',
        skewMode: 'fibonacci', skew: '70', rungsInput: '65' };
    const base = harness(opts, 'buy-only').calculate();
    const h = harness({ ...opts, executedRungs: '6' }, 'buy-sell');
    h.calculate();
    h.els.currPrice.value = '105';
    h.els.skewMode.value = 'standard';
    h.els.spacingMode.value = 'relative';
    h.els.rungsInput.value = '4';
    const plan = h.calculate();
    assert.deepEqual([...buys(plan), ...unfilled(plan)], buys(base));
    assert.equal(plan.sellLadder.length, 4);
    assert.equal(plan.sellLadder[0].price, 105);
    const vm = require('node:vm');
    vm.runInContext(require('node:fs').readFileSync('main.config.js', 'utf8'), h.context);
    const config = h.context.window.OrderSkewConfig;
    const file = plain(config.capture(h.els));
    const saved = config.parse(JSON.stringify(file));
    assert.equal(saved.filledBuyPlan.skewMode, 'fibonacci');
    assert.equal(saved.filledBuyPlan.depth, 61.8);
    const restored = restorePlan(saved).State.currentPlanData;
    assert.equal(restored.sellLadder.length, 4);
    assert.deepEqual([...buys(restored), ...unfilled(restored)], buys(base));
    for (const change of [{ depth: 50 }, { depth: 75 }, { skewMode: 'unknown' }, { N: 1001 }]) {
        const bad = { ...file, filledBuyPlan: { ...file.filledBuyPlan, ...change } };
        assert.throws(() => config.parse(JSON.stringify(bad)), /filledBuyPlan/);
    }
});

test('reloading a frozen buy plan preserves the skew formula used when it was filled', () => {
    const h = harness({ currPrice: 73.11, priceRangeMode: 'floor', buyFloor: 5.849,
        rungsInput: 7, skew: 50, spacingMode: 'fibonacci', executedRungs: 6 }, 'buy-sell');
    const current = h.calculate();
    require('node:vm').runInContext(require('node:fs').readFileSync('main.config.js', 'utf8'), h.context);
    const config = h.context.window.OrderSkewConfig;
    const file = plain(config.capture(h.els));
    const reload = () => restorePlan(config.parse(JSON.stringify(file))).State.currentPlanData;
    assert.equal(file.filledBuyPlan.skewVersion, 2);
    assert.deepEqual(buys(reload()), buys(current));
    assert.ok(current.unfilledBuyLadder[0].capital > current.buyLadder.at(-1).capital);
    delete file.filledBuyPlan.skewVersion;
    const historical = reload();
    assert.equal(historical.buyLadder.at(-1).capital.toFixed(2), '12323.15');
    assert.equal(historical.unfilledBuyLadder[0].capital.toFixed(2), '12323.15');
    file.filledBuyPlan.skewVersion = 3;
    assert.throws(reload, /filledBuyPlan/);
});
