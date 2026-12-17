// One setting group is visible at a time; the chart stays fixed and is hidden only while orders are shown.
document.addEventListener('DOMContentLoaded', () => {
    const field = id => document.getElementById(id);
    const tabs = [...document.querySelectorAll('.settings-tab')];
    const panels = [...document.querySelectorAll('.settings-panel')];
    const chartButton = field('view-chart'), ordersButton = field('view-orders');

    App.showPanel = (id, focusTab = false) => {
        tabs.forEach(tab => {
            const selected = tab.dataset.panel === id;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected && focusTab) tab.focus();
        });
        panels.forEach(panel => { panel.hidden = panel.id !== id; });
        window.dispatchEvent(new CustomEvent('orderskew:panel', { detail: { id } }));
    };
    const dialForField = {
        starting_capital: 'amount', existing_quantity: 'amount', current_price: 'price', current_price_sell: 'price',
        number_of_rungs_input: 'orders', executed_rungs_input: 'filled', depth_input: 'range', fib_level: 'range', skew_value: 'skew',
        fee_value: 'fee', fee_type: 'fee', price_range_mode: 'range', spacing_mode: 'orders',
        existing_avg_price: 'basis', buy_floor: 'range', sell_ceiling: ['high', 'range'],
    };
    App.revealField = target => {
        const panel = target.closest('.settings-panel');
        if (panel?.hidden) App.showPanel(panel.id);
        // On single-column layouts the form is hidden; select the dock dial
        // item so the invalid field is editable on the visible control.
        const dial = [].concat(dialForField[target.id] || []).map(name => field(`mobile-parameter-${name}`)).find(row => row && !row.hidden);
        // A selected range row would toggle between Range and Lowest order when clicked again.
        if (dial && dial.getAttribute('aria-selected') !== 'true') dial.click();
    };
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => App.showPanel(tab.dataset.panel));
        tab.addEventListener('keydown', event => {
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
            const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                : step ? (index + step + tabs.length) % tabs.length : null;
            if (target === null) return;
            event.preventDefault();
            App.showPanel(tabs[target].dataset.panel, true);
        });
    });

    const refreshViewCycle = OrderSkewCycle.bind(field('view-cycle'), {
        name: 'Results view',
        steps: [['chart', 'Chart'], ['orders', 'Orders']],
        current: () => (field('data-tables-card').hidden ? 'chart' : 'orders'),
        activate: view => (view === 'chart' ? chartButton : ordersButton).click()
    });
    App.setView = view => {
        const orders = view === 'orders';
        field('depth-chart-card').hidden = orders;
        field('data-tables-card').hidden = !orders;
        [[chartButton, 'chart'], [ordersButton, 'orders']].forEach(([button, name]) => {
            button.classList.toggle('active', view === name);
            button.setAttribute('aria-pressed', String(view === name));
        });
        refreshViewCycle();
        if (!orders) App.redrawChart();
    };
    chartButton.addEventListener('click', () => App.setView('chart'));
    ordersButton.addEventListener('click', () => App.setView('orders'));

    // The chart follows its pane whenever the layout changes size.
    let frame = 0;
    new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => App.redrawChart());
    }).observe(field('depth-wrapper'));
    window.addEventListener('orderskew:plan-ready', () => field('depth-chart-card').focus({ preventScroll: true }));
});
