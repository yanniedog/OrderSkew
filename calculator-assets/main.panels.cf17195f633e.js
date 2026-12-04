// One setting group is visible at a time; the chart stays fixed and is hidden only while orders are shown.
document.addEventListener('DOMContentLoaded', () => {
    const field = id => document.getElementById(id);
    const tabs = [...document.querySelectorAll('.settings-tab')];
    const panels = [...document.querySelectorAll('.settings-panel')];
    const chartButton = field('view-chart'), ordersButton = field('view-orders'), settingsButton = field('view-settings');
    const grid = field('main-content-grid');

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
    App.revealField = target => {
        const panel = target.closest('.settings-panel');
        if (panel?.hidden) App.showPanel(panel.id);
        if (getComputedStyle(field('config-column')).display === 'none') App.setView('settings');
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

    App.setView = view => {
        const orders = view === 'orders';
        grid.dataset.view = view;
        field('depth-chart-card').hidden = orders;
        field('data-tables-card').hidden = !orders;
        [[chartButton, 'chart'], [ordersButton, 'orders'], [settingsButton, 'settings']].forEach(([button, name]) => {
            button.classList.toggle('active', view === name);
            button.setAttribute('aria-pressed', String(view === name));
        });
        if (orders) window.dispatchEvent(new Event('orderskew:orders-viewed'));
        else App.redrawChart();
        window.dispatchEvent(new CustomEvent('orderskew:view', { detail: { view } }));
    };
    chartButton.addEventListener('click', () => App.setView('chart'));
    ordersButton.addEventListener('click', () => App.setView('orders'));
    settingsButton.addEventListener('click', () => App.setView('settings'));

    // The chart follows its pane whenever the layout changes size.
    let frame = 0;
    new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => App.redrawChart());
    }).observe(field('depth-wrapper'));
    window.addEventListener('orderskew:plan-ready', () => field('depth-chart-card').focus({ preventScroll: true }));
});
