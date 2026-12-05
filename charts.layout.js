// Pure depth-chart bar geometry: shared buy/sell prices stay adjacent, never stacked.
(function (root) {
    const sharedPrices = (buys = [], sells = []) => {
        const sellPrices = new Set(sells.map(d => d.price));
        return new Set(buys.filter(d => sellPrices.has(d.price)).map(d => d.price));
    };

    // Sell sits above the price (higher market price / lower SVG y); buy and ghost sit below.
    // A 1–2px gap keeps the segments adjacent instead of layered.
    const barRect = (priceY, barHeight, side, isShared) => {
        if (!isShared) return { y: priceY - barHeight / 2, height: barHeight };
        const gap = Math.min(2, Math.max(1, barHeight * 0.12));
        const half = (barHeight - gap) / 2;
        if (side === 'sell') return { y: priceY - barHeight / 2, height: half };
        return { y: priceY + gap / 2, height: half };
    };

    root.OrderSkewChartLayout = { sharedPrices, barRect };
})(typeof window !== 'undefined' ? window : globalThis);
