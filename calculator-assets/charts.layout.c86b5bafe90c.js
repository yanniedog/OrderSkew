// Pure depth-chart bar geometry: shared buy/sell prices stay adjacent, never stacked.
(function (root) {
    const sharedPrices = (buys = [], sells = []) => {
        const sellPrices = new Set(sells.map(d => d.price));
        return new Set(buys.filter(d => sellPrices.has(d.price)).map(d => d.price));
    };

    // Cap each band at the nearest distinct price so uneven ladders stay separated.
    const bandHeights = (sortedPrices, y, maxHeight, padding) => {
        const heights = new Map();
        sortedPrices.forEach((price, i) => {
            const before = i ? Math.abs(y(price) - y(sortedPrices[i - 1])) : Infinity;
            const after = i + 1 < sortedPrices.length ? Math.abs(y(price) - y(sortedPrices[i + 1])) : Infinity;
            heights.set(price, Math.min(maxHeight, before, after) * (1 - padding));
        });
        return heights;
    };

    // Sell sits above the price (higher market price / lower SVG y); buy and ghost sit below.
    // Shrink the gap for dense ladders so both halves stay positive.
    const barRect = (priceY, barHeight, side, isShared) => {
        if (!isShared) return { y: priceY - barHeight / 2, height: barHeight };
        const gap = Math.min(2, barHeight / 3, Math.max(1, barHeight * 0.12));
        const half = (barHeight - gap) / 2;
        if (side === 'sell') return { y: priceY - barHeight / 2, height: half };
        return { y: priceY + gap / 2, height: half };
    };

    root.OrderSkewChartLayout = { sharedPrices, bandHeights, barRect };
})(typeof window !== 'undefined' ? window : globalThis);
