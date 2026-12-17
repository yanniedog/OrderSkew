/* Verified release cache recovery 2026-09-12: replace immutable URLs previously cached as HTML. */
// Keep each settings group's caption and pressed states aligned with current values.
document.addEventListener('DOMContentLoaded', () => {
    const field = id => document.getElementById(id);
    const value = id => field(id)?.value;
    const write = (id, text) => { if (field(id)) field(id).textContent = text; };
    const updateSummaries = () => {
        const fib = value('price_range_mode') === 'fibonacci';
        const range = fib ? `Fibonacci ${value('fib_level')}%` : value('price_range_mode') === 'floor' ? 'Fixed prices' : 'Percentage';
        if (fib) {
            const settings = App.resolvePlanSettings();
            const bounds = App.resolvePriceBounds(settings.currentPrice, settings.depth);
            const sell = settings.tradingMode === 'sell-only';
            write('fib-level-label', sell ? 'Rise from first order' : settings.tradingMode === 'buy-only'
                ? 'Drop from first order' : 'Drop and rise from first order');
            const ends = [];
            if (!sell) ends.push('Lowest order ' + Utils.fmtCurrDisplay(bounds.buyPriceEnd));
            if (settings.tradingMode !== 'buy-only') ends.push('Highest order ' + Utils.fmtCurrDisplay(bounds.sellPriceEnd));
            write('fib-bounds', settings.currentPrice > 0 ? ends.join(' · ') : 'Enter a first price.');
        }
        const spacing = { absolute: 'equal price steps', relative: 'equal % steps', fibonacci: 'Fibonacci levels' }[value('spacing_mode')];
        const hint = field('fib-hint');
        if (hint) {
            hint.hidden = value('spacing_mode') !== 'fibonacci';
            hint.textContent = fib ? 'Orders follow levels from the first price. Extra orders split the widest gaps at the golden ratio.'
                : '7 orders use 0%, 23.6%, 38.2%, 50%, 61.8%, 78.6% and 100% of the range. Extra orders halve the widest gaps.';
        }
        write('range-settings-summary', fib && value('spacing_mode') === 'fibonacci' ? range : `${range} · ${spacing}`);
        const skew = Number(value('skew_value'));
        const fibSkew = value('skew_mode') === 'fibonacci';
        if (field('fib-skew-hint')) field('fib-skew-hint').hidden = !fibSkew;
        write('allocation-settings-summary', fibSkew ? `Fibonacci skew · ${skew}%`
            : skew === 0 ? 'Equal amounts per order' : `${Utils.getSkewLabel(skew)} weighting`);
        const rawFee = value('fee_value');
        const fee = Number(rawFee);
        const percent = value('fee_type') === 'percent';
        const validFee = rawFee?.trim() && Number.isFinite(fee) && fee >= 0 && (!percent || fee < 100);
        const feeLabel = percent ? `${fee}%` : Utils.fmtCurrDisplay(fee);
        const settlement = value('fee_settlement') === 'external' ? 'paid separately' : 'deducted from orders';
        write('fee-settings-summary', !validFee ? 'Check the fee below' : fee === 0 ? 'No trading fees' : `${feeLabel} · ${settlement}`);
        document.querySelectorAll('.range-type-btn, .spacing-mode-btn, .fee-type-btn, .chart-toggle-btn')
            .forEach(button => button.setAttribute('aria-pressed', String(button.classList.contains('active'))));
    };
    const calculate = App.calculatePlan;
    App.calculatePlan = (...args) => {
        calculate(...args);
        updateSummaries();
    };
    const viewSettings = [...document.querySelectorAll('.view-settings')];
    document.addEventListener('click', event => {
        viewSettings.forEach(panel => { if (!panel.contains(event.target)) panel.open = false; });
        if (event.target.closest('.chart-toggle-btn')) updateSummaries();
    });
    viewSettings.forEach(panel => panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            panel.open = false;
            panel.querySelector('summary').focus();
        }
    }));
    updateSummaries();
});
