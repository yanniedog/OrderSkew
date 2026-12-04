// OrderSkew: chart display event bindings (called from main.events.workspace.js)
(function () {
    window.OrderSkewBindChartEvents = function (App, els) {
        const chartUnitVolume = document.getElementById('chart-unit-volume');
        const chartUnitValue = document.getElementById('chart-unit-value');

        const refreshUnitCycle = OrderSkewCycle.bind(document.getElementById('chart-unit-cycle'), {
            name: 'Chart units',
            steps: [['volume', 'Quantity'], ['value', 'Value']],
            current: () => State.chartUnitType,
            activate: type => (type === 'volume' ? chartUnitVolume : chartUnitValue)?.click()
        });

        const updateChartUnitType = (type) => {
            State.chartUnitType = type;
            if (type === 'volume') {
                chartUnitVolume?.classList.add('active');
                chartUnitValue?.classList.remove('active');
            } else {
                chartUnitValue?.classList.add('active');
                chartUnitVolume?.classList.remove('active');
            }
            refreshUnitCycle();
            App.redrawChart();
        };
        if (chartUnitVolume) chartUnitVolume.addEventListener('click', () => updateChartUnitType('volume'));
        if (chartUnitValue) chartUnitValue.addEventListener('click', () => updateChartUnitType('value'));

        const refreshModeCycle = OrderSkewCycle.bind(document.getElementById('chart-mode-cycle'), {
            name: 'Trading mode',
            steps: [['buy-only', 'Buy only'], ['buy-sell', 'Buy and sell'], ['sell-only', 'Sell only']],
            current: () => State.tradingMode,
            // The form option owns validation, unsaved-change prompts and the recalculation.
            activate: mode => document.querySelector(`.mode-dropdown-option[data-mode="${mode}"]`)?.click()
        });
        const updateModeLabels = App.updateModeLabels;
        App.updateModeLabels = (...args) => {
            const result = updateModeLabels?.(...args);
            refreshModeCycle();
            return result;
        };
    };
})();
