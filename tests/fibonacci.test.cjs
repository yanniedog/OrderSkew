const test = require('node:test');
const assert = require('node:assert/strict');
const harness = require('./calculator-harness.cjs');

const levels = [0, 23.6, 38.2, 50, 61.8, 78.6, 100];
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const options = { spacingMode: 'fibonacci', rungsInput: 7, priceRangeMode: 'floor',
    currPrice: 200, currPriceSell: 200, buyFloor: 100, sellCeiling: 450 };

test('Fibonacci levels measure each side from the first order to its own fixed bound', () => {
    for (const mode of ['buy-only', 'sell-only', 'buy-sell']) {
        const p = harness(options, mode).calculate();
        if (mode !== 'sell-only') levels.forEach((level, i) => close(p.buyLadder[i].price, 200 - level));
        if (mode !== 'buy-only') levels.forEach((level, i) => close(p.sellLadder[i].price, 200 + 2.5 * level));
    }
});

test('short Fibonacci ladders use the middle pair and include 50% for odd counts', () => {
    for (const subset of [[0, 100], [0, 50, 100], [0, 38.2, 61.8, 100],
        [0, 38.2, 50, 61.8, 100], [0, 23.6, 38.2, 61.8, 78.6, 100]]) {
        const p = harness({ ...options, rungsInput: subset.length }).calculate();
        subset.forEach((level, i) => close(p.buyLadder[i].price, 200 - level));
    }
});

test('each additional order bisects the widest remaining gap without moving any prior level', () => {
    const h = harness(options);
    let previous = levels.map(level => 200 - level);
    for (let count = 8; count <= 50; count++) {
        h.els.rungsInput.value = String(count);
        const p = h.calculate();
        const current = Array.from(p.buyLadder, row => row.price);
        assert.equal(current.length, count);
        const gaps = previous.slice(1).map((v, i) => previous[i] - v);
        const widest = gaps.findIndex(gap => Math.abs(gap - Math.max(...gaps)) < 1e-9);
        previous.splice(widest + 1, 0, (previous[widest] + previous[widest + 1]) / 2);
        current.forEach((v, i) => close(v, previous[i]));
        previous = current;
    }
});

test('partial fills keep Fibonacci prices, with only filled assets allocated to sells', () => {
    const p = harness({ ...options, executedRungs: 3, skew: 0 }).calculate();
    close(p.summary.rangeLow, 161.8);
    close(p.unfilledBuyLadder[0].price, 150);
    close(p.summary.buyTotalValue, 50000 * 3 / 7);
    close(p.summary.sellTotalVolume, p.summary.buyTotalVolume);
    assert.equal(p.sellLadder.length, 7);
});

test('the skew target samples between consecutive Fibonacci rungs', () => {
    const h = harness(options);
    const plan = h.calculate();
    const prices = plan.buyLadder.map(r => r.price);
    close(h.Calculator.interpolatePrice(prices, 0.25), 169.1);
    close(h.Calculator.interpolatePrice(prices, 1), 100);
    const linear = harness({ ...options, spacingMode: 'absolute' }).calculate();
    assert.ok(Math.abs(plan.summary.avgBuy - linear.summary.avgBuy) > 0.1);
});
