const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

const rows = h => h.picker.children.filter(button => !button.hidden);
const summary = (h, name) => h.buttons[name].children[1].textContent;
const label = (h, name) => h.buttons[name].children[0].textContent;
const key = (h, name) => h.picker.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: name }));
const selectedName = h => h.slider.getAttribute('aria-label');

test('every row shows its parameter label and live value, kept in sync', () => {
    const h = mobileHarness();
    assert.equal(label(h, 'amount'), 'Capital');
    assert.equal(summary(h, 'amount'), '$50,000');
    assert.equal(summary(h, 'fee'), '0.1%');
    assert.equal(label(h, 'range'), 'Range');
    assert.equal(summary(h, 'range'), '20%');
    assert.equal(label(h, 'price'), 'First order');
    assert.equal(summary(h, 'orders'), String(h.els.rungsInput.value));
    h.slide(h.valueScale().max);
    assert.equal(summary(h, 'amount'), h.ids['mobile-control-value'].textContent);
    h.els.currPrice.value = '123.45';
    h.App.calculatePlan();
    assert.equal(summary(h, 'price'), '$123.45');
    h.els.skew.value = '35';
    h.els.skew.dispatchEvent(new Event('input'));
    assert.equal(summary(h, 'skew'), '35');
    h.select('feetype');
    h.slide(1);
    assert.equal(summary(h, 'feetype'), 'fixed');
    assert.equal(summary(h, 'fee'), '$0.1');
});

test('invalid values show a short message in their row and the mode changes labels and rows', () => {
    const h = mobileHarness();
    h.els.startCap.value = '';
    h.App.calculatePlan();
    assert.equal(summary(h, 'amount'), 'Check input');
    h.State.tradingMode = 'sell-only';
    h.els.startCap.value = '50000';
    h.App.calculatePlan();
    assert.equal(label(h, 'amount'), 'Quantity');
    assert.equal(h.buttons.basis.hidden, false);
    assert.equal(h.buttons.high.hidden, true);
    assert.equal(h.buttons.filled.hidden, true);
});

test('hidden rows are skipped by the keyboard and the selection moves to the first visible row', () => {
    const h = mobileHarness();
    assert.equal(h.buttons.basis.hidden, true);
    assert.equal(h.buttons.high.hidden, true);
    h.select('orders');
    key(h, 'ArrowUp');
    assert.equal(selectedName(h), 'Range', 'Cost basis sits above Range but is hidden when buying');
    key(h, 'ArrowUp');
    assert.equal(selectedName(h), 'First order');
    h.State.tradingMode = 'buy-sell';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.equal(h.buttons.high.hidden, false);
    h.select('range');
    key(h, 'ArrowDown');
    assert.equal(selectedName(h), 'Highest order');
    h.els.priceRangeMode.value = 'width';
    h.App.calculatePlan();
    assert.equal(selectedName(h), 'Capital');
    assert.equal(h.buttons.amount.getAttribute('aria-selected'), 'true');
});

test('keyboard moves by row, by page and to either end, with a roving tabindex', () => {
    const h = mobileHarness();
    const visible = rows(h).length;
    key(h, 'PageDown');
    assert.equal(rows(h).indexOf(h.buttons.orders), 3);
    assert.equal(selectedName(h), 'Orders');
    key(h, 'PageUp');
    assert.equal(selectedName(h), 'Capital');
    key(h, 'End');
    assert.equal(h.buttons[rows(h).at(-1).id.replace('mobile-parameter-', '')].getAttribute('aria-selected'), 'true');
    key(h, 'PageDown');
    assert.equal(rows(h).filter(button => button.getAttribute('aria-selected') === 'true').length, 1);
    key(h, 'Home');
    assert.equal(selectedName(h), 'Capital');
    assert.equal(rows(h).filter(button => button.tabIndex === 0).length, 1);
    assert.equal(h.buttons.amount.tabIndex, 0);
    assert.ok(visible >= 9);
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Tab' });
    h.picker.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
});

test('flicking past many rows pulses once, then again only after the gap', () => {
    const h = mobileHarness(), pulses = [];
    h.context.navigator = { vibrate: duration => pulses.push(duration) };
    h.scroll('orders');
    h.scroll('range');
    h.scroll('skew');
    assert.equal(selectedName(h), 'Skew');
    assert.deepEqual(pulses, [8]);
    const realNow = Date.now;
    h.context.Date = Object.assign(function Date() {}, { now: () => realNow() + 500 });
    h.scroll('fee');
    assert.deepEqual(pulses, [8, 8]);
    h.select('orders');
    assert.deepEqual(pulses, [8, 8, 8], 'taps and keys are never throttled');
});

test('scroll events during a smooth programmatic scroll do not select the rows being passed', () => {
    const h = mobileHarness();
    h.context.window.matchMedia = () => ({ matches: true });
    h.picker.guardUntil = Date.now() + 5000;
    h.scroll('range');
    assert.equal(selectedName(h), 'Capital');
    h.picker.guardUntil = 0;
    h.scroll('range');
    assert.equal(selectedName(h), 'Range');
});

test('a tap on any row selects it and the up and down cues point only where rows exist', () => {
    const h = mobileHarness();
    const wrap = h.picker.parentElement;
    assert.deepEqual([wrap.dataset.up, wrap.dataset.down], ['false', 'true']);
    h.select('skew');
    assert.deepEqual([wrap.dataset.up, wrap.dataset.down], ['true', 'true']);
    h.State.tradingMode = 'sell-only';
    h.App.calculatePlan();
    h.buttons.feetype.click();
    assert.deepEqual([wrap.dataset.up, wrap.dataset.down], ['true', 'false']);
    assert.equal(h.buttons.feetype.getAttribute('aria-selected'), 'true');
});

test('the first interaction marks the dial as used so its cue stops nudging', () => {
    const h = mobileHarness();
    const wrap = h.picker.parentElement;
    assert.equal(wrap.classList.contains('is-touched'), false);
    h.picker.dispatchEvent(new Event('pointerdown'));
    assert.equal(wrap.classList.contains('is-touched'), true);
});

test('rows are at least 44px tall, wheel-like, keyboard-focusable and the dock height does not grow', () => {
    const fs = require('node:fs');
    const css = fs.readFileSync('workspace.mobile-controls.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(css, /\.mobile-parameter-picker button \{[^}]*min-height:44px/);
    assert.match(css, /\.mobile-parameter-picker button:focus-visible \{ outline:3px solid/);
    assert.match(css, /mask-image:linear-gradient\(transparent,#000 24%,#000 76%,transparent\)/);
    assert.match(css, /\.mobile-parameter-picker \{[^}]*height:110px/);
    assert.match(css, /@media\(max-height:660px\) \{[^@]*\.mobile-parameter-picker \{ height:88px;/);
    assert.doesNotMatch(css, /scroll-snap-stop:always/);
});
