const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

const scale = h => { const { min, max, step } = h.valueScale(); return { min, max, step }; };
const release = (h, type = 'change') => h.slider.dispatchEvent(new Event(type));

test('releasing at the maximum expands the scale and keeps the value mid-slider', () => {
    ['change', 'pointerup', 'pointercancel', 'touchend', 'keyup'].forEach(type => {
        const h = mobileHarness();
        const before = scale(h);
        h.slide(before.max);
        const value = h.els.startCap.value;
        release(h, type);
        const after = scale(h);
        assert.equal(Number(value), before.max);
        assert.ok(after.max > before.max, type);
        assert.equal(h.els.startCap.value, value);
        assert.equal(Number(h.slider.value), h.positionFor(before.max));
        assert.ok(Math.abs(Number(h.slider.value) - 250) <= 1);
    });
});

test('releasing at the minimum expands the scale downward without moving the value', () => {
    const h = mobileHarness();
    h.select('price');
    const before = scale(h);
    h.slide(before.min);
    const value = h.els.currPrice.value;
    release(h);
    const after = scale(h);
    assert.ok(after.min < before.min);
    assert.equal(h.els.currPrice.value, value);
    assert.ok(Math.abs(Number(h.slider.value) - 250) <= 1);
    assert.ok(after.max > Number(value));
    h.slide(after.min);
    release(h);
    assert.ok(scale(h).min < after.min);
});

test('releasing in the middle leaves the scale alone', () => {
    const h = mobileHarness();
    const before = scale(h);
    h.slidePosition(250);
    ['change', 'pointerup', 'pointercancel', 'touchend', 'keyup'].forEach(type => release(h, type));
    assert.deepEqual(scale(h), before);
    h.slidePosition(490);
    release(h);
    assert.deepEqual(scale(h), before);
    h.slidePosition(10);
    release(h);
    assert.deepEqual(scale(h), before);
});

test('true parameter bounds stay pinned on release', () => {
    const h = mobileHarness();
    [['orders', 'rungsInput', 50, 2], ['range', 'depthInput', 99, 0.1], ['skew', 'skew', 100, 0]].forEach(([name, key, max, min]) => {
        h.select(name);
        const before = scale(h);
        [max, min].forEach(edge => {
            h.slide(edge);
            release(h);
            assert.deepEqual(scale(h), before, `${name} ${edge}`);
            assert.equal(Number(h.els[key].value), edge);
        });
    });
    h.select('fee');
    h.slide(Number(h.slider.min));
    release(h);
    assert.equal(Number(h.slider.min), 0);
    h.select('orders');
    const ordersBefore = scale(h);
    h.select('orders');
    release(h);
    assert.equal(h.els.spacingMode.value, 'relative');
    assert.deepEqual(scale(h), ordersBefore);
});

test('zero quantity stays pinned at its hard minimum', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'sell-only';
    h.els.existQty.value = '5';
    h.els.currPriceSell.value = '100';
    h.App.calculatePlan();
    h.select('amount');
    h.slide(0);
    release(h);
    assert.equal(Number(h.slider.min), 0);
    assert.equal(h.els.existQty.value, '0');
});

test('a rescale on release never writes the form or recalculates the plan', () => {
    const h = mobileHarness();
    let inputs = 0;
    h.els.startCap.addEventListener('input', () => { inputs += 1; });
    h.slide(h.valueScale().max);
    const plan = h.State.currentPlanData, value = h.els.startCap.value;
    inputs = 0;
    release(h);
    assert.equal(inputs, 0);
    assert.equal(h.State.currentPlanData, plan);
    assert.equal(h.els.startCap.value, value);
});

test('after expanding, further dragging continues and the new edge expands again', () => {
    const h = mobileHarness();
    const first = scale(h);
    h.slide(first.max);
    release(h);
    const second = scale(h);
    h.slide(second.max);
    release(h);
    assert.ok(scale(h).max > second.max && second.max > first.max);
});

test('invalid entries do not trigger a rescale', () => {
    const h = mobileHarness();
    const before = scale(h);
    h.els.startCap.value = 'abc';
    h.els.startCap.dispatchEvent(new Event('input'));
    release(h);
    assert.deepEqual(scale(h), before);
});
