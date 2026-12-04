const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./calculator-harness.cjs');
const mobileHarness = require('./mobile-controls-harness.cjs');

const approx = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b}`);
const sum = (list, key) => list.reduce((acc, row) => acc + (row[key] || 0), 0);

test('partial buy execution matches exact capital, volume, fees, and average price of filled rungs', () => {
    for (const [feeType, feeValue, feeSettlement] of [
        ['percent', '0.1', 'netted'],
        ['percent', '0.25', 'external'],
        ['fixed', '4', 'netted']
    ]) {
        const full = harness({ feeType, feeValue, feeSettlement }, 'buy-only').calculate();
        for (const k of [1, 5, 9]) {
            const partial = harness({ feeType, feeValue, feeSettlement, executedRungs: String(k) }, 'buy-only').calculate();
            assert.equal(partial.isPartialBuy, true);
            assert.equal(partial.executedBuyCount, k);
            assert.equal(partial.plannedBuyCount, 10);
            assert.equal(partial.buyLadder.length, k);
            assert.equal(partial.unfilledBuyLadder.length, 10 - k);

            const expectedBuys = full.buyLadder.slice(0, k);
            partial.buyLadder.forEach((rung, idx) => {
                approx(rung.price, expectedBuys[idx].price);
                approx(rung.assetSize, expectedBuys[idx].assetSize);
                approx(rung.capital, expectedBuys[idx].capital);
                approx(rung.fee, expectedBuys[idx].fee);
            });
            const spent = sum(expectedBuys, 'capital');
            const qty = sum(expectedBuys, 'assetSize');
            const avg = expectedBuys.reduce((acc, r) => acc + r.price * r.assetSize, 0) / qty;
            approx(partial.summary.buyTotalValue, spent);
            approx(partial.summary.buyTotalVolume, qty);
            approx(partial.summary.totalQuantity, qty);
            approx(partial.summary.avgBuy, avg);
            approx(partial.summary.totalFees, sum(expectedBuys, 'fee'));
            approx(partial.summary.rangeLow, expectedBuys.at(-1).price);
            approx(partial.summary.plannedBuyValue, full.summary.buyTotalValue);
        }
    }
});

test('all-orders-filled state leaves isPartialBuy false and unfilledBuyLadder empty', () => {
    for (const executedRungs of ['', '10']) {
        const plan = harness({ executedRungs }, 'buy-only').calculate();
        assert.equal(plan.isPartialBuy, false);
        assert.equal(plan.executedBuyCount, 10);
        assert.equal(plan.buyLadder.length, 10);
        assert.equal(plan.unfilledBuyLadder.length, 0);
    }
});

test('buy-sell partial execution finishes buy ladder at rung k and distributes partial volume across sell ladder', () => {
    const partial = harness({ executedRungs: '5', feeSettlement: 'external', feeValue: '0.2' }, 'buy-sell').calculate();
    assert.equal(partial.isPartialBuy, true);
    assert.equal(partial.buyLadder.length, 5);
    assert.equal(partial.sellLadder.length, 10);
    approx(partial.buyLadder.at(-1).price, 100 - 4 * (20 / 9));
    approx(sum(partial.sellLadder, 'assetSize'), partial.summary.buyTotalVolume);

    const buyFees = sum(partial.buyLadder, 'fee');
    const sellFees = sum(partial.sellLadder, 'fee');
    const spent = sum(partial.buyLadder, 'capital');
    const netProceeds = sum(partial.sellLadder, 'capital') - sellFees;
    approx(partial.summary.buyTotalValue, spent);
    approx(partial.summary.totalFees, buyFees + sellFees);
    approx(partial.summary.netProfit, netProceeds - spent);
    approx(partial.summary.roi, ((netProceeds - spent) / spent) * 100);
});

test('vertical wheel exposes Buys filled in buy modes, hides it in sell-only, and formats All N vs k of N', () => {
    const h = mobileHarness();
    assert.ok(h.buttons.filled);
    assert.equal(h.buttons.filled.hidden, false);

    h.select('filled');
    assert.equal(h.ids['mobile-control-value'].textContent, 'All 10');
    assert.deepEqual(h.valueScale(), { min: 1, max: 10, step: 1, log: false, positions: 0 });
    assert.equal(h.slider.value, '10');

    h.slide(5);
    assert.equal(h.els.executedRungs.value, '5');
    assert.equal(h.ids['mobile-control-value'].textContent, '5 of 10');
    assert.equal(h.State.currentPlanData.buyLadder.length, 5);

    h.click(-1);
    assert.equal(h.els.executedRungs.value, '4');
    assert.equal(h.ids['mobile-control-value'].textContent, '4 of 10');

    h.openEditor();
    assert.equal(h.editor.value, '4');
    h.typeExact('10');
    assert.equal(h.els.executedRungs.value, '');
    assert.equal(h.ids['mobile-control-value'].textContent, 'All 10');

    h.App.setTradingMode('sell-only');
    assert.equal(h.buttons.filled.hidden, true);
});

test('reducing Orders per side clamps stale partial fill to All N while manual out-of-range values validate', () => {
    const h = mobileHarness();
    h.select('filled');
    h.slide(7);
    assert.equal(h.els.executedRungs.value, '7');

    h.select('orders');
    h.slide(6);
    assert.equal(h.els.executedRungs.value, '');
    assert.equal(h.State.currentPlanData.isPartialBuy, false);
    assert.equal(h.State.currentPlanData.buyLadder.length, 6);

    const invalid = harness({ rungsInput: '10', executedRungs: '12' }, 'buy-only');
    invalid.calculate();
    assert.equal(invalid.State.currentPlanData, null);
    assert.ok(invalid.App.validation.invalidIds.includes('executed_rungs_input'));
});

test('applyPartialFillToSell converts buy-only partial fill into anchored buy-sell and then penny-exact sell-only', () => {
    const h = mobileHarness();
    const expectedBuys = h.State.currentPlanData.buyLadder.slice(0, 5);
    h.select('filled');
    h.slide(5);

    h.App.applyPartialFillToSell();
    assert.equal(h.State.tradingMode, 'buy-sell');
    assert.equal(h.els.priceRangeMode.value, 'floor');
    assert.equal(h.els.buyFloor.value, '80');
    assert.equal(h.els.sellCeiling.value, '120');
    assert.equal(h.els.executedRungs.value, '5');
    assert.equal(h.buttons.high.getAttribute('aria-selected'), 'true');

    const buySellPlan = h.State.currentPlanData;
    assert.equal(buySellPlan.buyLadder.length, 5);
    assert.equal(buySellPlan.sellLadder.length, 10);
    buySellPlan.buyLadder.forEach((rung, idx) => approx(rung.price, expectedBuys[idx].price));

    // Changing Sell high in anchored floor mode never shifts historical buy rung prices.
    h.els.sellCeiling.value = '140';
    const adjustedBuySell = h.calculate();
    adjustedBuySell.buyLadder.forEach((rung, idx) => approx(rung.price, expectedBuys[idx].price));

    // Converting to Sell only preserves penny-identical Net Profit and ROI across the same sell range.
    h.App.applyPartialFillToSell();
    assert.equal(h.State.tradingMode, 'sell-only');
    const sellOnlyPlan = h.State.currentPlanData;
    assert.equal(sellOnlyPlan.sellLadder.length, 10);
    approx(sellOnlyPlan.summary.sellTotalVolume, adjustedBuySell.summary.buyTotalVolume, 1e-6);
    approx(sellOnlyPlan.summary.netProfit, adjustedBuySell.summary.netProfit, 1e-4);
    approx(sellOnlyPlan.summary.roi, adjustedBuySell.summary.roi, 1e-4);
});

test('applyPartialFillToSell populates blank sell ceiling when buy-only plan already uses fixed floor', () => {
    const h = mobileHarness();
    h.els.priceRangeMode.value = 'floor';
    h.els.buyFloor.value = '85';
    h.els.sellCeiling.value = '';
    h.select('filled');
    h.slide(4);

    h.App.applyPartialFillToSell();
    assert.equal(h.State.tradingMode, 'buy-sell');
    assert.equal(h.els.buyFloor.value, '85');
    assert.equal(h.els.sellCeiling.value, '120');
    assert.ok(h.State.currentPlanData);
    assert.equal(h.State.currentPlanData.buyLadder.length, 4);
    assert.equal(h.State.currentPlanData.sellLadder.length, 10);
});

test('config save and parse preserve optional executedRungs while keeping default v2 snapshots clean', () => {
    const clean = harness({}, 'buy-only');
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../main.config.js'), 'utf8'), clean.context);
    assert.equal('executedRungs' in clean.context.window.OrderSkewConfig.capture(clean.els), false);

    const partial = harness({ executedRungs: '5' }, 'buy-sell');
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../main.config.js'), 'utf8'), partial.context);
    const { OrderSkewConfig: Config } = partial.context.window;
    const captured = Config.capture(partial.els);
    assert.equal(captured.executedRungs, '5');
    const parsed = Config.parse(JSON.stringify(captured));
    assert.equal(parsed.executedRungs, '5');

    for (const bad of ['0', '11', '2.5', 'abc']) {
        assert.throws(() => Config.parse(JSON.stringify({ ...captured, executedRungs: bad })));
    }
});

test('applyPartialFillToSell replaces a stale sell ceiling at or below the starting price', () => {
    for (const stale of ['100', '90']) {
        const h = mobileHarness();
        h.els.priceRangeMode.value = 'floor';
        h.els.buyFloor.value = '85';
        h.els.sellCeiling.value = stale;
        h.select('filled');
        h.slide(4);
        h.App.applyPartialFillToSell();
        assert.equal(h.State.tradingMode, 'buy-sell');
        assert.equal(h.els.sellCeiling.value, '120');
        assert.equal(h.State.currentPlanData.sellLadder.length, 10);
    }
});

test('partial conversion transfers full-precision quantity and cost basis', () => {
    const h = mobileHarness();
    h.select('filled');
    h.slide(5);
    const { buyTotalVolume, buyTotalValue } = h.State.currentPlanData.summary;
    h.App.applyPartialFillToSell();
    h.App.applyPartialFillToSell();
    assert.equal(h.els.existQty.value, String(buyTotalVolume));
    assert.equal(h.els.existAvg.value, String(buyTotalValue / buyTotalVolume));
});
