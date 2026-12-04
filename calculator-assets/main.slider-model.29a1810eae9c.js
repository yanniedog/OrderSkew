// Shared slider model: maps plan parameters onto native sliders for the mobile dock and the desktop panel.
// The full-form inputs remain the source of truth; sliders only read and write them.
{
    const field = id => document.getElementById(id);
    const BINARY = {
        bounds: ['width', 'floor'],
        spacing: ['absolute', 'relative'],
        feetype: ['percent', 'fixed'],
    };
    const MAJOR_DIVISIONS = 10;
    const SELECT_PULSE_MS = 8, MAJOR_PULSE_MS = 4;
    const BINARY_OPTION_IDS = {
        bounds: ['price_range_width', 'price_range_floor'],
        spacing: ['spacing_mode_absolute', 'spacing_mode_relative'],
        feetype: ['fee_type_percent', 'fee_type_fixed'],
    };
    function describe(control) {
        const sell = State.tradingMode === 'sell-only';
        const fixed = field('price_range_mode').value === 'floor';
        if (control.name === 'amount') {
            control.sourceId = sell ? 'existing_quantity' : 'starting_capital';
            control.title = sell ? 'Quantity' : 'Capital';
        }
        if (control.name === 'price') control.sourceId = sell ? 'current_price_sell' : 'current_price';
        control.button.hidden = (control.name === 'range' && fixed)
            || (control.name === 'low' && (!fixed || sell))
            || (control.name === 'high' && (!fixed || State.tradingMode === 'buy-only'))
            || (control.name === 'basis' && !sell);
        control.button.textContent = control.title;
        if (BINARY[control.name]) return field(control.sourceId).value === BINARY[control.name][1] ? 1 : 0;
        return Number(Utils.stripCommas(field(control.sourceId).value));
    }
    function anchorValue(control, value) {
        const raw = Number(Utils.stripCommas(field(State.tradingMode === 'sell-only' ? 'current_price_sell' : 'current_price').value));
        const reference = Number.isFinite(raw) && raw > 0 ? raw : 1;
        const usable = Number.isFinite(value) && value > 0
            && (control.name !== 'low' || value < reference)
            && (control.name !== 'high' || value > reference);
        if (usable) return value;
        if (control.sourceId === 'existing_quantity') return 100 / reference;
        if (['low', 'high'].includes(control.name)) return reference;
        if (control.name === 'price') return 1;
        return 100;
    }
    function limits(control, value) {
        if (control.name === 'orders') return { min: 2, max: 50, step: 1 };
        if (control.name === 'range') return { min: 0.1, max: 99, step: 0.1 };
        if (control.name === 'skew') return { min: 0, max: 100, step: 1 };
        if (BINARY[control.name]) return { min: 0, max: 1, step: 1 };
        if (control.name === 'fee') {
            return field('fee_type').value === 'fixed'
                ? { min: 0, max: Math.max(1000, (value || 0) * 2), step: 0.01 }
                : { min: 0, max: 99.99, step: 0.01 };
        }
        const anchor = anchorValue(control, value);
        const step = Number((10 ** (Math.floor(Math.log10(anchor)) - 2)).toPrecision(12));
        let min = control.sourceId === 'existing_quantity' || control.name === 'basis' ? 0 : step;
        let max = Number((anchor * 2).toPrecision(12));
        const price = Number(Utils.stripCommas(field('current_price').value));
        if (control.name === 'low' && price > step) max = price - step;
        if (control.name === 'high') {
            const reference = Number(Utils.stripCommas(field(State.tradingMode === 'sell-only' ? 'current_price_sell' : 'current_price').value));
            min = Number((reference + step).toPrecision(12));
            max = Math.max(max, reference * 2);
        }
        return { min, max, step };
    }
    // Wider scale for a value pinned at a soft end of the slider; null when mid-range or at a true bound.
    function expandedBounds(control, value, bounds) {
        if (!bounds || !Number.isFinite(value) || BINARY[control.name]) return null;
        const next = limits(control, value);
        const top = bounds.min + Math.floor((bounds.max - bounds.min) / bounds.step + 1e-9) * bounds.step;
        const atMax = value >= top - bounds.step / 2 && next.max > bounds.max;
        const atMin = value <= bounds.min + bounds.step / 2 && next.min < bounds.min;
        return atMax || atMin ? next : null;
    }
    function displayValue(control, value) {
        if (!Number.isFinite(value) || field(control.sourceId).value.trim() === '') return 'Check input';
        const text = Number(value.toPrecision(8)).toLocaleString(undefined, { maximumSignificantDigits: 8 });
        if (BINARY[control.name]) return value >= 1 ? BINARY[control.name][1] : BINARY[control.name][0];
        if (control.name === 'range') return `${text}%`;
        if (control.name === 'fee') return field('fee_type').value === 'fixed' ? `$${text}` : `${text}%`;
        return ['amount', 'price', 'low', 'high', 'basis'].includes(control.name) && control.sourceId !== 'existing_quantity' ? `$${text}` : text;
    }
    function pulse(milliseconds) {
        if (typeof navigator === 'undefined' || !navigator.vibrate) return;
        try { navigator.vibrate(milliseconds); } catch { /* Unsupported or blocked by the device. */ }
    }
    function majorZone(value, bounds, divisions) {
        const span = bounds.max - bounds.min;
        if (!(span > 0)) return 0;
        return Math.floor(((value - bounds.min) / span) * divisions + 1e-9);
    }
    function crossesMajorInterval(from, to, bounds, name) {
        const divisions = BINARY[name] ? 1 : MAJOR_DIVISIONS;
        return majorZone(from, bounds, divisions) !== majorZone(to, bounds, divisions);
    }
    function boundsKey(control, value) {
        const usesReference = ['low', 'high'].includes(control.name) || control.sourceId === 'existing_quantity';
        const references = usesReference ? ['current_price', 'current_price_sell']
            .map(id => Number(Utils.stripCommas(field(id).value))).join(':') : '';
        return `${control.sourceId}:${State.tradingMode}:${field('price_range_mode').value}:${field('fee_type').value}:${field('spacing_mode').value}:${references}`;
    }
    function writeValue(control, value) {
        if (BINARY[control.name]) {
            const button = field(BINARY_OPTION_IDS[control.name][value >= 1 ? 1 : 0]);
            if (button) button.click();
            return;
        }
        const source = field(control.sourceId);
        source.value = String(Number(value.toPrecision(12)));
        source.dispatchEvent(new Event('input', { bubbles: true }));
    }
    window.OrderSkewSliderModel = {
        BINARY, BINARY_OPTION_IDS, MAJOR_DIVISIONS, SELECT_PULSE_MS, MAJOR_PULSE_MS,
        describe, limits, expandedBounds, displayValue, pulse, crossesMajorInterval, boundsKey, writeValue,
    };
}
