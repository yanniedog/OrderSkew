const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const harness = require('./calculator-harness.cjs');

function setup(answers, overrides = {}) {
    const h = harness(overrides);
    for (const field of Object.values(h.els)) {
        let value = field.value;
        Object.defineProperty(field, 'value', { get: () => value, set: next => { value = String(next); } });
        field.dispatchEvent = () => {};
    }
    h.els.depthDisplayLabel = { textContent: '20' };
    h.context.Event = class { constructor(type) { this.type = type; } };
    h.context.document = { getElementById: id => ({ depth_input: h.els.depthInput, depth: h.els.depth })[id] };
    h.App.setTradingMode = mode => { h.State.tradingMode = mode; };
    h.context.window.App = h.App;
    h.context.window.OrderSkewEls = h.els;
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../wizard.js'), 'utf8'), h.context);
    h.context.window.SetupWizard.answers = answers;
    h.context.window.SetupWizard.applyAnswers();
    return h;
}

for (const mode of ['buy-only', 'sell-only', 'buy-sell']) {
    test(`skipping ${mode} setup without a target preserves a usable percentage range`, () => {
        const h = setup({ trading_mode: mode }, { buyFloor: '', sellCeiling: '' });
        assert.equal(h.els.priceRangeMode.value, 'width');
        assert.ok(h.calculate());
    });
}

test('combined wizard applies its percentage to controls, range label and both ladders', () => {
    const h = setup({ trading_mode: 'buy-sell', starting_capital: 1000, current_price: 200,
        range_percent: 37, depth: 20, target_price: 75 });
    const plan = h.calculate();
    assert.equal(h.els.depthInput.value, '37');
    assert.equal(h.els.depth.value, '37');
    assert.equal(String(h.els.depthDisplayLabel.textContent), '37');
    assert.equal(h.els.priceRangeMode.value, 'width');
    assert.equal(h.els.currPriceSell.value, '200');
    assert.equal(plan.buyLadder.length, 8);
    assert.equal(plan.sellLadder.length, 8);
    assert.equal(plan.buyLadder[0].price, 200);
    assert.equal(plan.sellLadder[0].price, 200);
    assert.ok(Math.abs(plan.buyLadder.at(-1).price - 126) < 1e-9);
    assert.ok(Math.abs(plan.sellLadder.at(-1).price - 274) < 1e-9);
});

for (const [mode, target] of [['buy-only', 100], ['sell-only', 300]]) {
    test(`${mode} wizard applies its explicit bound and starting price`, () => {
        const h = setup({ trading_mode: mode, starting_capital: 1000, existing_quantity: 10,
            current_price: 200, depth: 50, target_price: target });
        const plan = h.calculate();
        assert.equal(h.els.priceRangeMode.value, 'floor');
        assert.equal(h.els.currPriceSell.value, '200');
        assert.equal(h.els[mode === 'buy-only' ? 'buyFloor' : 'sellCeiling'].value, String(target));
        assert.equal(plan.buyLadder.length, mode === 'buy-only' ? 8 : 0);
        assert.equal(plan.sellLadder.length, mode === 'sell-only' ? 8 : 0);
    });
}
