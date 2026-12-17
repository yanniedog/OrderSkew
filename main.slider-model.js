// Shared slider model: maps plan parameters onto native sliders for the mobile dock and the desktop panel.
// The full-form inputs remain the source of truth; sliders only read and write them.
{
    const field = id => document.getElementById(id);
    // Modes nest under a parent dial row (re-select the parent to cycle). Not standalone dial rows.
    const NESTED = {
        skew: {
            field: 'skew_mode', options: ['standard', 'fibonacci'],
            title: 'Select again to switch between standard and Fibonacci skew',
        },
        fee: {
            field: 'fee_type', options: ['percent', 'fixed'],
            title: 'Select again to switch between percent and fixed fees',
        },
        orders: {
            field: 'spacing_mode', options: ['absolute', 'relative', 'fibonacci'],
            title: 'Select again to cycle through absolute, relative and Fibonacci spacing',
        },
    };
    const MAJOR_DIVISIONS = 10;
    const FEE_PERCENT_START_MAX = 3, FEE_PERCENT_HARD_MAX = 99.99;
    const SELECT_PULSE_MS = 8, MAJOR_PULSE_MS = 4;
    // Open-ended, strictly positive parameters use a geometric scale: equal thumb travel multiplies the value by a fixed factor.
    // Quantity and cost basis keep a linear scale because zero is a valid, common entry for them.
    const LOG_SPAN = 10, LOG_POSITIONS = 500, LOG_DIGITS = 4;
    const LOG_FLOOR_CAPITAL = 0.01, LOG_FLOOR_PRICE = 1e-8;
    const FLOOR_FIELD = 'buy_floor', CEILING_FIELD = 'sell_ceiling', RANGE_FIELD = 'depth_input';
    const PRICE_FIELDS = ['current_price', 'current_price_sell', FLOOR_FIELD, CEILING_FIELD];
    const validOrderCount = () => {
        const raw = Number(Utils.stripCommas(field('number_of_rungs_input')?.value));
        return Number.isInteger(raw) && raw >= 2 && raw <= CONSTANTS.MAX_ORDERS ? raw : null;
    };
    // Buys filled counts against the pinned buy ladder once it is frozen, since Orders then only sets the sell side.
    const frozenBuyOrders = () => (State.tradingMode === 'buy-sell' && State.frozenBuys ? State.frozenBuys.N : null);
    const validBuyOrderCount = () => frozenBuyOrders() ?? validOrderCount();
    const buyOrderCount = () => validBuyOrderCount() ?? 2;
    // Whether the plan has fewer buy fills than orders: the buy ladder is then pinned and its lowest order cannot move.
    function partialFillActive() {
        if (State.tradingMode === 'sell-only') return false;
        const raw = field('executed_rungs_input')?.value.trim() ?? '';
        const total = validBuyOrderCount(), filled = Number(Utils.stripCommas(raw));
        return raw !== '' && total !== null && Number.isInteger(filled) && filled >= 1 && filled < total;
    }
    // The range dial row is one slider: a percentage range, or the lowest (or, selling only, highest) order price.
    function boundsLocked(control) {
        if (frozenBuyOrders() !== null && control.sourceId === 'starting_capital') return true;
        return partialFillActive() && [RANGE_FIELD, FLOOR_FIELD, 'fib_level'].includes(control.sourceId);
    }
    function rangeSource(sell, fixed) {
        if (field('price_range_mode').value === 'fibonacci') {
            return { sourceId: 'fib_level', title: sell ? 'Fib rise' : 'Fib drop' };
        }
        if (!fixed) return { sourceId: RANGE_FIELD, title: 'Range' };
        return sell ? { sourceId: CEILING_FIELD, title: 'Highest order' } : { sourceId: FLOOR_FIELD, title: 'Lowest order' };
    }
    function describe(control) {
        const sell = State.tradingMode === 'sell-only';
        const fixed = field('price_range_mode').value === 'floor';
        if (control.name === 'amount') {
            control.sourceId = sell ? 'existing_quantity' : 'starting_capital';
            control.title = sell ? 'Quantity' : 'Capital';
        }
        if (control.name === 'price') control.sourceId = sell ? 'current_price_sell' : 'current_price';
        if (control.name === 'range') Object.assign(control, rangeSource(sell, fixed));
        control.button.hidden = (control.name === 'high' && !(fixed && State.tradingMode === 'buy-sell'))
            || (control.name === 'basis' && !sell)
            || (control.name === 'filled' && sell);
        if (control.sourceId === 'fib_level') return CONSTANTS.FIB_DEPTHS.indexOf(Number(field('fib_level').value));
        if (control.name === 'filled') {
            const raw = field(control.sourceId)?.value.trim() ?? '';
            return raw === '' ? buyOrderCount() : Number(Utils.stripCommas(raw));
        }
        return Number(Utils.stripCommas(field(control.sourceId).value));
    }
    function anchorValue(control, value) {
        const raw = Number(Utils.stripCommas(field(State.tradingMode === 'sell-only' ? 'current_price_sell' : 'current_price').value));
        const reference = Number.isFinite(raw) && raw > 0 ? raw : 1;
        const usable = Number.isFinite(value) && value > 0
            && (control.sourceId !== FLOOR_FIELD || value < reference)
            && (control.sourceId !== CEILING_FIELD || value > reference);
        if (usable) return value;
        if (control.sourceId === 'existing_quantity') return 100 / reference;
        if ([FLOOR_FIELD, CEILING_FIELD].includes(control.sourceId)) return reference;
        if (control.name === 'price') return 1;
        return 100;
    }
    function feePercentMax(value) {
        if (!(value > FEE_PERCENT_START_MAX)) return FEE_PERCENT_START_MAX;
        return Math.min(FEE_PERCENT_HARD_MAX, Number((value * 2).toPrecision(12)));
    }
    function limits(control, value) {
        if (control.sourceId === 'fib_level') return { min: 0, max: CONSTANTS.FIB_DEPTHS.length - 1, step: 1 };
        if (control.name === 'orders') return { min: 2, max: Math.max(50, validOrderCount() || 0), step: 1 };
        if (control.name === 'filled') return { min: 1, max: buyOrderCount(), step: 1 };
        if (control.sourceId === RANGE_FIELD) return { min: 0.1, max: 99, step: 0.1 };
        if (control.name === 'skew') return { min: 0, max: 100, step: 1 };
        if (control.name === 'fee') {
            return field('fee_type').value === 'fixed'
                ? { min: 0, max: Math.max(1000, (value || 0) * 2), step: 0.01 }
                : { min: 0, max: feePercentMax(value), step: 0.01 };
        }
        const anchor = anchorValue(control, value);
        const step = Number((10 ** (Math.floor(Math.log10(anchor)) - 2)).toPrecision(12));
        let min = control.sourceId === 'existing_quantity' || control.name === 'basis' ? 0 : step;
        let max = Number((anchor * 2).toPrecision(12));
        const price = Number(Utils.stripCommas(field('current_price').value));
        if (control.sourceId === FLOOR_FIELD && price > step) max = price - step;
        if (control.sourceId === CEILING_FIELD) {
            const reference = Number(Utils.stripCommas(field(State.tradingMode === 'sell-only' ? 'current_price_sell' : 'current_price').value));
            min = Number((reference + step).toPrecision(12));
            max = Math.max(max, reference * 2);
        }
        return { min, max, step };
    }
    function isLog(control) {
        return control.name === 'amount' ? control.sourceId === 'starting_capital' : PRICE_FIELDS.includes(control.sourceId);
    }
    const roundLog = value => Number(value.toPrecision(LOG_DIGITS));
    // Slider scale: multiplicative bounds about the value for log parameters, otherwise the linear limits.
    function sliderScale(control, value) {
        const linear = limits(control, value);
        if (!isLog(control)) return linear;
        const anchor = anchorValue(control, value);
        let min = Math.max(control.name === 'amount' ? LOG_FLOOR_CAPITAL : LOG_FLOOR_PRICE, roundLog(anchor / LOG_SPAN));
        let max = roundLog(anchor * LOG_SPAN);
        if (control.sourceId === FLOOR_FIELD) max = Math.min(max, linear.max);
        if (control.sourceId === CEILING_FIELD) min = Math.max(min, linear.min);
        return max > min ? { min, max, step: linear.step, log: true } : linear;
    }
    function toPosition(bounds, value) {
        if (!bounds.log) return value;
        if (!(value > bounds.min)) return 0;
        if (value >= bounds.max) return LOG_POSITIONS;
        return Math.round(LOG_POSITIONS * Math.log(value / bounds.min) / Math.log(bounds.max / bounds.min));
    }
    function fromPosition(bounds, position) {
        if (!bounds.log) return position;
        if (!(position > 0)) return bounds.min;
        if (position >= LOG_POSITIONS) return bounds.max;
        const value = roundLog(bounds.min * (bounds.max / bounds.min) ** (position / LOG_POSITIONS));
        return Math.min(bounds.max, Math.max(bounds.min, value));
    }
    function sliderAttributes(bounds, value) {
        if (!bounds.log) return { min: bounds.min, max: bounds.max, step: bounds.step, value: String(value) };
        return { min: 0, max: LOG_POSITIONS, step: 1, value: String(toPosition(bounds, value)) };
    }
    // Wider scale for a value pinned at a soft end of the slider; null when mid-range or at a true bound.
    function expandedBounds(control, value, bounds) {
        if (!bounds || !Number.isFinite(value)) return null;
        const log = Boolean(bounds.log);
        if (log && !(value > 0)) return null;
        const next = sliderScale(control, value);
        const top = log ? bounds.max : bounds.min + Math.floor((bounds.max - bounds.min) / bounds.step + 1e-9) * bounds.step;
        const tolerance = log ? 0 : bounds.step / 2;
        const atMax = value >= top - tolerance && next.max > bounds.max;
        const atMin = value <= bounds.min + tolerance && next.min < bounds.min;
        return atMax || atMin ? next : null;
    }
    function nestedValue(name) {
        const cfg = NESTED[name];
        return cfg ? field(cfg.field)?.value : null;
    }
    function cycleNested(name) {
        const cfg = NESTED[name];
        if (!cfg) return false;
        const next = (cfg.options.indexOf(nestedValue(name)) + 1) % cfg.options.length;
        if (name === 'skew') {
            const source = field(cfg.field);
            source.value = cfg.options[next];
            source.dispatchEvent(new Event('change', { bubbles: true }));
        } else field(`${cfg.field}_${cfg.options[next]}`)?.click();
        return true;
    }
    function nestedTitle(name) {
        return NESTED[name]?.title || '';
    }
    function displayValue(control, value) {
        if (control.name === 'filled') {
            const total = validBuyOrderCount();
            if (!total) return field(control.sourceId)?.value.trim() === '' ? 'All' : 'Check input';
            if (!Number.isInteger(value) || value < 1 || value > total) return 'Check input';
            return value >= total ? `All ${total}` : `${value} of ${total}`;
        }
        if (!Number.isFinite(value) || field(control.sourceId).value.trim() === '') return 'Check input';
        const text = Number(value.toPrecision(8)).toLocaleString(undefined, { maximumSignificantDigits: 8 });
        if (control.name === 'orders') {
            const spacing = nestedValue('orders') || 'absolute';
            return `${text} · ${spacing === 'fibonacci' ? (value >= 100 ? 'Fib' : 'Fibonacci') : spacing}`;
        }
        if (control.sourceId === 'fib_level') return `${CONSTANTS.FIB_DEPTHS[value]}%`;
        if (control.name === 'skew' && nestedValue('skew') === 'fibonacci') return `${text} · Fib`;
        if (control.sourceId === RANGE_FIELD) return `${text}%`;
        if (control.name === 'fee') return field('fee_type').value === 'fixed' ? `$${text}` : `${text}%`;
        const money = ['amount', 'price', 'basis'].includes(control.name) || [FLOOR_FIELD, CEILING_FIELD].includes(control.sourceId);
        return money && control.sourceId !== 'existing_quantity' ? `$${text}` : text;
    }
    function pulse(milliseconds) {
        if (typeof navigator === 'undefined' || !navigator.vibrate) return;
        try { navigator.vibrate(milliseconds); } catch { /* Unsupported or blocked by the device. */ }
    }
    function boundsKey(control, value) {
        const usesReference = [FLOOR_FIELD, CEILING_FIELD, 'existing_quantity'].includes(control.sourceId);
        const references = usesReference ? ['current_price', 'current_price_sell']
            .map(id => Number(Utils.stripCommas(field(id).value))).join(':')
            : control.name === 'filled' ? String(buyOrderCount()) : '';
        return `${control.sourceId}:${State.tradingMode}:${field('price_range_mode').value}:${field('fee_type').value}:${field('spacing_mode').value}:${nestedValue('skew')}:${references}`;
    }
    function writeValue(control, value) {
        if (boundsLocked(control)) return;
        const source = field(control.sourceId);
        if (control.name === 'filled') {
            const total = buyOrderCount(), next = Math.round(value);
            source.value = next >= total ? '' : String(Math.max(1, next));
            source.dispatchEvent(new Event('input', { bubbles: true }));
            return;
        }
        source.value = control.sourceId === 'fib_level' ? String(CONSTANTS.FIB_DEPTHS[value]) : String(Number(value.toPrecision(12)));
        source.dispatchEvent(new Event('input', { bubbles: true }));
    }
    window.OrderSkewSliderModel = {
        FEE_PERCENT_HARD_MAX, NESTED, MAJOR_DIVISIONS, LOG_POSITIONS, SELECT_PULSE_MS, MAJOR_PULSE_MS,
        describe, limits, sliderScale, boundsLocked, partialFillActive, sliderAttributes, toPosition, fromPosition,
        expandedBounds, displayValue, pulse, boundsKey, writeValue, cycleNested, nestedTitle, nestedValue,
    };
}
