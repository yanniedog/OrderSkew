const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = { startCap: '50,000', currPrice: '100', currPriceSell: '100', existQty: '', existAvg: '',
    rungsInput: '10', skew: '50', depthInput: '20', buyFloor: '', sellCeiling: '', feeValue: '0.1',
    feeType: 'percent', feeSettlement: 'netted', spacingMode: 'absolute', priceRangeMode: 'width' };

function fakeElement(id) {
    const handlers = {};
    const element = {
        id, value: '', textContent: '', hidden: false, open: false, handlers, saved: 0,
        addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
        fire(type, trusted = true) {
            const event = { type, isTrusted: trusted, target: element, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
            (handlers[type] || []).forEach(fn => fn(event));
        },
        click() { element.fire('click', false); },
        showModal() { element.open = true; }, close() { element.open = false; }, focus() {},
        dispatchEvent() {},
        classList: { add() {}, remove() {}, toggle() {} }
    };
    return element;
}

function setup() {
    const elements = {};
    const windowHandlers = {};
    const document = {
        handlers: {},
        getElementById: id => (elements[id] ||= fakeElement(id)),
        addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
    };
    const sandbox = { console, Intl, setTimeout, clearTimeout, document, elements, OrderSkewModules: {}, Event: class { constructor(type) { this.type = type; } } };
    sandbox.window = sandbox;
    sandbox.addEventListener = (type, fn) => { (windowHandlers[type] ||= []).push(fn); };
    sandbox.emit = (type, detail) => (windowHandlers[type] || []).forEach(fn => fn({ type, detail }));
    vm.createContext(sandbox);
    const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox);
    ['app.js', 'calculator.plan.js', 'main.session.js', 'main.config.js'].forEach(load);
    const els = {};
    for (const [key, value] of Object.entries(DEFAULTS)) els[key] = Object.assign(fakeElement(key), { value });
    const calls = { setView: [], highlights: 0, saved: [] };
    const App = {
        setTradingMode: mode => { sandbox.State.tradingMode = mode; },
        calculatePlan() {}, setView: view => calls.setView.push(view),
        resetCopyCellHighlights: () => { calls.highlights += 1; },
    };
    sandbox.window.OrderSkewModules.attachConfigMethods(App, els);
    App.saveConfig = asset => {
        calls.saved.push(asset);
        return { fileName: `orderskew_${asset}.json`, savedAt: new Date().toISOString(), asset };
    };
    sandbox.OrderSkewEls = els;
    sandbox.App = App;
    sandbox.State.tradingMode = 'buy-only';
    load('main.session.ui.js');
    document.handlers.DOMContentLoaded.forEach(fn => fn());
    const byId = id => document.getElementById(id);
    return { sandbox, els, App, calls, byId, State: sandbox.State,
        edit() {
            els.spacingMode.value = 'fibonacci';
            els.startCap.value = '90,000'; els.rungsInput.value = '22'; byId('plan-asset').value = 'BTC';
            sandbox.State.tradingMode = 'buy-sell'; sandbox.State.sellOnlyHighestExecuted = 3;
        },
        clickReset(trusted = true, id = 'reset-plan-btn') { byId(id).fire('click', trusted); },
        assertDefaults() {
            assert.equal(els.spacingMode.value, 'absolute');
            assert.equal(els.startCap.value, '50,000');
            assert.equal(els.rungsInput.value, '10');
            assert.equal(byId('plan-asset').value, '');
            assert.equal(sandbox.State.tradingMode, 'buy-only');
            assert.equal(sandbox.State.sellOnlyHighestExecuted, null);
        } };
}

test('resetting an untouched plan does not prompt', () => {
    const t = setup();
    t.clickReset();
    assert.equal(t.byId('unsaved-dialog').open, false);
    assert.deepEqual(t.calls.setView, ['chart']);
    t.assertDefaults();
});

test('resetting an edited plan asks first and leaves it untouched until answered', () => {
    const t = setup();
    t.edit();
    t.clickReset();
    assert.equal(t.byId('unsaved-dialog').open, true);
    assert.equal(t.byId('unsaved-dialog-title').textContent, 'Save before resetting?');
    assert.equal(t.els.startCap.value, '90,000');
    assert.equal(t.calls.setView.length, 0);
});

test('continuing without saving restores every default and clears execution progress', () => {
    const t = setup();
    t.edit();
    t.clickReset();
    t.byId('unsaved-continue').fire('click');
    assert.equal(t.byId('unsaved-dialog').open, false);
    t.assertDefaults();
    assert.equal(t.calls.saved.length, 0);
    assert.equal(t.calls.highlights, 1);
    t.clickReset();
    assert.equal(t.byId('unsaved-dialog').open, false, 'a freshly reset plan has nothing to save');
});

test('choosing Save plan saves the current plan, then resets', () => {
    const t = setup();
    t.edit();
    t.clickReset();
    t.byId('unsaved-save').fire('click');
    assert.equal(t.byId('save-dialog').open, true);
    assert.equal(t.els.startCap.value, '90,000');
    t.byId('save-asset').value = 'ETH';
    t.byId('save-dialog-form').fire('submit');
    assert.deepEqual(t.calls.saved, ['ETH']);
    assert.equal(t.byId('save-dialog').open, false);
    t.assertDefaults();
});

test('dismissing the prompt leaves the plan as it was', () => {
    const t = setup();
    t.edit();
    t.clickReset();
    t.byId('unsaved-dialog').fire('cancel');
    t.byId('unsaved-dialog').close();
    assert.equal(t.els.startCap.value, '90,000');
    assert.equal(t.calls.setView.length, 0);
});

test('a plan with copied but unsaved values prompts even when settings match the defaults', () => {
    const t = setup();
    t.sandbox.emit('orderskew:copied');
    t.clickReset();
    assert.equal(t.byId('unsaved-dialog').open, true);
    t.byId('unsaved-continue').fire('click');
    assert.deepEqual(t.calls.setView, ['chart']);
});

test('the more-options Reset entry uses the same save-first guard as the toolbar button', () => {
    const t = setup();
    t.edit();
    t.clickReset(true, 'reset-plan-menu-btn');
    assert.equal(t.byId('unsaved-dialog').open, true);
    assert.equal(t.byId('unsaved-dialog-title').textContent, 'Save before resetting?');
    assert.equal(t.els.startCap.value, '90,000');
    t.byId('unsaved-continue').fire('click');
    t.assertDefaults();
});
