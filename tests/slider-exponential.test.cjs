const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

const POSITIONS = 500;
const release = h => h.slider.dispatchEvent(new Event('change'));
const model = h => h.context.window.OrderSkewSliderModel;
const bounds = { min: 100, max: 100000, step: 1, log: true };
const significant = value => Number(value.toPrecision(4)) === value;

test('only open-ended positive parameters use the geometric scale', () => {
    const h = mobileHarness();
    const scales = {};
    const kind = name => { h.select(name); scales[name] = h.isLog() ? 'log' : 'linear'; };
    ['amount', 'price', 'orders', 'range', 'skew', 'fee', 'spacing', 'feetype'].forEach(kind);
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.deepEqual(scales, { amount: 'log', price: 'log', orders: 'linear', range: 'linear', skew: 'linear',
        fee: 'linear', spacing: 'linear', feetype: 'linear' });
    kind('range');
    assert.equal(scales.range, 'log', 'the range row is the lowest order once fixed prices are chosen');
    h.State.tradingMode = 'sell-only';
    h.els.priceRangeMode.value = 'width';
    h.App.calculatePlan();
    ['amount', 'basis', 'range'].forEach(kind);
    assert.deepEqual([scales.amount, scales.basis, scales.range], ['linear', 'linear', 'linear']);
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.equal(h.slider.getAttribute('aria-label'), 'Highest order');
    assert.equal(h.isLog(), true);
});

test('log scale is monotonic, hits both endpoints exactly and multiplies by one factor per equal travel', () => {
    const { fromPosition } = model(mobileHarness());
    assert.equal(fromPosition(bounds, 0), 100);
    assert.equal(fromPosition(bounds, POSITIONS), 100000);
    let previous = 0;
    for (let position = 0; position <= POSITIONS; position += 1) {
        const value = fromPosition(bounds, position);
        assert.ok(value > previous, `position ${position}`);
        previous = value;
    }
    const quarters = [0, 125, 250, 375, 500].map(position => fromPosition(bounds, position));
    assert.deepEqual(quarters.slice(0, 1).concat(quarters.slice(-1)), [100, 100000]);
    const ratios = quarters.slice(1).map((value, index) => value / quarters[index]);
    ratios.forEach(ratio => assert.ok(Math.abs(ratio / 5.623 - 1) < 0.01, String(ratio)));
});

test('positions round-trip without drift and values are rounded to four significant digits', () => {
    const { fromPosition, toPosition } = model(mobileHarness());
    [bounds, { min: 0.01, max: 1, step: 0.01, log: true }, { min: 0.0000001, max: 0.00001, step: 1e-7, log: true }].forEach(scale => {
        for (let position = 0; position <= POSITIONS; position += 1) {
            const value = fromPosition(scale, position);
            assert.ok(significant(value), String(value));
            assert.equal(toPosition(scale, value), position);
            assert.equal(fromPosition(scale, toPosition(scale, value)), value);
        }
    });
});

test('linear parameters keep their direct mapping', () => {
    const h = mobileHarness();
    h.select('orders');
    assert.equal(h.isLog(), false);
    assert.deepEqual([h.slider.min, h.slider.max, h.slider.step], [2, 50, 1]);
    h.slide(17);
    assert.equal(h.els.rungsInput.value, '17');
    assert.equal(h.slider.value, '17');
    h.select('skew');
    h.slide(35);
    assert.equal(h.els.skew.value, '35');
    assert.equal(model(h).fromPosition({ min: 0, max: 100, step: 1 }, 35), 35);
});

test('scale is multiplicative about the value and the thumb starts near the middle', () => {
    const h = mobileHarness();
    h.els.startCap.value = '2,500';
    h.App.calculatePlan();
    const scale = h.valueScale();
    assert.deepEqual([scale.min, scale.max], [250, 25000]);
    assert.ok(Math.abs(Number(h.slider.value) - POSITIONS / 2) <= 1);
    h.select('price');
    h.els.currPrice.value = '0.00042';
    h.App.calculatePlan();
    assert.deepEqual([h.valueScale().min, h.valueScale().max], [0.000042, 0.0042]);
});

test('re-rendering never rewrites the form value, even when it is off the position grid', () => {
    const h = mobileHarness();
    h.els.startCap.value = '12345.6789';
    h.App.calculatePlan();
    h.App.calculatePlan();
    assert.equal(h.els.startCap.value, '12345.6789');
    assert.equal(h.slider.value, String(h.positionFor(12345.6789)));
    assert.equal(h.slider.getAttribute('aria-valuetext'), '$12,345.679');
});

test('blank, zero and invalid entries fall back safely without writing the form', () => {
    const h = mobileHarness();
    for (const entry of ['', '0', 'abc', '-5']) {
        h.els.startCap.value = entry;
        assert.doesNotThrow(() => h.App.calculatePlan());
        assert.equal(h.els.startCap.value, entry);
        assert.ok(h.valueScale().min > 0 && h.valueScale().max > h.valueScale().min, entry);
        assert.equal(h.slider.value, '0');
    }
    release(h);
    assert.equal(h.els.startCap.value, '-5');
});

test('releasing at either soft end re-centres multiplicatively without changing the value', () => {
    const h = mobileHarness();
    h.slidePosition(POSITIONS);
    const top = Number(h.els.startCap.value), first = h.valueScale();
    assert.equal(top, first.max);
    release(h);
    assert.deepEqual([h.valueScale().min, h.valueScale().max], [Number((top / 10).toPrecision(4)), Number((top * 10).toPrecision(4))]);
    assert.equal(Number(h.els.startCap.value), top);
    assert.ok(Math.abs(Number(h.slider.value) - POSITIONS / 2) <= 1);
    h.slidePosition(0);
    const bottom = Number(h.els.startCap.value);
    release(h);
    assert.equal(h.valueScale().max, Number((bottom * 10).toPrecision(4)));
    assert.equal(Number(h.els.startCap.value), bottom);
    h.slidePosition(POSITIONS / 2);
    const mid = h.valueScale();
    release(h);
    assert.deepEqual(h.valueScale(), mid);
});

test('repeated left-edge releases stop at the capital and price floors', () => {
    const h = mobileHarness();
    for (let index = 0; index < 12; index += 1) { h.slidePosition(0); release(h); }
    assert.equal(h.valueScale().min, 0.01);
    assert.equal(Number(h.els.startCap.value), 0.01);
    h.select('price');
    for (let index = 0; index < 14; index += 1) { h.slidePosition(0); release(h); }
    assert.equal(h.valueScale().min, 1e-8);
    assert.equal(Number(h.els.currPrice.value), 1e-8);
    const scale = h.valueScale();
    h.slidePosition(0);
    release(h);
    assert.deepEqual(h.valueScale(), scale);
});

test('fine-step buttons stay additive and keyboard steps move about one percent on the log scale', () => {
    const h = mobileHarness();
    h.slidePosition(250);
    const start = Number(h.els.startCap.value);
    h.click(1);
    assert.equal(Number(h.els.startCap.value), start + 10 ** (Math.floor(Math.log10(start)) - 2));
    h.click(-1);
    assert.equal(Number(h.els.startCap.value), start);
    h.keySlide(251);
    const ratio = Number(h.els.startCap.value) / start;
    assert.ok(ratio > 1.005 && ratio < 1.013, String(ratio));
    assert.equal(h.slider.getAttribute('aria-valuetext'), h.ids['mobile-control-value'].textContent);
    assert.match(h.ids['mobile-control-value'].textContent, /^\$/);
});

test('hard price ceilings and floors stay pinned on the log scale', () => {
    const h = mobileHarness();
    h.els.priceRangeMode.value = 'floor';
    h.els.currPrice.value = '100';
    h.els.buyFloor.value = '50';
    h.App.calculatePlan();
    h.select('range');
    h.slidePosition(POSITIONS);
    release(h);
    assert.ok(h.valueScale().max < 100);
    assert.equal(Number(h.els.buyFloor.value), h.valueScale().max);
    h.State.tradingMode = 'sell-only';
    h.els.currPriceSell.value = '100';
    h.els.sellCeiling.value = '150';
    h.App.calculatePlan();
    h.slidePosition(0);
    release(h);
    assert.ok(h.valueScale().min > 100);
    assert.ok(Number(h.els.sellCeiling.value) > 100);
});
