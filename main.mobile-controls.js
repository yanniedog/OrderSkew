// Mobile shortcuts use the full form events and validation as the source of truth.
{
    const field = id => document.getElementById(id);
    const { BINARY, BINARY_OPTION_IDS, SELECT_PULSE_MS, MAJOR_PULSE_MS, describe, limits, sliderScale, sliderAttributes, fromPosition, expandedBounds,
        displayValue, pulse, boundsKey, writeValue, FEE_PERCENT_HARD_MAX } = window.OrderSkewSliderModel;
    const { captureDetent, detentAt } = window.OrderSkewSliderDetents;
    const { bind: bindValueEditor } = window.OrderSkewValueEditor;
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
    function buildPicker(picker, select) {
        return [['amount', 'Capital', 'starting_capital'], ['price', 'Starting price', 'current_price'],
            ['orders', 'Orders', 'number_of_rungs_input'], ['range', 'Range', 'depth_input'],
            ['skew', 'Skew', 'skew_value'], ['fee', 'Fee', 'fee_value'],
            ['bounds', 'Bounds', 'price_range_mode'], ['spacing', 'Spacing', 'spacing_mode'], ['feetype', 'Fee type', 'fee_type'],
            ['basis', 'Cost basis', 'existing_avg_price'],
            ['low', 'Buy low', 'buy_floor'], ['high', 'Sell high', 'sell_ceiling']]
            .map(([name, title, sourceId]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.id = `mobile-parameter-${name}`;
                button.setAttribute('role', 'tab');
                button.setAttribute('aria-controls', 'mobile-slider-panel');
                picker.append(button);
                const control = { name, title, sourceId, button };
                button.addEventListener('click', () => select(control, true));
                return control;
            });
    }
    function bindPicker(picker, controls, select, current) {
        picker.addEventListener('scroll', () => {
            const center = picker.getBoundingClientRect().top + picker.clientHeight / 2;
            const visible = controls.filter(control => !control.button.hidden);
            const nearest = visible.reduce((best, control) => {
                const distance = button => Math.abs(button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2 - center);
                return distance(control.button) < distance(best.button) ? control : best;
            });
            if (nearest !== current()) select(nearest, false);
        });
        picker.addEventListener('keydown', event => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const visible = controls.filter(control => !control.button.hidden);
            const index = visible.indexOf(current());
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
                : Math.min(visible.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)));
            select(visible[next], true);
            visible[next].button.focus({ preventScroll: true });
        });
    }
    function render(model) {
        const { controls, picker, slider } = model;
        controls.forEach(describe);
        if (!model.selected || model.selected.button.hidden) {
            model.stops.forEach(stop => stop());
            model.editor?.cancel();
            model.selected = controls.find(control => !control.button.hidden);
            model.bounds = null;
            model.selected.button.scrollIntoView?.({ block: 'center', inline: 'nearest' });
        }
        const selected = model.selected, value = describe(selected);
        const key = boundsKey(selected);
        if (model.key && model.key !== key) { model.stops.forEach(stop => stop()); model.editor?.cancel(); }
        if (!model.bounds || model.key !== key || value < model.bounds.min || value > model.bounds.max) {
            model.bounds = sliderScale(selected, value);
            model.landed = null;
        }
        model.key = key;
        controls.forEach(control => {
            control.button.setAttribute('aria-selected', String(control === selected));
            control.button.tabIndex = control === selected ? 0 : -1;
        });
        Object.assign(slider, sliderAttributes(model.bounds, value));
        slider.setAttribute('data-scale', model.bounds.log ? 'log' : 'linear');
        slider.setAttribute('data-value-min', String(model.bounds.min));
        slider.setAttribute('data-value-max', String(model.bounds.max));
        slider.setAttribute('aria-label', selected.title);
        slider.setAttribute('aria-valuetext', displayValue(selected, value));
        slider.setAttribute('aria-invalid', field(selected.sourceId).getAttribute('aria-invalid') || 'false');
        field('mobile-slider-panel').setAttribute('aria-labelledby', selected.button.id);
        field('mobile-control-value').textContent = displayValue(selected, value);
        field('mobile-value-edit').setAttribute('aria-disabled', String(Boolean(BINARY[selected.name])));
        field('mobile-controls-status').textContent = State.currentPlanData ? 'Live' : 'Check inputs';
        field('mobile-controls').classList.toggle('is-invalid', !State.currentPlanData);
    }
    function setup(panel) {
        const picker = field('mobile-parameter-picker'), slider = field('mobile-control-slider');
        const model = { picker, slider };
        const sync = () => render(model);
        const stops = model.stops = [];
        const select = (control, center) => {
            const changed = model.selected && model.selected !== control;
            stops.forEach(stop => stop());
            model.editor?.cancel();
            model.selected = control;
            model.bounds = null;
            model.landed = null;
            sync();
            if (center) control.button.scrollIntoView?.({ block: 'center', inline: 'nearest' });
            if (changed) pulse(SELECT_PULSE_MS);
        };
        const controls = model.controls = buildPicker(picker, select);
        model.editor = bindValueEditor({
            wrapper: field('mobile-value-edit'), output: field('mobile-control-value'),
            editable: () => !BINARY[model.selected.name],
            current: () => { const text = Utils.stripCommas(field(model.selected.sourceId).value).trim(); return Number.isFinite(Number(text)) ? text : ''; },
            start: () => stops.forEach(stop => stop()),
            commit: value => {
                model.landed = null;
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
            land(detent);
            if (!BINARY[model.selected.name] && value === describe(model.selected)) return;
            writeValue(model.selected, value);
            if (BINARY[model.selected.name]) sync();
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
            const value = describe(model.selected);
            const fine = limits(model.selected, value);
            const percentFee = model.selected.name === 'fee' && field('fee_type').value !== 'fixed';
            const max = percentFee ? FEE_PERCENT_HARD_MAX
                : ['orders', 'range', 'skew', 'fee', 'low', ...Object.keys(BINARY)].includes(model.selected.name) ? fine.max : Infinity;
            const next = Math.min(max, Math.max(fine.min, value + direction * fine.step));
            if (!Number.isFinite(next) || next === value) return false;
            apply(next);
            return next > fine.min && next < max;
        })));
        bindPicker(picker, controls, select, () => model.selected);
        const calculate = App.calculatePlan;
        App.calculatePlan = (...args) => { calculate(...args); sync(); };
        // The dock is always available: it cannot be collapsed.
        panel.addEventListener('toggle', () => {
            stops.forEach(stop => stop());
            model.editor.cancel();
            if (!panel.open) panel.open = true;
            model.selected.button.scrollIntoView?.({ block: 'center', inline: 'nearest' });
        });
        panel.querySelector?.('summary')?.addEventListener('click', event => event.preventDefault());
        sync();
    }
    document.addEventListener('DOMContentLoaded', () => {
        const panel = field('mobile-controls');
        if (panel && window.App) setup(panel);
    });
}
