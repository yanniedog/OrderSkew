// Desktop sliders: every numeric setting gets a slider beside its box. Typing in the box stays supported;
// both write through the same input events, so validation and calculation are unchanged.
{
    const field = id => document.getElementById(id);
    const { sliderScale, sliderAttributes, fromPosition, boundsKey, writeValue } = window.OrderSkewSliderModel;
    const SLIDERS = [
        ['amount', 'starting_capital'], ['amount', 'existing_quantity'],
        ['price', 'current_price'], ['price', 'current_price_sell'], ['basis', 'existing_avg_price'],
        ['orders', 'number_of_rungs_input'], ['range', 'depth_input'], ['low', 'buy_floor'],
        ['high', 'sell_ceiling'], ['fee', 'fee_value'],
    ];
    function sliderLimits(control, value) {
        const bounds = sliderScale(control, value);
        const percentFee = control.name === 'fee' && field('fee_type').value !== 'fixed';
        return percentFee ? { ...bounds, max: Math.min(bounds.max, Math.max(1, Number.isFinite(value) ? value * 2 : 1)) } : bounds;
    }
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
        const value = readValue(source);
        const key = boundsKey(control);
        const outside = control.bounds && Number.isFinite(value) && (value < control.bounds.min || value > control.bounds.max);
        if (!control.bounds || control.key !== key || outside) control.bounds = sliderLimits(control, value);
        control.key = key;
        Object.assign(slider, sliderAttributes(control.bounds, Number.isFinite(value) && source.value.trim() !== '' ? value : control.bounds.min));
        slider.setAttribute('aria-invalid', source.getAttribute('aria-invalid') || 'false');
        slider.setAttribute('aria-valuetext', source.value);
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
