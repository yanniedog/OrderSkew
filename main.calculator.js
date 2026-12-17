// Read and validate visible fields before producing a plan.
(function () {
    Calculator.validateSettings = (settings, rangeMode, bounds) => {
        const { C, currentPrice, N, S, depth, feeValue, existingAvgPrice, executedBuyRungs = null } = settings;
        const sellOnly = settings.tradingMode === 'sell-only';
        const buyOnly = settings.tradingMode === 'buy-only';
        const invalidIds = [], invalidMessages = [];
        const require = (valid, id, message) => {
            if (!valid) { invalidIds.push(id); invalidMessages.push(message); }
        };
        require(Number.isFinite(C) && C > 0, sellOnly ? 'existing_quantity' : 'starting_capital',
            `${sellOnly ? 'Held Quantity' : 'Initial Capital'} must be a positive number.`);
        require(Number.isFinite(currentPrice) && currentPrice > 0, sellOnly ? 'current_price_sell' : 'current_price',
            'First order price must be a positive number.');
        require(Number.isInteger(N) && N >= 2 && N <= CONSTANTS.MAX_ORDERS, 'number_of_rungs_input', `Enter 2 to ${CONSTANTS.MAX_ORDERS} whole orders.`);
        const frozen = !sellOnly && !buyOnly && settings.frozenBuys ? settings.frozenBuys : null;
        const buyOrders = frozen ? frozen.N : N;
        if (!sellOnly && executedBuyRungs !== null) {
            require(Number.isInteger(executedBuyRungs) && executedBuyRungs >= 1 && (!Number.isInteger(buyOrders) || executedBuyRungs <= buyOrders),
                'executed_rungs_input', 'Buys filled must be a whole number from 1 to Orders per side.');
        }
        require(Number.isFinite(S) && S >= 0 && S <= 100, 'skew_value', 'Capital Skew must be from 0 to 100.');
        require(Number.isFinite(feeValue) && feeValue >= 0 && (settings.feeType !== 'percent' || feeValue < 100),
            'fee_value', 'Enter a nonnegative fee; percentage fees must be below 100%.');
        if (sellOnly) require(existingAvgPrice === null || (Number.isFinite(existingAvgPrice) && existingAvgPrice >= 0),
            'existing_avg_price', 'Average Cost Basis must be zero or positive, or left blank.');
        if (rangeMode === 'fibonacci') {
            require(CONSTANTS.FIB_DEPTHS.includes(depth), 'fib_level', 'Choose a Fibonacci level.');
        } else if (rangeMode === 'floor') {
            if (!sellOnly && !frozen) require(Number.isFinite(bounds.buyPriceEnd) && bounds.buyPriceEnd > 0 && bounds.buyPriceEnd < currentPrice,
                'buy_floor', 'Lowest order must be positive and below the first order.');
            if (!buyOnly) require(Number.isFinite(bounds.sellPriceEnd) && bounds.sellPriceEnd > currentPrice,
                'sell_ceiling', 'Highest order must be above the first order.');
        } else require(Number.isFinite(depth) && depth >= 0.1 && depth <= 99,
            'depth_input', 'Range must be from 0.1% to 99%.');
        return { isReady: !invalidIds.length, missingIds: [], missingLabels: [], invalidIds, invalidMessages };
    };
    // Switching to sell-only offers the volume a buy plan would acquire, unless the user already entered a quantity.
    // A value this function produced earlier still counts as untouched so it can follow a changed buy plan.
    Calculator.suggestSellQuantity = ({ held, previous, plan }) => {
        const untouched = held === '' || Number(held) === 0 || (previous !== null && held === previous);
        const bought = plan?.summary?.buyTotalVolume;
        return untouched && bought > 0 ? String(Number(bought.toPrecision(10))) : null;
    };
    Calculator.suggestSellBasis = ({ basis, previous, plan }) => {
        const untouched = basis === '' || (previous !== null && basis === previous);
        const qty = plan?.summary?.buyTotalVolume, spent = plan?.summary?.buyTotalValue;
        const perUnit = qty > 0 ? spent / qty : NaN;
        return untouched && plan?.isPartialBuy && Number.isFinite(perUnit) ? String(perUnit) : null;
    };
    window.OrderSkewModules = window.OrderSkewModules || {};
    window.OrderSkewModules.attachCalculatorMethods = (App, els) => {
        const number = (el) => {
            const value = Utils.stripCommas(el?.value).trim();
            return value === '' ? NaN : Number(value);
        };
        Object.assign(App, {
            debouncedCalc: () => App.calculatePlanDebounced?.(),
            resolvePlanSettings: () => {
                const sellOnly = State.tradingMode === 'sell-only';
                return {
                    tradingMode: State.tradingMode,
                    C: number(sellOnly ? els.existQty : els.startCap),
                    currentPrice: number(sellOnly ? els.currPriceSell : els.currPrice),
                    existingAvgPrice: els.existAvg?.value.trim() ? number(els.existAvg) : null,
                    executedBuyRungs: els.executedRungs?.value.trim() ? number(els.executedRungs) : null,
                    N: number(els.rungsInput || els.rungs), S: number(els.skew),
                    priceRangeMode: els.priceRangeMode?.value, skewMode: els.skewMode?.value || 'standard',
                    depth: number(els.priceRangeMode?.value === 'fibonacci' ? els.fibLevel : els.depthInput || els.depth),
                    feeType: els.feeType?.value, feeValue: number(els.feeValue),
                    feeSettlement: els.feeSettlement?.value, spacingMode: els.spacingMode?.value,
                    frozenBuys: State.tradingMode === 'buy-sell' && State.frozenBuys ? State.frozenBuys : null
                };
            },
            resolvePriceBounds: (currentPrice, depth) => {
                const fixed = els.priceRangeMode?.value === 'floor';
                const pinned = State.tradingMode === 'buy-sell' && State.frozenBuys;
                return {
                    buyPriceEnd: pinned ? pinned.buyPriceEnd : fixed ? number(els.buyFloor) : currentPrice * (1 - depth / 100),
                    sellPriceEnd: fixed ? number(els.sellCeiling) : currentPrice * (1 + depth / 100)
                };
            },
            getRequiredInputState: settings => Calculator.validateSettings(settings, els.priceRangeMode?.value,
                App.resolvePriceBounds(settings.currentPrice, settings.depth)),
            getStrategySignature: () => JSON.stringify({ ...App.resolvePlanSettings(),
                rangeMode: els.priceRangeMode?.value, buyFloor: els.buyFloor?.value, sellCeiling: els.sellCeiling?.value }),
            calculatePlan: () => {
                const signature = App.getStrategySignature();
                if (State.lastStrategySignature !== null && State.lastStrategySignature !== signature) App.resetCopyCellHighlights();
                State.lastStrategySignature = signature;
                const settings = App.resolvePlanSettings();
                const validation = App.getRequiredInputState(settings);
                if (!validation.isReady) {
                    State.currentPlanData = null;
                    App.setPendingOutputs(validation);
                    return;
                }
                const bounds = App.resolvePriceBounds(settings.currentPrice, settings.depth);
                if (settings.tradingMode === 'sell-only') bounds.buyPriceEnd = settings.currentPrice;
                if (settings.tradingMode === 'buy-only') bounds.sellPriceEnd = settings.currentPrice;
                const plan = Calculator.createPlan({ ...settings, ...bounds });
                const planError = Calculator.getPlanError(plan);
                if (planError) {
                    State.currentPlanData = null;
                    App.setPendingOutputs({ isReady: false, invalidIds: ['fee_value'], invalidMessages: [planError] });
                    return;
                }
                State.currentPlanData = plan;
                App.updateUI(plan);
            }
        });
    };
})();
