const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const harness = require('./calculator-harness.cjs');

const loadLayout = () => {
    const context = { window: {}, globalThis: null };
    context.globalThis = context;
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'charts.layout.js'), 'utf8'),
        context
    );
    return context.window.OrderSkewChartLayout;
};

test('shared first-order price is detected for the bug-session ladder', () => {
    const plan = harness({
        startCap: '50000', currPrice: '112.7', existQty: '45.54', existAvg: '97.42',
        rungsInput: '8', skew: '18', depthInput: '20', buyFloor: '80', sellCeiling: '162.1',
        feeValue: '0.1', feeType: 'percent', feeSettlement: 'netted',
        priceRangeMode: 'floor', spacingMode: 'absolute', executedRungs: '3',
    }, 'buy-sell').calculate();

    const layout = loadLayout();
    const shared = layout.sharedPrices(plan.buyLadder, plan.sellLadder);
    assert.equal(shared.size, 1);
    assert.ok(shared.has(112.7));
    assert.equal(plan.buyLadder[0].price, plan.sellLadder[0].price);
});

test('colliding buy and sell bars are adjacent half-bands, not stacked full-height', () => {
    const layout = loadLayout();
    const priceY = 200;
    const barHeight = 20;
    const buy = layout.barRect(priceY, barHeight, 'buy', true);
    const sell = layout.barRect(priceY, barHeight, 'sell', true);
    const ghost = layout.barRect(priceY, barHeight, 'ghost', false);

    assert.equal(ghost.y, priceY - barHeight / 2);
    assert.equal(ghost.height, barHeight);

    assert.ok(sell.y + sell.height <= buy.y, 'sell band must end at or before buy band starts');
    assert.ok(sell.height < barHeight && buy.height < barHeight);
    assert.ok(Math.abs((sell.height + buy.height + (buy.y - sell.y - sell.height)) - barHeight) < 1e-9
        || (sell.height + buy.height) < barHeight);

    // Colours stay side-correct because geometry never places both rects on the same y span.
    const sellBottom = sell.y + sell.height;
    const buyBottom = buy.y + buy.height;
    assert.ok(sellBottom <= buy.y);
    assert.ok(buyBottom <= priceY + barHeight / 2 + 1e-9);
    assert.ok(sell.y >= priceY - barHeight / 2 - 1e-9);
});

test('non-colliding rungs keep full bar height for filled buys and unfilled ghosts alike', () => {
    const layout = loadLayout();
    const filled = layout.barRect(100, 18, 'buy', false);
    const unfilled = layout.barRect(140, 18, 'ghost', false);
    assert.equal(filled.y, 91);
    assert.equal(filled.height, 18);
    assert.equal(unfilled.y, 131);
    assert.equal(unfilled.height, 18);
});

test('Fibonacci bands stay separated on a compact combined chart, including partial fills', () => {
    const layout = loadLayout();
    for (const count of [7, 10, 50]) {
        const plan = harness({ spacingMode: 'fibonacci', rungsInput: count, executedRungs: 3 }).calculate();
        const buys = [...plan.buyLadder, ...plan.unfilledBuyLadder];
        const prices = [...new Set([...buys, ...plan.sellLadder].map(r => r.price))].sort((a, b) => a - b);
        const y = price => (120 - price) * 4;
        const heights = layout.bandHeights(prices, y, 160 / (2 * count + 1), 0.15);
        const shared = layout.sharedPrices(buys, plan.sellLadder);
        const rect = (price, side) => layout.barRect(y(price), heights.get(price), side, shared.has(price));
        const bands = [...buys.map(r => rect(r.price, 'buy')), ...plan.sellLadder.map(r => rect(r.price, 'sell'))];
        bands.sort((a, b) => a.y - b.y);
        bands.forEach((bar, i) => {
            assert.ok(bar.height > 0);
            if (i) assert.ok(bands[i - 1].y + bands[i - 1].height < bar.y);
        });
    }
});
