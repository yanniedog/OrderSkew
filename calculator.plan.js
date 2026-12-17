// Pure ladder accounting. Disclosure controls never change calculation settings.
(function () {
    const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
    const subdivide = (levels, count, ratio) => {
        while (levels.length < count) {
            let widest = 1;
            for (let i = 2; i < levels.length; i++) {
                if (levels[i] - levels[i - 1] > levels[widest] - levels[widest - 1]) widest = i;
            }
            const start = levels[widest - 1];
            levels.splice(widest, 0, start + ratio * (levels[widest] - start));
        }
    };
    // Tenths of a percent keep equal gaps tied even after midpoint subdivisions.
    const fibonacciLevels = count => {
        const levels = [0];
        if (count >= 6) levels.push(236);
        if (count >= 4) levels.push(382);
        if (count % 2 === 1 || count >= 7) levels.push(500);
        if (count >= 4) levels.push(618);
        if (count >= 6) levels.push(786);
        levels.push(1000);
        subdivide(levels, count, 0.5);
        return levels.map(level => level / 1000);
    };

    // Range mode measures canonical retracements from the first price itself.
    // Keep both ends, sample the interior anchors, then subdivide the widest gap.
    const retracements = (count, depth) => {
        const anchors = [0, ...CONSTANTS.FIB_DEPTHS.filter(level => level <= depth)];
        if (count <= anchors.length) {
            return Array.from({ length: count }, (_, i) =>
                anchors[Math.round(i * (anchors.length - 1) / (count - 1))] / depth);
        }
        const golden = (Math.sqrt(5) - 1) / 2;
        subdivide(anchors, count, golden);
        return anchors.map(level => level / depth);
    };

    // Blend equal shares with normalized Fibonacci shares. At 100 the ratios
    // are exactly 1, 1, 2, 3, 5, ... before fees, independently of price spacing.
    const fibonacciWeights = (count, skew) => {
        const sequence = [1, 1];
        for (let i = 2; i < count; i++) sequence.push(sequence[i - 1] + sequence[i - 2]);
        const total = sequence.reduce((a, b) => a + b, 0);
        const t = skew / 100;
        return sequence.map(weight => (1 - t) / count + t * (weight / total));
    };

    const prices = (start, end, count, spacing, levels) => Array.from({ length: count }, (_, i) => {
        if (levels && i === count - 1) return end;
        const fraction = levels ? levels[i] : count > 1 ? i / (count - 1) : 0;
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

    Calculator.createPlan = (settings) => {
        const { C, currentPrice, N, S, spacingMode, buyPriceEnd, sellPriceEnd, tradingMode, executedBuyRungs } = settings;
        const sellOnly = tradingMode === 'sell-only';
        const buyOnly = tradingMode === 'buy-only';
        const fibSkew = settings.skewMode === 'fibonacci';
        const weights = fibSkew ? fibonacciWeights(N, S) : Calculator.integrateSkewWeights(N, S);
        const levels = spacingMode !== 'fibonacci' ? null : settings.priceRangeMode === 'fibonacci'
            ? retracements(N, settings.depth) : fibonacciLevels(N);
        const buyPrices = prices(currentPrice, buyPriceEnd, N, spacingMode, levels);
        const buyWeights = fibSkew || S === 0 ? weights : Calculator.adjustWeightsToTargetAvg(weights, buyPrices,
            Calculator.computeTargetAvgBuy({ skewValue: S, currentPrice, buyPriceEnd, spacingMode, buyPrices }));
        const plannedBuyLadder = sellOnly ? [] : buildBuys(settings, buyWeights, buyPrices);
        const executedCount = sellOnly ? 0
            : (Number.isInteger(executedBuyRungs) && executedBuyRungs >= 1 && executedBuyRungs < N ? executedBuyRungs : N);
        const isPartialBuy = !sellOnly && executedCount < N;
        const buyLadder = isPartialBuy ? plannedBuyLadder.slice(0, executedCount) : plannedBuyLadder;
        const unfilledBuyLadder = isPartialBuy ? plannedBuyLadder.slice(executedCount) : [];
        const quantity = sellOnly ? C : sum(buyLadder, 'assetSize');
        const cost = sellOnly ? (settings.existingAvgPrice === null ? null : C * settings.existingAvgPrice)
            : sum(buyLadder, 'capital');
        const weightTotal = weights.reduce((a, b) => a + b, 0);
        const quantities = sellOnly || isPartialBuy || fibSkew ? weights.map(w => quantity * (w / weightTotal)) : buyLadder.map(r => r.assetSize);
        const costPerUnit = cost === null ? null : cost / quantity;
        const sellLadder = buyOnly ? [] : buildSells(settings, quantities,
            prices(currentPrice, sellPriceEnd, N, spacingMode, levels), costPerUnit);
        const sellFees = sum(sellLadder, 'fee');
        const netProfit = buyOnly || cost === null ? null : sum(sellLadder, 'capital') - sellFees - cost;
        const summary = {
            netProfit, roi: netProfit === null || !(cost > 0) ? null : netProfit / cost * 100,
            avgBuy: sellOnly ? settings.existingAvgPrice : sum(buyLadder, 'netCapital') / quantity,
            avgSell: buyOnly ? null : sum(sellLadder, 'netRevenue') / quantity,
            totalFees: sum(buyLadder, 'fee') + sellFees, totalQuantity: quantity,
            rangeLow: isPartialBuy ? buyLadder.at(-1).price : buyPriceEnd, rangeHigh: sellPriceEnd,
            buyTotalValue: sum(buyLadder, 'capital'), buyTotalVolume: sum(buyLadder, 'assetSize'),
            plannedBuyValue: sellOnly ? 0 : sum(plannedBuyLadder, 'capital'),
            sellTotalValue: sum(sellLadder, 'capital'), sellTotalVolume: sum(sellLadder, 'assetSize')
        };
        return { buyLadder, unfilledBuyLadder, sellLadder, isPartialBuy,
            executedBuyCount: buyLadder.length, plannedBuyCount: sellOnly ? 0 : N, summary };
    };
})();
