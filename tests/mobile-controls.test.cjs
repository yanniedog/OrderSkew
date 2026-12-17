const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

test('parameter changes pulse once, while repeated selection and calculator updates stay silent', () => {
    const h = mobileHarness(), pulses = [];
    h.context.navigator = { vibrate: duration => pulses.push(duration) };
    h.App.calculatePlan();
    h.select('amount');
    assert.deepEqual(pulses, []);
    h.scroll('range');
    h.scroll('range');
    h.App.calculatePlan();
    assert.deepEqual(pulses, [8]);
    h.select('orders');
    assert.deepEqual(pulses, [8, 8]);
    h.context.navigator.vibrate = () => { throw Error('Blocked'); };
    assert.doesNotThrow(() => h.select('price'));
    assert.equal(h.slider.getAttribute('aria-label'), 'First order');
});

test('one shared slider switches parameters without altering the plan, then updates live results', () => {
    const h = mobileHarness(), plan = h.State.currentPlanData;
    assert.equal(h.slider.getAttribute('aria-label'), 'Capital');
    h.select('orders');
    assert.equal(h.State.currentPlanData, plan);
    assert.equal(h.slider.getAttribute('aria-label'), 'Orders');
    assert.equal(h.buttons.orders.getAttribute('aria-selected'), 'true');
    assert.equal(h.buttons.amount.getAttribute('aria-selected'), 'false');
    h.slide(6);
    assert.equal(h.els.rungsInput.value, '6');
    assert.equal(h.State.currentPlanData.buyLadder.length, 6);
    h.select('amount');
    h.slide(10000);
    const capital = Number(h.els.startCap.value);
    assert.ok(Math.abs(capital - 10000) / 10000 < 0.02);
    assert.ok(Math.abs(h.State.currentPlanData.buyLadder.reduce((sum, row) => sum + row.capital, 0) - capital) < 1e-8);
});

test('vertical scrolling and arrow keys select the centered parameter for the same horizontal slider', () => {
    const h = mobileHarness();
    h.scroll('range');
    assert.equal(h.slider.getAttribute('aria-label'), 'Range');
    h.slide(35);
    assert.equal(h.els.depthInput.value, '35');
    h.picker.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown' }));
    assert.equal(h.slider.getAttribute('aria-label'), 'Orders');
    h.picker.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown' }));
    assert.equal(h.slider.getAttribute('aria-label'), 'Skew');
    h.slide(75);
    assert.equal(h.els.skew.value, '75');
    h.picker.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Home' }));
    assert.equal(h.slider.getAttribute('aria-label'), 'Capital');
});

test('shared fine-step buttons retain timing, pointer capture, bounds and keyboard behavior', () => {
    const h = mobileHarness();
    h.select('orders');
    const button = h.ids['mobile-step-up'];
    const down = Object.assign(new Event('pointerdown', { cancelable: true }), { button: 0, pointerId: 1 });
    button.dispatchEvent(down);
    assert.ok(down.defaultPrevented);
    assert.equal(h.captures.get(1), button);
    h.tick(350); h.tick(100);
    assert.equal(h.els.rungsInput.value, '13');
    h.click(1);
    h.release(1);
    button.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
    assert.equal(h.els.rungsInput.value, '14');
    assert.equal(h.timers.size, 0);
    h.slide(50);
    h.click(1);
    assert.equal(h.els.rungsInput.value, '51');
    h.openEditor(); h.typeExact('1000');
    h.click(1);
    assert.equal(h.els.rungsInput.value, '1000');
});

test('changing the wheel selection or mode cancels a held step before it can change another parameter', () => {
    const h = mobileHarness();
    h.select('orders');
    h.ids['mobile-step-up'].dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 1 }));
    h.select('price');
    assert.equal(h.timers.size, 0);
    assert.equal(h.els.currPrice.value, '100');
    h.select('amount');
    h.ids['mobile-step-up'].dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 2 }));
    h.State.tradingMode = 'sell-only';
    h.App.calculatePlan();
    assert.equal(h.timers.size, 0);
    assert.equal(h.els.existQty.value, '10');
});

test('mode-aware picker exposes fixed bounds and switches sell controls to holdings', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'sell-only';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.ok(h.buttons.high.hidden, 'selling only, the range row itself edits the highest order');
    assert.equal(h.buttons.range.children[0].textContent, 'Highest order');
    h.select('amount');
    assert.equal(h.slider.getAttribute('aria-label'), 'Quantity');
    h.slide(15);
    assert.equal(h.els.existQty.value, '15');
    assert.equal(h.els.startCap.value, '50000');
    h.select('range');
    assert.equal(h.slider.getAttribute('aria-label'), 'Highest order');
    assert.ok(h.valueScale().min > 100);
    h.slide(150);
    const ceiling = Number(h.els.sellCeiling.value);
    assert.ok(Math.abs(ceiling - 150) / 150 < 0.02);
    assert.ok(h.State.currentPlanData.sellLadder.every(row => row.price >= 100 && row.price <= ceiling));
});

test('external form changes and invalid entries stay authoritative and refresh the shared slider', () => {
    const h = mobileHarness();
    h.els.startCap.value = '12,345';
    h.App.calculatePlan();
    assert.equal(h.slider.value, String(h.positionFor(12345)));
    assert.equal(h.els.startCap.value, '12,345');
    assert.equal(h.ids['mobile-controls'].classList.contains('is-invalid'), false);
    h.els.startCap.value = '';
    h.App.calculatePlan();
    assert.equal(h.State.currentPlanData, null);
    assert.equal(h.els.startCap.value, '');
    assert.equal(h.ids['mobile-control-value'].textContent, 'Check input');
    assert.equal(h.ids['mobile-controls-status'].textContent, 'Check inputs');
    assert.equal(h.ids['mobile-controls'].classList.contains('is-invalid'), true);
});

test('tiny prices keep precision and fixed-bound limits follow reference-price changes', () => {
    const h = mobileHarness();
    h.els.currPrice.value = '0.00001';
    h.App.calculatePlan();
    h.select('price'); h.click(-1);
    assert.equal(h.els.currPrice.value, '0.0000099');
    h.els.currPrice.value = '100';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    h.select('range');
    assert.equal(h.slider.getAttribute('aria-label'), 'Lowest order');
    assert.ok(h.valueScale().max < 100);
    h.els.currPrice.value = '90';
    h.App.calculatePlan();
    assert.ok(h.valueScale().max < 90);
});

test('unrelated pointers cannot cancel a hold, while pointer cancellation and blur stop it', () => {
    const h = mobileHarness(), button = h.ids['mobile-step-up'];
    h.select('orders');
    const pointer = (type, pointerId) => button.dispatchEvent(Object.assign(new Event(type), { pointerId, button: 0 }));
    pointer('pointerdown', 1); pointer('pointerdown', 2); pointer('pointerup', 2);
    h.tick(350);
    assert.equal(h.els.rungsInput.value, '12');
    pointer('pointercancel', 1);
    assert.equal(h.timers.size, 0);
    pointer('pointerdown', 3);
    h.context.window.dispatchEvent(new Event('blur'));
    assert.equal(h.timers.size, 0);
    pointer('pointerdown', 4);
    h.ids['mobile-controls'].open = false;
    h.ids['mobile-controls'].dispatchEvent(new Event('toggle'));
    assert.equal(h.timers.size, 0);
});

test('capital and price fine steps can expand beyond the initial slider scale', () => {
    const h = mobileHarness();
    h.slide(100000);
    const before = Number(h.els.startCap.value), top = h.valueScale().max;
    h.slide(top);
    h.click(1);
    assert.equal(Number(h.els.startCap.value), top + 10 ** (Math.floor(Math.log10(top)) - 2));
    assert.ok(h.valueScale().max > top && before < top);
    h.select('price'); h.slide(h.valueScale().max); h.click(1);
    assert.ok(Number(h.els.currPrice.value) > 200);
});

test('zero holdings use the quote-price scale and can start with a fractional quantity', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'sell-only';
    h.els.existQty.value = '0';
    h.els.currPriceSell.value = '10000';
    h.App.calculatePlan();
    assert.equal(h.slider.getAttribute('aria-label'), 'Quantity');
    assert.equal(Number(h.slider.step), 0.0001);
    h.click(1);
    assert.equal(h.els.existQty.value, '0.0001');
    assert.ok(h.State.currentPlanData);
    h.slide(0.005);
    assert.equal(h.els.existQty.value, '0.005');
    assert.ok(Math.abs(h.State.currentPlanData.sellLadder.reduce((sum, row) => sum + row.assetSize, 0) - 0.005) < 1e-8);
});

test('blank fixed-price bounds derive usable precision from a sub-dollar reference price', () => {
    const h = mobileHarness();
    h.els.currPrice.value = '0.00001';
    h.els.buyFloor.value = '';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    h.select('range');
    assert.ok(h.valueScale().min < h.valueScale().max);
    h.click(1);
    assert.equal(Number(h.els.buyFloor.value), 0.0000001);
    assert.ok(Number(h.els.buyFloor.value) > 0 && Number(h.els.buyFloor.value) < 0.00001);
    assert.ok(h.State.currentPlanData);
    h.State.tradingMode = 'sell-only';
    h.els.currPriceSell.value = '0.00001';
    h.els.sellCeiling.value = '';
    h.App.calculatePlan();
    assert.equal(h.slider.getAttribute('aria-label'), 'Highest order');
    assert.ok(h.valueScale().min > 0.00001 && h.valueScale().min < h.valueScale().max);
    h.click(1);
    assert.equal(Number(h.els.sellCeiling.value), 0.0000101);
    assert.ok(h.State.currentPlanData);
});

test('zero quantity refreshes its scale immediately after an external reference-price edit', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'sell-only';
    h.els.existQty.value = '0';
    h.App.calculatePlan();
    assert.equal(Number(h.slider.step), 0.01);
    h.els.currPriceSell.value = '10000';
    h.App.calculatePlan();
    assert.equal(Number(h.slider.step), 0.0001);
    assert.equal(Number(h.slider.max), 0.02);
    h.els.currPriceSell.value = '10,000';
    h.ids['mobile-step-up'].dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 1 }));
    assert.equal(h.els.existQty.value, '0.0001');
    assert.equal(h.timers.size, 1);
    h.release(1);
    assert.equal(h.timers.size, 0);
});

test('fixed bounds can recover through the slider after a large reference-price change', () => {
    const h = mobileHarness();
    h.els.currPrice.value = '0.00001';
    h.els.priceRangeMode.value = 'floor';
    h.App.calculatePlan();
    assert.equal(h.State.currentPlanData, null);
    h.select('range');
    assert.ok(h.valueScale().min < h.valueScale().max && h.valueScale().max < 0.00001);
    h.click(-1);
    assert.ok(h.State.currentPlanData);
    h.State.tradingMode = 'sell-only';
    h.els.currPriceSell.value = '10000';
    h.App.calculatePlan();
    h.click(1);
    assert.ok(Number(h.els.sellCeiling.value) > 10000);
    assert.ok(h.State.currentPlanData);
});

test('nested settings live on Orders and Fee instead of standalone dial rows', () => {
    const h = mobileHarness();
    assert.equal(h.buttons.bounds, undefined, 'bounds is no longer a dial row');
    assert.equal(h.buttons.spacing, undefined, 'spacing nests under Orders');
    assert.equal(h.buttons.feetype, undefined, 'fee type nests under Fee');
    assert.ok(h.buttons.basis);
    assert.equal(h.buttons.basis.hidden, true); // cost basis only matters for sell-only

    h.select('orders');
    assert.equal(h.buttons.orders.dataset.switchable, 'true');
    assert.equal(h.els.spacingMode.value, 'absolute');
    assert.match(h.ids['mobile-control-value'].textContent, /· absolute$/);
    h.select('orders');
    assert.equal(h.els.spacingMode.value, 'relative');
    assert.match(h.ids['mobile-control-value'].textContent, /· relative$/);
    h.select('orders');
    assert.equal(h.els.spacingMode.value, 'fibonacci');
    assert.match(h.ids['mobile-control-value'].textContent, /· Fibonacci$/);
    assert.equal(h.State.currentPlanData.buyLadder.length, 10);
    assert.equal(h.State.currentPlanData.buyLadder[2].price, 95.28);
    h.select('orders');
    assert.equal(h.els.spacingMode.value, 'absolute');

    h.select('fee');
    assert.equal(h.buttons.fee.dataset.switchable, 'true');
    assert.equal(h.els.feeType.value, 'percent');
    assert.equal(h.ids['mobile-control-value'].textContent, '0.1%');
    h.select('fee');
    assert.equal(h.els.feeType.value, 'fixed');
    assert.equal(h.ids['mobile-control-value'].textContent, '$0.1');
    h.select('fee');
    assert.equal(h.els.feeType.value, 'percent');
    assert.equal(h.els.priceRangeMode.value, 'width');
});

test('cost basis allows zero', () => {
    const h = mobileHarness();
    h.State.tradingMode = 'sell-only';
    h.App.calculatePlan();
    h.select('basis');
    assert.equal(h.slider.min, 0);
});

test('percent fee slider starts at 0-3% and fixed fees keep cent-level steps', () => {
    const h = mobileHarness();
    h.select('fee');
    assert.deepEqual([h.slider.min, h.slider.max, h.slider.step], [0, 3, 0.01]);
    h.els.feeType.value = 'fixed';
    h.App.calculatePlan();
    assert.equal(h.slider.step, 0.01);
    assert.ok(h.slider.max >= 1000);
});

test('percent fee scale widens for loaded, typed and stepped values above 3%', () => {
    const h = mobileHarness();
    h.els.feeValue.value = '5';
    h.App.calculatePlan();
    h.select('fee');
    assert.equal(h.slider.min, 0);
    assert.ok(h.slider.max >= 5 && h.slider.max <= 99.99);
    assert.equal(h.slider.value, '5');

    const typed = mobileHarness();
    typed.select('fee');
    assert.equal(typed.slider.max, 3);
    typed.els.feeValue.value = '12.5';
    typed.els.feeValue.dispatchEvent(new Event('input'));
    assert.ok(typed.slider.max >= 12.5);
    assert.equal(typed.slider.value, '12.5');

    const stepped = mobileHarness();
    stepped.select('fee');
    stepped.els.feeValue.value = '3';
    stepped.els.feeValue.dispatchEvent(new Event('input'));
    assert.equal(stepped.slider.max, 3);
    stepped.click(1);
    assert.equal(stepped.els.feeValue.value, '3.01');
    assert.ok(stepped.slider.max > 3.01);
    stepped.els.feeValue.value = '500';
    stepped.els.feeValue.dispatchEvent(new Event('input'));
    assert.equal(stepped.slider.max, 99.99);
});

test('fee slider scale never changes the fee input validation bounds', () => {
    const h = mobileHarness();
    h.select('fee');
    h.els.feeValue.value = '100';
    h.App.calculatePlan();
    assert.equal(h.State.currentPlanData, null);
    assert.equal(h.slider.max, 99.99);
    h.els.feeValue.value = '99.5';
    h.App.calculatePlan();
    assert.ok(h.State.currentPlanData);
    h.els.feeValue.value = '-1';
    h.App.calculatePlan();
    assert.equal(h.State.currentPlanData, null);
});
