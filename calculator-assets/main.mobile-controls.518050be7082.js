// Mobile shortcuts use the full form events and validation as the source of truth.
{
    const field = id => document.getElementById(id);
    const { NESTED, SELECT_PULSE_MS, MAJOR_PULSE_MS, describe, limits, sliderScale, sliderAttributes, fromPosition, expandedBounds,
        displayValue, pulse, boundsKey, writeValue, boundsLocked, cycleNested, nestedTitle, FEE_PERCENT_HARD_MAX } = window.OrderSkewSliderModel;
    const { captureDetent, detentAt } = window.OrderSkewSliderDetents;
    const { bind: bindValueEditor } = window.OrderSkewValueEditor;
    const Dial = window.OrderSkewDial;
    const SCROLL_PULSE_GAP_MS = 160;
    function bindStepButton(button, step) {
        let timer, activePointer;
        let suppressClick = false;
        const stop = () => { clearTimeout(timer); timer = null; activePointer = undefined; };
        const repeat = () => {
            if (button.getClientRects?.().length === 0 || step() === false) return stop();
            if (activePointer !== undefined) timer = setTimeout(repeat, 100);
        };
        button.addEventListener('pointerdown', event => {
            if (event.button !== 0 || event.isPrimary === false || activePointer !== undefined) return;
            event.preventDefault();
            stop();
            suppressClick = true;
            activePointer = event.pointerId;
            button.focus({ preventScroll: true });
            button.setPointerCapture?.(event.pointerId);
            if (step() !== false && activePointer === event.pointerId) timer = setTimeout(repeat, 350);
        });
        button.addEventListener('click', event => {
            if (event.detail === 0 || !suppressClick) step();
            if (event.detail !== 0) suppressClick = false;
        });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => button.addEventListener(type, event => {
            if (event.pointerId === activePointer) stop();
        }));
        button.addEventListener('contextmenu', event => event.preventDefault());
        window.addEventListener('blur', stop);
        window.addEventListener('pagehide', stop);
        document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
        return stop;
    }
    function readout(selected, value) {
        const label = displayValue(selected, value);
        if (selected.sourceId !== 'fib_level') return label;
        const { currentPrice, depth, tradingMode } = App.resolvePlanSettings();
        if (!(currentPrice > 0)) return label;
        const bounds = App.resolvePriceBounds(currentPrice, depth);
        const end = tradingMode === 'sell-only' ? bounds.sellPriceEnd : bounds.buyPriceEnd;
        return label + ' · ' + Utils.fmtCurrDisplay(end);
    }
    function render(model) {
        const { controls, picker, slider } = model;
        controls.forEach(control => describe(control));
        if (!model.selected || model.selected.button.hidden) {
            model.stops.forEach(stop => stop());
            model.editor?.cancel();
            model.selected = controls.find(control => !control.button.hidden);
            model.bounds = null;
            Dial.center(picker, model.selected.button, false);
        }
        const selected = model.selected, value = describe(selected);
        const key = boundsKey(selected);
        if (model.key && model.key !== key) { model.stops.forEach(stop => stop()); model.editor?.cancel(); }
        if (!model.bounds || model.key !== key || value < model.bounds.min || value > model.bounds.max) {
            model.bounds = sliderScale(selected, value);
            model.landed = null;
        }
        model.key = key;
        Dial.summarize(controls, describe, displayValue);
        Dial.updateCues(picker.parentElement || picker.parent, controls, selected);
        controls.forEach(control => {
            control.button.setAttribute('aria-selected', String(control === selected));
            control.button.tabIndex = control === selected ? 0 : -1;
        });
        Object.assign(slider, sliderAttributes(model.bounds, value));
        slider.setAttribute('data-scale', model.bounds.log ? 'log' : 'linear');
        slider.setAttribute('data-value-min', String(model.bounds.min));
        slider.setAttribute('data-value-max', String(model.bounds.max));
        slider.setAttribute('aria-label', selected.title);
        const label = readout(selected, value);
        slider.setAttribute('aria-valuetext', label);
        slider.setAttribute('aria-invalid', field(selected.sourceId).getAttribute('aria-invalid') || 'false');
        field('mobile-slider-panel').setAttribute('aria-labelledby', selected.button.id);
        field('mobile-control-value').textContent = label;
        const locked = boundsLocked(selected);
        controls.forEach(control => {
            if (!control.button.hidden && boundsLocked(control)) control.summary.textContent += ' locked';
            const rangeSwitch = control.name === 'range' && !(boundsLocked(control) && control.sourceId !== 'depth_input');
            const nestedSwitch = Boolean(NESTED[control.name]);
            const switchable = rangeSwitch || nestedSwitch;
            control.button.dataset.switchable = String(switchable);
            control.button.title = rangeSwitch ? 'Select again to cycle through percentage, fixed prices and Fibonacci range'
                : nestedSwitch ? nestedTitle(control.name) : '';
        });
        slider.disabled = locked;
        ['mobile-step-down', 'mobile-step-up'].forEach(id => { field(id).disabled = locked; });
        field('mobile-slider-panel').dataset.locked = String(locked);
        field('mobile-value-edit').setAttribute('aria-disabled', String(locked));
        field('mobile-controls-status').textContent = locked ? `${selected.title} locked by Buys filled`
            : State.currentPlanData ? 'Live' : 'Check inputs';
        field('mobile-controls').classList.toggle('is-invalid', !State.currentPlanData);
    }
    function setup(panel) {
        const picker = field('mobile-parameter-picker'), slider = field('mobile-control-slider');
        const model = { picker, slider };
        const sync = () => render(model);
        const stops = model.stops = [];
        // Selecting a switchable row again cycles its nested setting (bounds, spacing, fee type).
        const switchNested = () => {
            if (model.selected.name === 'range') {
                const current = field('price_range_mode').value;
                if (current !== 'width' && boundsLocked(model.selected)) return;
                const next = { width: 'floor', floor: 'fibonacci', fibonacci: 'width' }[current];
                field('price_range_' + next)?.click();
                sync();
                return;
            }
            if (cycleNested(model.selected.name)) sync();
        };
        const select = (control, center, scrolled, activated) => {
            if (activated && control === model.selected
                && (control.name === 'range' || NESTED[control.name])) switchNested();
            const changed = model.selected && model.selected !== control;
            stops.forEach(stop => stop());
            model.editor?.cancel();
            model.selected = control;
            model.bounds = null;
            model.landed = null;
            sync();
            if (center) Dial.center(picker, control.button, true);
            // A fast flick passes many rows: only the first and then one pulse per gap are felt.
            if (changed && !(scrolled && Date.now() - (model.pulsedAt || 0) < SCROLL_PULSE_GAP_MS)) {
                pulse(SELECT_PULSE_MS);
                model.pulsedAt = Date.now();
            }
        };
        const controls = model.controls = Dial.build(picker, select);
        model.editor = bindValueEditor({
            wrapper: field('mobile-value-edit'), output: field('mobile-control-value'),
            editable: () => !boundsLocked(model.selected),
            current: () => {
                if (model.selected.name === 'filled') {
                    const currentVal = describe(model.selected);
                    return Number.isFinite(currentVal) ? String(currentVal) : '';
                }
                const text = Utils.stripCommas(field(model.selected.sourceId).value).trim();
                return Number.isFinite(Number(text)) ? text : '';
            },
            start: () => stops.forEach(stop => stop()),
            commit: value => {
                model.landed = null;
                if (model.selected.sourceId === 'fib_level') {
                    value = CONSTANTS.FIB_DEPTHS.indexOf(value);
                    if (value < 0) {
                        sync();
                        field('mobile-controls-status').textContent = 'Choose a level on the slider';
                        return;
                    }
                }
                if (value !== describe(model.selected)) writeValue(model.selected, value);
                sync();
            },
            invalid: () => {
                field('mobile-controls-status').textContent = 'Not a number';
                field('mobile-controls').classList.toggle('is-invalid', true);
                setTimeout(sync, 1600);
            },
        });
        // One pulse each time the thumb lands on a detent; leaving the detent re-arms it.
        const land = detent => {
            if (detent === model.landed) return;
            model.landed = detent;
            if (detent !== null) pulse(MAJOR_PULSE_MS);
        };
        const apply = (value, detent = detentAt(model.selected, model.bounds, value)) => {
            if (boundsLocked(model.selected)) return;
            land(detent);
            if (value === describe(model.selected)) return;
            writeValue(model.selected, value);
        };
        // Pointer drags are captured by nearby detents; keyboard arrows are not, or they would stick in the capture zone.
        slider.addEventListener('input', () => {
            const position = Number(slider.value);
            const detent = model.keyboard ? null : captureDetent(model.selected, model.bounds, position);
            apply(detent ?? fromPosition(model.bounds, position), model.keyboard ? undefined : detent);
        });
        slider.addEventListener('keydown', () => { model.keyboard = true; });
        ['keyup', 'blur'].forEach(type => slider.addEventListener(type, () => { model.keyboard = false; }));
        ['pointerdown', 'touchstart'].forEach(type => slider.addEventListener(type, () => { model.keyboard = false; }));
        const settle = () => {
            const next = expandedBounds(model.selected, describe(model.selected), model.bounds);
            if (!next) return;
            model.bounds = next;
            model.landed = null;
            sync();
        };
        ['change', 'pointerup', 'pointercancel', 'touchend', 'keyup'].forEach(type => slider.addEventListener(type, settle));
        [-1, 1].forEach(direction => stops.push(bindStepButton(field(direction < 0 ? 'mobile-step-down' : 'mobile-step-up'), () => {
            if (boundsLocked(model.selected)) return false;
            const value = describe(model.selected);
            const fine = limits(model.selected, value);
            const percentFee = model.selected.name === 'fee' && field('fee_type').value !== 'fixed';
            const max = percentFee ? FEE_PERCENT_HARD_MAX : model.selected.name === 'orders' ? CONSTANTS.MAX_ORDERS
                : ['filled', 'skew', 'fee'].includes(model.selected.name)
                    || ['depth_input', 'buy_floor', 'fib_level'].includes(model.selected.sourceId) ? fine.max : Infinity;
            const next = Math.min(max, Math.max(fine.min, value + direction * fine.step));
            if (!Number.isFinite(next) || next === value) return false;
            apply(next);
            return next > fine.min && next < max;
        })));
        Dial.bind({ picker, controls, select, current: () => model.selected });
        const calculate = App.calculatePlan;
        App.calculatePlan = (...args) => { calculate(...args); sync(); };
        // The dock is always available: it cannot be collapsed.
        panel.addEventListener('toggle', () => {
            stops.forEach(stop => stop());
            model.editor.cancel();
            if (!panel.open) panel.open = true;
            Dial.center(picker, model.selected.button, false);
        });
        panel.querySelector?.('summary')?.addEventListener('click', event => event.preventDefault());
        sync();
    }
    document.addEventListener('DOMContentLoaded', () => {
        const panel = field('mobile-controls');
        if (panel && window.App) setup(panel);
    });
}
