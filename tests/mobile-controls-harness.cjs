const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const harness = require('./calculator-harness.cjs');

function fakeClock(context) {
    const timers = new Map();
    let timerId = 0;
    context.setTimeout = (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; };
    context.clearTimeout = id => timers.delete(id);
    return { timers, tick(expectedDelay) {
        const [id, { callback, delay }] = timers.entries().next().value;
        if (expectedDelay !== undefined) assert.equal(delay, expectedDelay);
        timers.delete(id);
        callback();
    } };
}

function wireSources(h, Element) {
    const ids = {};
    const fields = { startCap: 'starting_capital', currPrice: 'current_price', currPriceSell: 'current_price_sell',
        existQty: 'existing_quantity', rungsInput: 'number_of_rungs_input', executedRungs: 'executed_rungs_input', depthInput: 'depth_input',
        skew: 'skew_value', skewMode: 'skew_mode', fibLevel: 'fib_level', priceRangeMode: 'price_range_mode', buyFloor: 'buy_floor', sellCeiling: 'sell_ceiling',
        feeValue: 'fee_value', feeType: 'fee_type',
        existAvg: 'existing_avg_price', spacingMode: 'spacing_mode' };
    Object.entries(fields).forEach(([key, id]) => {
        const source = Object.assign(new Element(), h.els[key]);
        if (key === 'rungsInput') source.max = '50';
        if (key === 'depthInput') source.max = '99';
        if (key === 'feeValue') source.value = '0.1';
        if (key === 'feeType') source.value = 'percent';
        ids[id] = source;
        h.els[key] = source;
        source.addEventListener('change', () => h.App.calculatePlan());
        source.addEventListener('input', () => h.App.calculatePlan());
    });
    return ids;
}

function mobileHarness() {
    const h = harness({}, 'buy-only');
    const captures = new Map();
    class Element extends EventTarget {
        constructor() { super(); this.value = ''; this.attributes = {}; this.dataset = {}; this.children = []; this.scrollTop = 0; this.clientHeight = 88;
            const classes = new Set();
            this.classList = { contains: name => classes.has(name), toggle: (name, on = !classes.has(name)) => { classes[on ? 'add' : 'delete'](name); return on; } };
        }
        append(child) { this.children.push(child); child.parent = this; }
        setAttribute(name, value) { this.attributes[name] = value; }
        getAttribute(name) { return this.attributes[name] || null; }
        focus() { this.focused = true; }
        blur() { this.focused = false; this.dispatchEvent(new Event('blur')); }
        select() { this.selected = true; }
        closest() { this.host ||= { after: sibling => { this.sibling = sibling; } }; return this.host; }
        click() { this.dispatchEvent(new Event('click')); }
        setPointerCapture(id) { captures.set(id, this); }
        getClientRects() { return [{}]; }
        getBoundingClientRect() {
            const index = this.parent?.children.filter(child => !child.hidden).indexOf(this) || 0;
            return { top: this.parent ? 22 + index * 44 - this.parent.scrollTop : 0, height: this.parent ? 44 : 88 };
        }
        scrollIntoView() {
            if (!this.parent) return;
            this.parent.scrollTop = this.parent.children.filter(child => !child.hidden).indexOf(this) * 44;
            this.parent.dispatchEvent(new Event('scroll'));
        }
    }
    const ids = wireSources(h, Element);
    const options = { price_range_width: ['priceRangeMode', 'width'], price_range_floor: ['priceRangeMode', 'floor'],
        price_range_fibonacci: ['priceRangeMode', 'fibonacci'],
        spacing_mode_absolute: ['spacingMode', 'absolute'], spacing_mode_relative: ['spacingMode', 'relative'],
        spacing_mode_fibonacci: ['spacingMode', 'fibonacci'],
        fee_type_percent: ['feeType', 'percent'], fee_type_fixed: ['feeType', 'fixed'] };
    Object.entries(options).forEach(([id, [key, value]]) => {
        ids[id] = new Element();
        ids[id].addEventListener('click', () => {
            if (id === 'price_range_floor' && h.els.priceRangeMode.value !== 'floor') h.App.fixedBoundsFromRange?.();
            if (id === 'price_range_fibonacci') h.els.spacingMode.value = 'fibonacci';
            h.els[key].value = value;
            h.App.calculatePlan();
        });
    });
    ['mobile-controls', 'mobile-parameter-picker', 'mobile-control-slider', 'mobile-controls-status',
        'mobile-slider-panel', 'mobile-control-value', 'trading-plan-form', 'mobile-step-down', 'mobile-step-up', 'mobile-value-edit', 'partial-fill-action'].forEach(id => { ids[id] = new Element(); });
    ids['mobile-parameter-picker'].parentElement = new Element();
    const doc = { getElementById: id => ids[id], createElement: () => new Element(), querySelector: () => null, addEventListener: (event, cb) => { if (event === 'DOMContentLoaded') cb(); } };
    h.context.window = Object.assign(new EventTarget(), h.context.window);
    const clock = fakeClock(h.context);
    Object.assign(h.context, { document: doc, Event, App: h.App });
    h.context.window.App = h.App;
    h.App.setTradingMode = mode => {
        Object.assign(h.State, { tradingMode: mode, buyOnlyMode: mode === 'buy-only', sellOnlyMode: mode === 'sell-only' });
        h.App.calculatePlan();
        h.context.window.dispatchEvent(new Event('orderskew:mode'));
    };
    h.context.window.OrderSkewModules.attachCalculatorMethods(h.App, h.els);
    h.context.window.OrderSkewModules.attachPartialFillMethods(h.App, h.els);
    h.calculate();
    ['main.slider-model.js', 'main.slider-detents.js', 'main.mobile-value-editor.js', 'main.mobile-dial.js', 'main.mobile-controls.js'].forEach(file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), h.context));
    const picker = ids['mobile-parameter-picker'], slider = ids['mobile-control-slider'];
    picker.children.forEach(button => { ids[button.id] = button; });
    const buttons = Object.fromEntries(picker.children.map(button => [button.id.replace('mobile-parameter-', ''), button]));
    const loadDesktop = () => {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'main.desktop-sliders.js'), 'utf8'), h.context);
        return id => ids[id].sibling;
    };
    h.positionFor = value => {
        if (slider.getAttribute('data-scale') !== 'log') return value;
        const min = Number(slider.getAttribute('data-value-min')), max = Number(slider.getAttribute('data-value-max'));
        const clamped = Math.min(max, Math.max(min, value));
        return Math.round(Number(slider.max) * Math.log(clamped / min) / Math.log(max / min));
    };
    const edit = ids['mobile-value-edit'], editor = edit.children[0];
    const press = (target, key) => { const event = Object.assign(new Event('keydown', { cancelable: true }), { key }); target.dispatchEvent(event); return event; };
    return { ...h, ...clock, loadDesktop, edit, editor,
        press,
        openEditor() { edit.dispatchEvent(new Event('dblclick')); },
        typeExact(text, key = 'Enter') { editor.value = text; press(editor, key); },
        tap(time, x = 10, y = 10) { edit.dispatchEvent(Object.defineProperties(new Event('pointerup'), { timeStamp: { value: time }, clientX: { value: x }, clientY: { value: y } })); }, ids, slider, picker, buttons, captures,
        select(name) { buttons[name].dispatchEvent(new Event('click')); },
        scroll(name) { picker.scrollTop = picker.children.filter(button => !button.hidden).indexOf(buttons[name]) * 44; picker.dispatchEvent(new Event('scroll')); },
        // Slides to a parameter value, converting it to a thumb position on geometric scales.
        slide(value) { slider.value = String(h.positionFor(value)); slider.dispatchEvent(new Event('input')); },
        slidePosition(position) { slider.value = String(position); slider.dispatchEvent(new Event('input')); },
        // Keyboard arrows move the thumb without magnetic capture.
        keySlide(position) {
            slider.dispatchEvent(new Event('keydown'));
            slider.value = String(position);
            slider.dispatchEvent(new Event('input'));
            slider.dispatchEvent(new Event('keyup'));
        },
        isLog: () => slider.getAttribute('data-scale') === 'log',
        valueScale() {
            const log = slider.getAttribute('data-scale') === 'log';
            return log ? { min: Number(slider.getAttribute('data-value-min')), max: Number(slider.getAttribute('data-value-max')), step: Number(slider.step), log, positions: Number(slider.max) }
                : { min: Number(slider.min), max: Number(slider.max), step: Number(slider.step), log, positions: 0 };
        },
        click(direction) { ids[direction > 0 ? 'mobile-step-up' : 'mobile-step-down'].dispatchEvent(Object.assign(new Event('click'), { detail: 0 })); },
        release(pointerId) { captures.get(pointerId)?.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId })); }
    };
}


module.exports = mobileHarness;
