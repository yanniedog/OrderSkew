// Detents: the soft-step points of a slider scale. One set per scale drives both the haptic pulse and the magnetic snap.
// Log scales (capital, prices) use a 1-2-5 sequence per decade plus both ends; linear scales use ten even divisions
// snapped to the step grid plus both ends; binary options have none.
{
    const { BINARY, MAJOR_DIVISIONS, LOG_POSITIONS, toPosition } = window.OrderSkewSliderModel;
    const CAPTURE_FRACTION = 0.012;
    const SEQUENCE = [1, 2, 5];
    const clean = value => Number(value.toPrecision(12));
    function logDetents({ min, max }) {
        const points = [min];
        for (let exponent = Math.floor(Math.log10(min)); 10 ** exponent <= max; exponent += 1) {
            SEQUENCE.forEach(mantissa => {
                const value = Number(`${mantissa}e${exponent}`);
                if (value > min && value < max) points.push(value);
            });
        }
        return [...points, max];
    }
    function linearDetents({ min, max, step }) {
        const top = clean(min + Math.floor((max - min) / step + 1e-9) * step);
        const points = Array.from({ length: MAJOR_DIVISIONS + 1 }, (_, index) => (
            index === MAJOR_DIVISIONS ? top : clean(min + Math.round(((max - min) * index / MAJOR_DIVISIONS) / step) * step)));
        return points.map(value => Math.min(top, Math.max(min, value)));
    }
    function detents(control, bounds) {
        if (!bounds || BINARY[control.name] || !(bounds.max > bounds.min)) return [];
        const points = bounds.log ? logDetents(bounds) : linearDetents(bounds);
        return [...new Set(points)].sort((a, b) => a - b);
    }
    const slack = bounds => (bounds.log ? CAPTURE_FRACTION * LOG_POSITIONS : CAPTURE_FRACTION * (bounds.max - bounds.min));
    // The detent a slider position is close enough to be captured by, or null.
    function captureDetent(control, bounds, position) {
        let nearest = null, best = Infinity;
        detents(control, bounds).forEach(value => {
            const distance = Math.abs(toPosition(bounds, value) - position);
            if (distance < best) { best = distance; nearest = value; }
        });
        return best <= slack(bounds) + 1e-9 ? nearest : null;
    }
    // The detent a value sits exactly on, or null.
    const detentAt = (control, bounds, value) => detents(control, bounds).find(point => point === value) ?? null;
    window.OrderSkewSliderDetents = { CAPTURE_FRACTION, detents, captureDetent, detentAt };
}
