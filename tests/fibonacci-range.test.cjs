const test = require('node:test');
const assert = require('node:assert/strict');
const harness = require('./calculator-harness.cjs');
const mobileHarness = require('./mobile-controls-harness.cjs');
const opts = { priceRangeMode: 'fibonacci', spacingMode: 'fibonacci', fibLevel: 61.8, rungsInput: 5 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= Math.max(1, Math.abs(expected)) * 1e-10,
    `${actual} != ${expected}`);
const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0);

test('Fibonacci range uses retracements from the first price on both sides', () => {
    for (const price of [0.000012, 100, 235.62]) {
        const p = harness({ ...opts, currPrice: price }).calculate();
        [0, .236, .382, .5, .618].forEach((fraction, i) => {
            near(p.buyLadder[i].price, price * (1 - fraction));
            near(p.sellLadder[i].price, price * (1 + fraction));
        });
    }
});

test('every preset supports sparse and dense ladders without drifting bounds', () => {
    const h = harness(opts);
    for (const depth of [23.6, 38.2, 50, 61.8, 78.6, 88.6]) {
        h.els.fibLevel.value = String(depth);
        for (const count of [2, 3, 4, 5, 6, 7, 8, 13, 37, 50, 51, 100, 1000]) {
            h.els.rungsInput.value = String(count);
            const p = h.calculate();
            for (const [sign, rows] of [[-1, p.buyLadder], [1, p.sellLadder]]) {
                assert.equal(rows.length, count);
                assert.equal(rows[0].price, 100);
                near(rows.at(-1).price, 100 + sign * depth);
                assert.ok(rows.every((r, i) => !i || sign * (r.price - rows[i - 1].price) > 0));
                if (count >= 7) for (const level of [23.6, 38.2, 50, 61.8, 78.6].filter(v => v < depth)) {
                    assert.ok(rows.some(r => Math.abs(r.price - (100 + sign * level)) < 1e-9));
                }
            }
            near(total(p.buyLadder, 'capital'), 50000);
            near(total(p.sellLadder, 'assetSize'), total(p.buyLadder, 'assetSize'));
        }
    }
});

test('additional orders split the widest interval at the golden ratio', () => {
    const p = harness({ ...opts, rungsInput: 6 }).calculate();
    near(p.buyLadder[1].price, 100 - 23.6 / 1.618033988749895);
    near(p.buyLadder[2].price, 76.4);
    assert.equal(harness({ ...opts, fibLevel: 42 }).calculate(), null);
});

test('Fibonacci skew blends equal and sequence shares for capital and inventory', () => {
    for (const skew of [0, 35, 100]) for (const mode of ['buy-only', 'sell-only', 'buy-sell']) {
        const p = harness({ ...opts, skewMode: 'fibonacci', skew, startCap: 1200, existQty: 12 }, mode).calculate();
        [1, 1, 2, 3, 5].forEach((weight, i) => {
            const share = (1 - skew / 100) / 5 + skew / 100 * weight / 12;
            if (mode !== 'sell-only') near(p.buyLadder[i].capital, 1200 * share);
            if (mode !== 'buy-only') near(p.sellLadder[i].assetSize, p.summary.totalQuantity * share);
        });
    }
});

test('large ladders retain finite positive allocations even with full Fibonacci skew', () => {
    const p = harness({ ...opts, skewMode: 'fibonacci', skew: 100, rungsInput: 1000 }).calculate();
    near(total(p.buyLadder, 'capital'), 50000);
    near(total(p.sellLadder, 'assetSize'), p.summary.buyTotalVolume);
    assert.ok(p.buyLadder.every(r => r.assetSize > 0 && Number.isFinite(r.avg)));
});

test('partial fills lock Fibonacci bounds and preserve the filled ladder on conversion', () => {
    const h = harness({ ...opts, executedRungs: 3, skewMode: 'fibonacci', skew: 100 }, 'buy-only');
    const before = h.calculate();
    h.App.setTradingMode = mode => { h.State.tradingMode = mode; h.calculate(); };
    assert.equal(h.App.applyPartialFillToSell(), true);
    const after = h.State.currentPlanData;
    assert.deepEqual(after.buyLadder, before.buyLadder);
    near(total(after.sellLadder, 'assetSize'), before.summary.buyTotalVolume);
    near(after.sellLadder.at(-1).price, 161.8);
});

test('dial switches range, order count and skew independently, with locked partial levels', () => {
    const h = mobileHarness();
    h.select('range'); h.select('range'); h.select('range');
    assert.equal(h.els.spacingMode.value, 'fibonacci');
    assert.equal(h.els.rungsInput.value, '10');
    assert.equal(h.els.skewMode.value, 'standard');
    h.slide(1);
    near(h.State.currentPlanData.buyLadder.at(-1).price, 61.8);
    h.click(1);
    near(h.State.currentPlanData.buyLadder.at(-1).price, 50);
    h.openEditor(); h.typeExact('78.6');
    near(h.State.currentPlanData.buyLadder.at(-1).price, 21.4);
    h.select('orders'); h.openEditor(); h.typeExact('80');
    assert.equal(h.State.currentPlanData.buyLadder.length, 80);
    h.select('skew'); h.select('skew');
    assert.equal(h.els.skewMode.value, 'fibonacci');
    h.select('filled'); h.slide(4); h.select('range');
    assert.equal(h.slider.disabled, true);
    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'fibonacci');
});
