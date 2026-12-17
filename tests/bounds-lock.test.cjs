const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

const labelOf = (h, name) => h.buttons[name].children[0].textContent;
const names = h => h.picker.children.map(button => button.id.replace('mobile-parameter-', ''));

test('the dial lists the most important parameters first and merges the bounds rows into one', () => {
    const h = mobileHarness();
    assert.deepEqual(names(h), ['amount', 'price', 'basis', 'range', 'high', 'orders', 'skew', 'filled', 'fee']);
    assert.equal(labelOf(h, 'price'), 'First order');
    assert.equal(labelOf(h, 'range'), 'Range');
    assert.equal(h.buttons.high.hidden, true);
    assert.equal(h.buttons.bounds, undefined);
    assert.equal(h.buttons.low, undefined);
    assert.equal(h.buttons.spacing, undefined);
    assert.equal(h.buttons.feetype, undefined);
});

test('selecting the range row again switches it between Range and Lowest order without changing the plan', () => {
    const h = mobileHarness();
    h.select('range');
    assert.equal(h.slider.getAttribute('aria-label'), 'Range');
    assert.equal(h.buttons.range.dataset.switchable, 'true');
    const before = h.State.currentPlanData.buyLadder.map(row => row.price);
    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'floor');
    assert.equal(h.slider.getAttribute('aria-label'), 'Lowest order');
    assert.equal(labelOf(h, 'range'), 'Lowest order');
    assert.deepEqual(h.State.currentPlanData.buyLadder.map(row => row.price), before);
    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'fibonacci');
    assert.equal(labelOf(h, 'range'), 'Fib drop');
    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'width');
    assert.equal(labelOf(h, 'range'), 'Range');
    h.select('orders');
    assert.equal(h.buttons.orders.dataset.switchable, 'true');
    h.select('skew');
    assert.equal(h.buttons.skew.dataset.switchable, 'true');
});

test('buy-sell with fixed prices shows Lowest order and Highest order as separate rows', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'buy-sell';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.equal(labelOf(h, 'range'), 'Lowest order');
    assert.equal(labelOf(h, 'high'), 'Highest order');
    assert.equal(h.buttons.high.hidden, false);
    h.els.priceRangeMode.value = 'width';
    h.App.calculatePlan();
    assert.equal(h.buttons.high.hidden, true);
});

test('choosing Buys filled locks Range and Lowest order on the dial and the form until all orders are filled again', () => {
    const h = mobileHarness();
    h.select('filled');
    h.slide(5);
    assert.equal(h.State.currentPlanData.isPartialBuy, true);
    assert.equal(h.els.depthInput.readOnly, true);
    h.select('range');
    assert.equal(h.slider.disabled, true);
    assert.equal(h.ids['mobile-slider-panel'].dataset.locked, 'true');
    assert.match(h.ids['mobile-controls-status'].textContent, /locked by Buys filled/);
    const depth = h.els.depthInput.value;
    h.slide(40);
    assert.equal(h.els.depthInput.value, depth);
    h.click(1);
    assert.equal(h.els.depthInput.value, depth);

    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'floor', 'width can still become the same fixed prices');
    assert.equal(labelOf(h, 'range'), 'Lowest order');
    const floor = h.els.buyFloor.value;
    assert.equal(h.els.buyFloor.readOnly, true);
    h.slide(Number(floor) / 2);
    assert.equal(h.els.buyFloor.value, floor);
    h.select('range');
    assert.equal(h.els.priceRangeMode.value, 'floor', 'a locked Lowest order cannot return to Range');

    h.select('filled');
    h.slide(10);
    assert.equal(h.els.executedRungs.value, '');
    h.select('range');
    assert.equal(h.slider.disabled, false);
    assert.equal(h.els.buyFloor.readOnly, false);
});

test('other parameters stay editable while Buys filled is set', () => {
    const h = mobileHarness();
    h.select('filled');
    h.slide(4);
    h.select('skew');
    assert.equal(h.slider.disabled, false);
    h.slide(60);
    assert.equal(h.els.skew.value, '60');
    h.select('price');
    assert.equal(h.slider.disabled, false);
});

test('the invalid-field reveal and ghost rungs follow the merged model', () => {
    const fs = require('node:fs');
    assert.match(fs.readFileSync('main.panels.js', 'utf8'), /price_range_mode: 'range'[^}]*buy_floor: 'range'/);
    assert.doesNotMatch(fs.readFileSync('charts.js', 'utf8'), /ghostSeries = isBuyOnly/);
    assert.match(fs.readFileSync('main.ui.js', 'utf8'), /Lowest order/);
});
