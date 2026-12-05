// Pure ladder accounting. Disclosure controls never change calculation settings.
(function () {
    const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
    const prices = (start, end, count, spacing) => Array.from({ length: count }, (_, i) => {
        const fraction = count > 1 ? i / (count - 1) : 0;
        return spacing === 'relative' ? start * Math.pow(end / start, fraction) : start + (end - start) * fraction;
    });
    const feeFor = (value, settings) => settings.feeType === 'percent'
        ? value * settings.feeValue / 100 : (value > 0 ? settings.feeValue : 0);

    Calculator.getPlanError = plan => {
        const rows = [...plan.buyLadder, ...plan.sellLadder];
        const finite = [...rows, plan.summary].every(row => Object.values(row).every(v => typeof v !== 'number' || Number.isFinite(v)));
        if (!finite) return 'These values exceed the supported numerical range. Use smaller amounts or a less extreme price range.';
        const executable = rows.every(r => r.price > 0 && r.assetSize > 0 && (r.netRevenue === undefined || r.netRevenue > 0));
        return executable ? null : 'Fees consume an entire order. Reduce fees, reduce order count, or increase capital.';
    };

    const buildBuys = (settings, weights, buyPrices) => {
        const totalWeight = weights.reduce((a, b) => a + b, 0);
        let cumQty = 0, cumValue = 0;
        return weights.map((weight, i) => {
            const allocation = settings.C * (weight / totalWeight);
            const netted = settings.feeSettlement === 'netted';
            const netCapital = !netted ? allocation : settings.feeType === 'percent'
                ? allocation / (1 + settings.feeValue / 100) : allocation - settings.feeValue;
            const fee = netted ? allocation - netCapital : feeFor(netCapital, settings);
            const assetSize = netCapital / buyPrices[i];
            cumQty += assetSize;
            cumValue += netCapital;
            return { rung: i + 1, price: buyPrices[i], capital: netCapital + fee,
                netCapital, fee, assetSize, cumQty, avg: cumValue / cumQty };
        });
    };

    const buildSells = (settings, quantities, sellPrices, costPerUnit) => {
        let cumSold = 0, cumProfit = 0, cumRevenue = 0;
        return quantities.map((assetSize, i) => {
            const capital = assetSize * sellPrices[i];
            const fee = feeFor(capital, settings);
            const netRevenue = capital - (settings.feeSettlement === 'netted' ? fee : 0);
            const profit = costPerUnit === null ? null : capital - fee - costPerUnit * assetSize;
            cumSold += assetSize;
            cumProfit += profit || 0;
            cumRevenue += netRevenue;
            return { rung: i + 1, price: sellPrices[i], capital, fee, assetSize, netRevenue,
                profit, cumProfit: profit === null ? null : cumProfit, cumSold, avg: cumRevenue / cumSold };
        });
    };

    // The settings that shape the buy ladder. Once buys are partly filled in Buy and sell mode these are frozen,
    // so later edits (skew, first order, orders, capital, fees) only reshape the sell ladder.
    const BUY_SIDE_KEYS = ['C', 'currentPrice', 'N', 'S', 'spacingMode', 'buyPriceEnd', 'feeType', 'feeValue', 'feeSettlement'];
    Calculator.buySideSettings = settings => Object.fromEntries(BUY_SIDE_KEYS.map(key => [key, settings[key]]));
    const planBuys = buy => {
        const weights = Calculator.integrateSkewWeights(buy.N, buy.S);
        const buyPrices = prices(buy.currentPrice, buy.buyPriceEnd, buy.N, buy.spacingMode);
        const targetAvg = Calculator.computeTargetAvgBuy({ skewValue: buy.S, currentPrice: buy.currentPrice,
            buyPriceEnd: buy.buyPriceEnd, spacingMode: buy.spacingMode });
        const buyWeights = buy.S === 0 ? weights : Calculator.adjustWeightsToTargetAvg(weights, buyPrices, targetAvg);
        return buildBuys(buy, buyWeights, buyPrices);
    };

    Calculator.createPlan = (settings) => {
        const { currentPrice, N, S, spacingMode, sellPriceEnd, tradingMode, executedBuyRungs, frozenBuys } = settings;
        const C = settings.C;
        const sellOnly = tradingMode === 'sell-only';
        const buyOnly = tradingMode === 'buy-only';
        const weights = Calculator.integrateSkewWeights(N, S);
        const plannedBuyLadder = sellOnly ? [] : planBuys(frozenBuys || settings);
        const plannedCount = plannedBuyLadder.length;
        const executedCount = sellOnly ? 0 : (Number.isInteger(executedBuyRungs) && executedBuyRungs >= 1
            && executedBuyRungs < plannedCount ? executedBuyRungs : plannedCount);
        const isPartialBuy = !sellOnly && executedCount < plannedCount;
        const buyLadder = isPartialBuy ? plannedBuyLadder.slice(0, executedCount) : plannedBuyLadder;
        const unfilledBuyLadder = isPartialBuy ? plannedBuyLadder.slice(executedCount) : [];
        const quantity = sellOnly ? C : sum(buyLadder, 'assetSize');
        const cost = sellOnly ? (settings.existingAvgPrice === null ? null : C * settings.existingAvgPrice)
            : sum(buyLadder, 'capital');
        const weightTotal = weights.reduce((a, b) => a + b, 0);
        const quantities = sellOnly || isPartialBuy ? weights.map(w => quantity * (w / weightTotal)) : buyLadder.map(r => r.assetSize);
        const costPerUnit = cost === null ? null : cost / quantity;
        const sellLadder = buyOnly ? [] : buildSells(settings, quantities,
            prices(currentPrice, sellPriceEnd, N, spacingMode), costPerUnit);
        const sellFees = sum(sellLadder, 'fee');
        const netProfit = buyOnly || cost === null ? null : sum(sellLadder, 'capital') - sellFees - cost;
        const summary = {
            netProfit, roi: netProfit === null || !(cost > 0) ? null : netProfit / cost * 100,
            avgBuy: sellOnly ? settings.existingAvgPrice : sum(buyLadder, 'netCapital') / quantity,
            avgSell: buyOnly ? null : sum(sellLadder, 'netRevenue') / quantity,
            totalFees: sum(buyLadder, 'fee') + sellFees, totalQuantity: quantity,
            rangeLow: isPartialBuy ? buyLadder.at(-1).price : settings.buyPriceEnd, rangeHigh: sellPriceEnd,
            buyTotalValue: sum(buyLadder, 'capital'), buyTotalVolume: sum(buyLadder, 'assetSize'),
            plannedBuyValue: sellOnly ? 0 : sum(plannedBuyLadder, 'capital'),
            sellTotalValue: sum(sellLadder, 'capital'), sellTotalVolume: sum(sellLadder, 'assetSize')
        };
        return { buyLadder, unfilledBuyLadder, sellLadder, isPartialBuy,
            executedBuyCount: buyLadder.length, plannedBuyCount: plannedCount, summary };
    };
})();
