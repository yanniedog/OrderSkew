// Desktop sliders: every numeric setting gets a slider beside its box. Typing in the box stays supported;
// both write through the same input events, so validation and calculation are unchanged.
{
    const field = id => document.getElementById(id);
    const { sliderScale, sliderAttributes, fromPosition, boundsKey, writeValue, displayValue, boundsLocked } = window.OrderSkewSliderModel;
    const SLIDERS = [
        ['amount', 'starting_capital'], ['amount', 'existing_quantity'],
        ['price', 'current_price'], ['price', 'current_price_sell'], ['basis', 'existing_avg_price'],
        ['orders', 'number_of_rungs_input'], ['filled', 'executed_rungs_input'],
        ['range', 'depth_input'], ['low', 'buy_floor'],
        ['high', 'sell_ceiling'], ['fee', 'fee_value'],
    ];
    const readValue = source => Number(Utils.stripCommas(source.value));
    function build([name, sourceId]) {
        const source = field(sourceId);
        const host = source?.closest('.fee-input-row') || source?.closest('.input-wrap');
        if (!host) return null;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'param-slider';
        slider.id = `slider-${sourceId}`;
        slider.setAttribute('aria-label', source.labels?.[0]?.textContent || sourceId);
        slider.tabIndex = 0;
        host.after(slider);
        return { name, sourceId, slider, source };
    }
    function sync(control) {
        const { slider, source } = control;
        const raw = readValue(source);
        const key = boundsKey(control);
        const outside = control.bounds && Number.isFinite(raw) && (raw < control.bounds.min || raw > control.bounds.max);
        if (!control.bounds || control.key !== key || outside) control.bounds = sliderScale(control, raw);
        control.key = key;
        const blank = source.value.trim() === '';
        const effective = control.name === 'filled' && blank ? control.bounds.max : (Number.isFinite(raw) && !blank ? raw : control.bounds.min);
        Object.assign(slider, sliderAttributes(control.bounds, effective));
        slider.disabled = boundsLocked(control);
        slider.setAttribute('aria-invalid', source.getAttribute('aria-invalid') || 'false');
        slider.setAttribute('aria-valuetext', control.name === 'filled' ? displayValue(control, effective) : source.value);
    }
    function setup() {
        const controls = SLIDERS.map(build).filter(Boolean);
        controls.forEach(control => {
            control.slider.addEventListener('input', () => {
                writeValue(control, fromPosition(control.bounds, Number(control.slider.value)));
                if (control.source.type === 'text') control.source.value = Utils.formatNumberWithCommas(control.source.value);
            });
            control.source.addEventListener('input', () => sync(control));
        });
        const calculate = App.calculatePlan;
        App.calculatePlan = (...args) => { calculate(...args); controls.forEach(sync); };
        controls.forEach(sync);
    }
    document.addEventListener('DOMContentLoaded', () => { if (window.App && field('trading-plan-form')) setup(); });
}
