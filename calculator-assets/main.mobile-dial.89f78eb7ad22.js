// The vertical parameter dial: a snap-scrolling list of plan parameters, each row showing its live value.
// It only selects which parameter the horizontal slider edits; the model and form stay the source of truth.
{
    // Most important first. The range row is one slider that switches between the percentage range and the lowest
    // (selling only: highest) order; Highest order is its own row only when buying and selling at fixed prices.
    const PARAMETERS = [['amount', 'Capital', 'starting_capital'], ['price', 'First order', 'current_price'],
        ['basis', 'Cost basis', 'existing_avg_price'], ['range', 'Range', 'depth_input'], ['high', 'Highest order', 'sell_ceiling'],
        ['orders', 'Orders', 'number_of_rungs_input'], ['skew', 'Skew', 'skew_value'], ['filled', 'Buys filled', 'executed_rungs_input'],
        ['fee', 'Fee', 'fee_value'], ['spacing', 'Spacing', 'spacing_mode'], ['feetype', 'Fee type', 'fee_type']];
    const PAGE_ROWS = 3, PROGRAMMATIC_SCROLL_MS = 450;
    const TOUCHED_KEY = () => `${typeof CONSTANTS === 'undefined' ? 'orderskew_' : CONSTANTS.STORAGE_PREFIX}dial_touched`;
    const visibleRows = controls => controls.filter(control => !control.button.hidden);
    function build(picker, select) {
        return PARAMETERS.map(([name, title, sourceId]) => {
            const button = document.createElement('button');
            const label = document.createElement('span'), summary = document.createElement('span');
            label.className = 'dial-label';
            summary.className = 'dial-value';
            button.type = 'button';
            button.id = `mobile-parameter-${name}`;
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', 'mobile-slider-panel');
            button.append(label);
            button.append(summary);
            picker.append(button);
            const control = { name, title, sourceId, button, label, summary };
            button.addEventListener('click', () => select(control, true, false, true));
            return control;
        });
    }
    // Centres a row; smooth scrolling is announced so mid-flight scroll events do not select the rows it passes.
    function center(picker, button, smooth) {
        const animate = smooth && window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches;
        if (animate) picker.guardUntil = Date.now() + PROGRAMMATIC_SCROLL_MS;
        button.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: animate ? 'smooth' : 'auto' });
    }
    function nearestRow(picker, controls) {
        const middle = picker.getBoundingClientRect().top + picker.clientHeight / 2;
        const distance = button => {
            const box = button.getBoundingClientRect();
            return Math.abs(box.top + box.height / 2 - middle);
        };
        return visibleRows(controls).reduce((best, control) => (distance(control.button) < distance(best.button) ? control : best));
    }
    // Chevrons only point where more rows exist; they stop nudging once the dial has been used.
    function updateCues(wrap, controls, selected) {
        if (!wrap) return;
        const rows = visibleRows(controls), index = rows.indexOf(selected);
        wrap.dataset.up = String(index > 0);
        wrap.dataset.down = String(index >= 0 && index < rows.length - 1);
    }
    function summarize(controls, describe, displayValue) {
        controls.forEach(control => {
            control.label.textContent = control.title;
            if (!control.button.hidden) control.summary.textContent = displayValue(control, describe(control));
            control.button.dataset.switchable = String(control.name === 'range');
        });
    }
    function bind({ picker, controls, select, current }) {
        const wrap = picker.parentElement || picker.parent || null;
        let settle = null;
        const touch = () => {
            if (!wrap || wrap.classList.contains('is-touched')) return;
            wrap.classList.toggle('is-touched', true);
            try { localStorage.setItem(TOUCHED_KEY(), '1'); } catch { /* Storage can be blocked. */ }
        };
        try { if (wrap && localStorage.getItem(TOUCHED_KEY())) wrap.classList.toggle('is-touched', true); } catch { /* Blocked. */ }
        const follow = () => {
            clearTimeout(settle);
            const wait = (picker.guardUntil || 0) - Date.now();
            if (wait > 0) { settle = setTimeout(follow, wait + 30); return; }
            const nearest = nearestRow(picker, controls);
            if (nearest !== current()) select(nearest, false, true);
        };
        picker.addEventListener('scroll', follow);
        ['pointerdown', 'wheel', 'touchstart'].forEach(type => picker.addEventListener(type, touch, { passive: true }));
        picker.addEventListener('keydown', event => {
            const jumps = { ArrowUp: -1, ArrowDown: 1, PageUp: -PAGE_ROWS, PageDown: PAGE_ROWS };
            if (!(event.key in jumps) && !['Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            touch();
            const rows = visibleRows(controls), index = rows.indexOf(current());
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
                : Math.min(rows.length - 1, Math.max(0, index + jumps[event.key]));
            select(rows[next], true);
            rows[next].button.focus({ preventScroll: true });
        });
        return { touch };
    }
    window.OrderSkewDial = { PARAMETERS, build, bind, center, updateCues, summarize };
}
