const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

const POSITIONS = 500;
const pulsing = h => { const pulses = []; h.context.navigator = { vibrate: duration => pulses.push(duration) }; return pulses; };
const detents = (h, name, bounds) => Array.from(h.context.window.OrderSkewSliderDetents.detents({ name }, bounds));

test('log scales get a 1-2-5 sequence per decade plus both ends', () => {
    const h = mobileHarness();
    assert.deepEqual(detents(h, 'amount', { min: 5000, max: 500000, step: 50, log: true }),
        [5000, 10000, 20000, 50000, 100000, 200000, 500000]);
    assert.deepEqual(detents(h, 'price', { min: 0.0123, max: 1.23, step: 1, log: true }),
        [0.0123, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 1.23]);
});

test('linear scales get ten even divisions on the step grid plus both ends', () => {
    const h = mobileHarness();
    assert.deepEqual(detents(h, 'skew', { min: 0, max: 100, step: 1 }), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    assert.deepEqual(detents(h, 'orders', { min: 2, max: 50, step: 1 }), [2, 7, 12, 16, 21, 26, 31, 36, 40, 45, 50]);
    assert.deepEqual(detents(h, 'fee', { min: 0, max: 3, step: 0.01 }), [0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3]);
});

test('nested binary settings are not their own slider scales', () => {
    const h = mobileHarness();
    assert.equal(h.buttons.spacing, undefined);
    assert.equal(h.buttons.feetype, undefined);
    h.select('orders');
    assert.ok(detents(h, 'orders', { min: 2, max: 50, step: 1 }).length > 0);
    h.select('fee');
    assert.ok(detents(h, 'fee', { min: 0, max: 3, step: 0.01 }).length > 0);
});

test('a drag snaps within capture range, writes the exact detent and pulses once per landing', () => {
    const h = mobileHarness(), pulses = pulsing(h);
    h.slidePosition(240);
    assert.equal(h.els.startCap.value, String(Number(h.els.startCap.value)));
    assert.notEqual(h.els.startCap.value, '50000');
    assert.deepEqual(pulses, []);
    h.slidePosition(246);
    assert.equal(h.els.startCap.value, '50000');
    assert.equal(h.slider.value, '250');
    assert.deepEqual(pulses, [4]);
    h.slidePosition(253);
    h.slidePosition(249);
    assert.equal(h.els.startCap.value, '50000');
    assert.deepEqual(pulses, [4], 'staying on the same detent is silent');
    h.slidePosition(257);
    assert.notEqual(h.els.startCap.value, '50000');
    assert.equal(h.slider.value, '257');
    h.slidePosition(252);
    assert.deepEqual(pulses, [4, 4], 're-armed after leaving the detent');
});

test('positions just outside the capture range are not snapped', () => {
    const h = mobileHarness();
    h.slidePosition(257);
    assert.notEqual(h.els.startCap.value, '50000');
    h.slidePosition(243);
    assert.notEqual(h.els.startCap.value, '50000');
    h.slidePosition(244);
    assert.equal(h.els.startCap.value, '50000');
});

test('snapped values equal the detent exactly and round-trip without drift', () => {
    const h = mobileHarness();
    const { fromPosition, toPosition } = h.context.window.OrderSkewSliderModel;
    const points = detents(h, 'amount', { min: 5000, max: 500000, step: 50, log: true });
    points.forEach(point => {
        h.slidePosition(toPosition({ min: 5000, max: 500000, log: true }, point));
        assert.equal(Number(h.els.startCap.value), point);
        h.App.calculatePlan();
        assert.equal(Number(h.els.startCap.value), point);
        assert.equal(h.slider.value, String(toPosition({ min: 5000, max: 500000, log: true }, point)));
    });
    assert.equal(fromPosition({ min: 5000, max: 500000, log: true }, 500), 500000);
});

test('linear scales snap too and land exactly on even divisions', () => {
    const h = mobileHarness(), pulses = pulsing(h);
    h.select('skew');
    pulses.length = 0;
    h.slide(48);
    assert.equal(h.els.skew.value, '48');
    h.slide(50);
    assert.equal(h.els.skew.value, '50');
    h.slide(51);
    assert.equal(h.els.skew.value, '50');
    assert.deepEqual(pulses, [4]);
    h.slide(60);
    assert.deepEqual(pulses, [4, 4]);
});

test('keyboard input is never captured, but may pulse when it lands exactly on a detent', () => {
    const h = mobileHarness(), pulses = pulsing(h);
    h.select('skew');
    pulses.length = 0;
    h.keySlide(51);
    assert.equal(h.els.skew.value, '51');
    h.keySlide(52);
    assert.equal(h.els.skew.value, '52');
    assert.deepEqual(pulses, []);
    h.keySlide(50);
    assert.equal(h.els.skew.value, '50');
    assert.deepEqual(pulses, [4]);
    h.slide(51);
    assert.equal(h.els.skew.value, '50', 'pointer capture resumes after the key is released');
});

test('a pointer press clears a stuck keyboard flag', () => {
    const h = mobileHarness();
    h.select('skew');
    h.slider.dispatchEvent(new Event('keydown'));
    h.slider.dispatchEvent(new Event('pointerdown'));
    h.slide(51);
    assert.equal(h.els.skew.value, '50');
});

test('fine-step buttons stay additive and are not snapped', () => {
    const h = mobileHarness();
    h.slidePosition(250);
    assert.equal(h.els.startCap.value, '50000');
    h.click(1);
    assert.equal(h.els.startCap.value, '50100');
    h.click(1);
    assert.equal(h.els.startCap.value, '50200');
});

test('detent landing and scale ends pulse once as the value reaches them', () => {
    const h = mobileHarness(), pulses = pulsing(h);
    h.slidePosition(3);
    assert.equal(Number(h.els.startCap.value), h.valueScale().min);
    assert.deepEqual(pulses, [4]);
});

test('switching parameters re-arms detent pulses', () => {
    const h = mobileHarness(), pulses = pulsing(h);
    h.slidePosition(250);
    h.select('skew');
    h.slide(50);
    assert.deepEqual(pulses.filter(duration => duration === 4), [4, 4]);
});
