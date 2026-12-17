const test = require('node:test');
const assert = require('node:assert/strict');
const mobileHarness = require('./mobile-controls-harness.cjs');

test('double click opens a numeric editor prefilled with the plain number and Enter commits through the form events', () => {
    const h = mobileHarness();
    const inputs = [];
    h.els.startCap.addEventListener('input', () => inputs.push(h.els.startCap.value));
    h.openEditor();
    assert.equal(h.editor.hidden, false);
    assert.equal(h.ids['mobile-control-value'].hidden, true);
    assert.equal(h.editor.value, '50000');
    assert.equal(h.editor.getAttribute('inputmode'), 'decimal');
    assert.equal(h.editor.selected, true);
    h.typeExact('$123,456');
    assert.deepEqual(inputs, ['123456']);
    assert.equal(h.els.startCap.value, '123456');
    assert.equal(h.editor.hidden, true);
    assert.equal(h.ids['mobile-control-value'].hidden, false);
    assert.equal(h.ids['mobile-control-value'].textContent, '$123,456');
    assert.equal(h.State.currentPlanData.buyLadder.reduce((sum, row) => sum + row.capital, 0).toFixed(6), '123456.000000');
});

test('Escape cancels and blur commits', () => {
    const h = mobileHarness();
    h.openEditor();
    h.typeExact('999', 'Escape');
    assert.equal(h.els.startCap.value, '50000');
    assert.equal(h.editor.hidden, true);
    h.openEditor();
    h.editor.value = '777';
    h.editor.blur();
    assert.equal(h.els.startCap.value, '777');
    assert.equal(h.editor.hidden, true);
});

test('a value outside the scale re-centres the log scale around it and the thumb sits mid-track', () => {
    const h = mobileHarness();
    h.openEditor();
    h.typeExact('9000000');
    const scale = h.valueScale();
    assert.deepEqual([scale.min, scale.max], [900000, 90000000]);
    assert.ok(Math.abs(Number(h.slider.value) - 250) <= 1);
    assert.equal(h.els.startCap.value, '9000000');
});

test('typing a percent fee and a fixed cost works with % and whitespace', () => {
    const h = mobileHarness();
    h.select('fee');
    h.openEditor();
    assert.equal(h.editor.value, '0.1');
    h.typeExact(' 2.5 % ');
    assert.equal(h.els.feeValue.value, '2.5');
    assert.equal(h.ids['mobile-control-value'].textContent, '2.5%');
    assert.ok(h.State.currentPlanData);
});

test('unparseable input restores the previous value, shows the invalid state briefly and never throws', () => {
    const h = mobileHarness();
    h.openEditor();
    assert.doesNotThrow(() => h.typeExact('twelve'));
    assert.equal(h.els.startCap.value, '50000');
    assert.equal(h.ids['mobile-controls-status'].textContent, 'Not a number');
    assert.equal(h.ids['mobile-controls'].classList.contains('is-invalid'), true);
    h.tick(1600);
    assert.equal(h.ids['mobile-controls-status'].textContent, 'Live');
    assert.equal(h.ids['mobile-controls'].classList.contains('is-invalid'), false);
    h.openEditor();
    h.typeExact('');
    assert.equal(h.els.startCap.value, '50000');
});

test('non-positive entries on a log parameter go through the form validation and mark the plan invalid', () => {
    const h = mobileHarness();
    h.openEditor();
    h.typeExact('0');
    assert.equal(h.els.startCap.value, '0');
    assert.equal(h.State.currentPlanData, null);
    assert.equal(h.ids['mobile-controls'].classList.contains('is-invalid'), true);
    assert.ok(h.valueScale().min > 0);
});

test('nested binary parents stay editable for their numeric value', () => {
    const h = mobileHarness();
    h.select('orders');
    assert.equal(h.edit.getAttribute('aria-disabled'), 'false');
    h.openEditor();
    assert.equal(h.editor.hidden, false);
    h.press(h.editor, 'Escape');
    h.select('fee');
    assert.equal(h.edit.getAttribute('aria-disabled'), 'false');
    h.select('amount');
    assert.equal(h.edit.getAttribute('aria-disabled'), 'false');
});

test('the readout is a labelled button and Enter or Space opens it from the keyboard', () => {
    const h = mobileHarness();
    h.openEditor();
    h.press(h.editor, 'Escape');
    const event = h.press(h.edit, ' ');
    assert.equal(event.defaultPrevented, true);
    assert.equal(h.editor.hidden, false);
    h.press(h.editor, 'Escape');
    h.press(h.edit, 'Enter');
    assert.equal(h.editor.hidden, false);
});

test('two quick taps in one place open the editor when dblclick is not synthesised; slow or distant taps do not', () => {
    const h = mobileHarness();
    h.tap(1000); h.tap(1300);
    assert.equal(h.editor.hidden, false);
    h.press(h.editor, 'Escape');
    h.tap(2000); h.tap(2500);
    assert.equal(h.editor.hidden, true);
    h.tap(3000, 10, 10); h.tap(3100, 60, 10);
    assert.equal(h.editor.hidden, true);
    h.tap(4000); h.tap(4100); h.press(h.editor, 'Escape');
    h.tap(4200);
    assert.equal(h.editor.hidden, true, 'a third tap starts a fresh sequence');
});

test('the editor is never overwritten by re-renders, and parameter or mode changes cancel it', () => {
    const h = mobileHarness();
    h.openEditor();
    h.editor.value = '123';
    h.App.calculatePlan();
    h.slide(60000);
    assert.equal(h.editor.value, '123');
    assert.equal(h.editor.hidden, false);
    h.select('orders');
    assert.equal(h.editor.hidden, true);
    assert.equal(h.ids['mobile-control-value'].hidden, false);
    h.openEditor();
    h.State.tradingMode = 'sell-only';
    h.App.calculatePlan();
    assert.equal(h.editor.hidden, true);
});

test('opening the editor cancels held steps and collapsing cancels the editor', () => {
    const h = mobileHarness();
    const button = h.ids['mobile-step-up'];
    button.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), { button: 0, pointerId: 1 }));
    assert.equal(h.timers.size, 1);
    h.openEditor();
    assert.equal(h.timers.size, 0);
    h.ids['mobile-controls'].open = false;
    h.ids['mobile-controls'].dispatchEvent(new Event('toggle'));
    assert.equal(h.editor.hidden, true);
    assert.equal(h.ids['mobile-controls'].open, true);
});

test('the parser accepts plain, signed, decimal and exponent numbers only', () => {
    const { parse } = mobileHarness().context.window.OrderSkewValueEditor;
    assert.equal(parse('1,234.5'), 1234.5);
    assert.equal(parse('$ 2.50'), 2.5);
    assert.equal(parse('-3'), -3);
    assert.equal(parse('.5'), 0.5);
    assert.equal(parse('1e-7'), 1e-7);
    ['', 'abc', '1.2.3', '12abc', '--1'].forEach(text => assert.ok(Number.isNaN(parse(text)), text));
});
