// OrderSkew - Main Application Bootstrap (main.js)

document.addEventListener('DOMContentLoaded', function () {
    // --- DOM ELEMENTS ---
    const els = {
        form: document.getElementById('trading-plan-form'),
        // Inputs
        startCap: document.getElementById('starting_capital'),
        startCapLabel: document.getElementById('starting_capital_label'),
        currPrice: document.getElementById('current_price'),
        currPriceSell: document.getElementById('current_price_sell'),
        rungs: document.getElementById('number_of_rungs'),
        rungsInput: document.getElementById('number_of_rungs_input'),
        rungsDisplay: document.getElementById('number_of_rungs_display'),
        executedRungs: document.getElementById('executed_rungs_input'),
        depth: document.getElementById('depth'),
        depthInput: document.getElementById('depth_input'),
        fibLevel: document.getElementById('fib_level'),
        skewMode: document.getElementById('skew_mode'),
        depthDisplayLabel: document.getElementById('depth_display_label'),
        skew: document.getElementById('skew_value'),
        priceRangeMode: document.getElementById('price_range_mode'),
        widthContainer: document.getElementById('width-mode-container'),
        floorContainer: document.getElementById('floor-mode-container'),
        buyFloor: document.getElementById('buy_floor'),
        sellCeiling: document.getElementById('sell_ceiling'),

        // Advanced
        sellOnlyCheck: document.getElementById('sell_only_mode'),
        existQty: document.getElementById('existing_quantity'),
        existAvg: document.getElementById('existing_avg_price'),
        feeType: document.getElementById('fee_type'),
        feeValue: document.getElementById('fee_value'),
        feeSettlement: document.getElementById('fee_settlement'),
        spacingMode: document.getElementById('spacing_mode'),

        // Containers
        depthChartCard: document.getElementById('depth-chart-card'),

        // Tabs
        tabBuy: document.getElementById('tab-buy'),
        tabSell: document.getElementById('tab-sell'),
        panelBuy: document.getElementById('panel-buy'),
        panelSell: document.getElementById('panel-sell'),

        // Theme
        themeBtn: document.getElementById('theme-toggle-btn'),
        iconSun: document.getElementById('icon-sun'),
        iconMoon: document.getElementById('icon-moon'),

        // Modals
        solBtn: document.getElementById('sol-btn'),
        qrModal: document.getElementById('qr-modal'),
        qrBackdrop: document.getElementById('qr-backdrop'),
        qrClose: document.getElementById('qr-close'),

        // Fees
        showFeesToggle: document.getElementById('show-fees-toggle'),
        copyDecimalPlaces: document.getElementById('copy-decimal-places')
    };

    // Expose elements for wizard
    window.OrderSkewEls = els;

    const App = {
        calculatePlanDebounced: null,

        init: () => {
            App.calculatePlanDebounced = () => App.calculatePlan();
            App.loadTheme();
            App.loadCopyDecimalPlaces();
            App.bindEvents();
            App.togglePriceMode();

            App.calculatePlan();
            App.ensureTableBottomSpace();
            window.addEventListener('resize', Utils.debounce(() => {
                App.calculatePlan();
                App.ensureTableBottomSpace();
                if (State.currentPlanData) {
                    App.updateUI(State.currentPlanData);
                }
            }, 200));
        }
    };

    const moduleAttachOrder = [
        'attachUIMethods',
        'attachCalculatorMethods',
        'attachPartialFillMethods',
        'attachConfigMethods',
        'attachEventMethods'
    ];
    const modules = window.OrderSkewModules || {};

    moduleAttachOrder.forEach((attachName) => {
        const attachFn = modules[attachName];
        if (typeof attachFn === 'function') {
            attachFn(App, els);
        } else {
            console.error(`[OrderSkew] Missing module attach function: ${attachName}`);
        }
    });

    window.App = App;
    window.App.toggleExecutedGlobal = (rung) => {
        State.sellOnlyHighestExecuted = State.sellOnlyHighestExecuted === rung ? null : rung;
        App.calculatePlan();
    };

    // Initialize wizard controls
    if (typeof SetupWizard !== 'undefined') {
        SetupWizard.bindControls();
    }

    App.init();
});
