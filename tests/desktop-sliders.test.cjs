const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

test('desktop sliders write through the typed-field input events', () => {
    const h = mobileHarness(), sliderFor = h.loadDesktop();
    const capital = sliderFor('starting_capital');
    assert.equal(capital.type, 'range');
    assert.equal(capital.value, '50000');
    capital.value = '80000';
    capital.dispatchEvent(new Event('input'));
    assert.equal(h.els.startCap.value, '80000');
    const orders = sliderFor('number_of_rungs_input');
    assert.deepEqual([orders.min, orders.max, orders.step], [2, 50, 1]);
    orders.value = '20';
    orders.dispatchEvent(new Event('input'));
    assert.equal(h.State.currentPlanData.buyLadder.length, 20);
});

test('typing in a box moves its slider and widens bounds when the value is outside them', () => {
    const h = mobileHarness(), sliderFor = h.loadDesktop();
    const capital = sliderFor('starting_capital');
    h.els.startCap.value = '900000';
    h.els.startCap.dispatchEvent(new Event('input'));
    assert.equal(capital.value, '900000');
    assert.ok(capital.max >= 900000);
    h.els.startCap.value = '';
    h.els.startCap.dispatchEvent(new Event('input'));
    assert.equal(capital.value, String(capital.min));
});

test('percent fee slider is practical for typical fees and grows for large typed fees', () => {
    const h = mobileHarness(), sliderFor = h.loadDesktop();
    const fee = sliderFor('fee_value');
    assert.ok(fee.max <= 1 && fee.max >= 0.2);
    h.els.feeValue.value = '5';
    h.els.feeValue.dispatchEvent(new Event('input'));
    assert.equal(fee.value, '5');
    assert.ok(fee.max >= 5);
});
