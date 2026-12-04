// OrderSkew: chart display event bindings (called from main.events.workspace.js)
(function () {
    window.OrderSkewBindChartEvents = function (App, els) {
        const chartUnitVolume = document.getElementById('chart-unit-volume');
        const chartUnitValue = document.getElementById('chart-unit-value');
        const modeCycle = document.getElementById('chart-mode-cycle');

        const updateChartUnitType = (type) => {
            State.chartUnitType = type;
            if (type === 'volume') {
                chartUnitVolume?.classList.add('active');
                chartUnitValue?.classList.remove('active');
            } else {
                chartUnitValue?.classList.add('active');
                chartUnitVolume?.classList.remove('active');
            }
            App.redrawChart();
        };
        if (chartUnitVolume) chartUnitVolume.addEventListener('click', () => updateChartUnitType('volume'));
        if (chartUnitValue) chartUnitValue.addEventListener('click', () => updateChartUnitType('value'));

        const modes = [['buy-only', 'Buy only'], ['buy-sell', 'Buy and sell'], ['sell-only', 'Sell only']];
        const nextMode = () => modes[(modes.findIndex(([mode]) => mode === State.tradingMode) + 1) % modes.length];
        const refreshModeCycle = () => {
            const current = modes.find(([mode]) => mode === State.tradingMode) || modes[0];
            modeCycle?.setAttribute('aria-label', `Trading mode: ${current[1]}. Activate to switch to ${nextMode()[1]}.`);
        };
        if (modeCycle) {
            modeCycle.addEventListener('click', () => {
                // The form option owns validation, unsaved-change prompts and the recalculation.
                document.querySelector(`.mode-dropdown-option[data-mode="${nextMode()[0]}"]`)?.click();
                refreshModeCycle();
            });
            const updateModeLabels = App.updateModeLabels;
            App.updateModeLabels = (...args) => {
                const result = updateModeLabels?.(...args);
                refreshModeCycle();
                return result;
            };
            refreshModeCycle();
        }
    };
})();
