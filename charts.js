/* Verified release cache recovery 2026-09-12: replace immutable URLs previously cached as HTML. */
// OrderSkew - D3 Chart Module (charts.js)

/**
 * Combined bar chart with cumulative area overlay:
 *  - Horizontal bars for each individual order
 *  - Cumulative area showing running total
 *  - Both layers can be toggled on/off
 *  - In sell-only mode, only shows sell orders
 *  - In buy-only mode, only shows buy orders
 */
function drawDepthChart(selector, buys, sells, avgBuyPrice = null, avgSellPrice = null, unfilledBuys = []) {
    hideDepthTooltip();
    const svgSel = d3.select(selector);
    const svgNode = svgSel.node();
    if (!svgNode) return;

    const container = svgNode.parentNode;
    if (!container || (!buys?.length && !sells?.length)) return;

    svgSel.selectAll("*").remove();

    const width  = container.clientWidth;
    const height = svgNode.clientHeight;
    const compact = !!window.matchMedia?.('(max-width:700px)').matches;
    const margin = compact ? { top: 10, right: 16, bottom: 26, left: 72 } : { top: 24, right: 24, bottom: 48, left: 72 };

    const svg = svgSel
        .attr("width", width)
        .attr("height", height);

    // Get display modes from State
    const showBars = State.chartShowBars;
    const showCumulative = State.chartShowCumulative;
    const isValue = State.chartUnitType === 'value';
    const isSellOnly = State.tradingMode === 'sell-only';
    const isBuyOnly = State.tradingMode === 'buy-only';
    const fmtPrice = (n) => Utils.fmtCurrDisplay(n);
    const fmtAmount = (n) => Utils.fmtNumDisplay(n);

    // Prepare data and compute cumulative values
    const computeCumulatives = (series, valKey) => {
        let cumQty = 0, cumVal = 0;
        series.forEach(d => {
            const qty = d.assetSize ?? d.qty ?? d.size ?? d.volume ?? 0;
            const val = d[valKey] ?? d.capital ?? (qty * d.price) ?? 0;
            d.individualQty = qty; d.individualVal = val;
            cumQty += qty; cumVal += val;
            d.cumulativeQty = cumQty; d.cumulativeVal = cumVal;
        });
    };
    
    const buySeries = isSellOnly ? [] : (buys || []).slice().sort((a, b) => b.price - a.price);
    const ghostSeries = isSellOnly ? [] : (unfilledBuys || []).slice().sort((a, b) => b.price - a.price);
    const sellSeries = isBuyOnly ? [] : (sells || []).slice().sort((a, b) => a.price - b.price);
    const allBuys = [...buySeries, ...ghostSeries];
    computeCumulatives(allBuys, 'netCapital');
    const fmtBuyValue = Utils.buyValueFormatter(allBuys, 'individualVal', true);
    computeCumulatives(sellSeries, 'netRevenue');

    // Value accessors
    const getIndividualValue = (d) => isValue ? d.individualVal : d.individualQty;
    const getCumulativeValue = (d) => isValue ? d.cumulativeVal : d.cumulativeQty;

    const activeData = [...buySeries, ...sellSeries];
    const allData = [...activeData, ...ghostSeries];
    if (!activeData.length) return;

    // Calculate price range
    const prices = allData.map(d => d.price);
    // Reserve room for readable price labels, including small-priced assets.
    const priceLabelWidth = Math.max(...prices.map(price => fmtPrice(price).length)) * 8.5 + 14;
    margin.left = Math.min(width * 0.48, Math.max(72, priceLabelWidth));
    const yMin = d3.min(prices);
    const yMax = d3.max(prices);
    const mid = (yMin + yMax) / 2;

    // Calculate bar heights based on number of orders and available space
    const chartHeight = height - margin.top - margin.bottom;
    const totalBars = allData.length;
    const barPadding = 0.15;
    const barHeight = Math.min(chartHeight / (totalBars + 1), 25);
    const uniquePrices = [...new Set(prices)].sort((a, b) => a - b);

    // Build price scale
    const priceExtent = yMax - yMin || 1;
    const paddedMin = yMin - priceExtent * 0.05;
    const paddedMax = yMax + priceExtent * 0.05;

    const y = d3.scaleLinear()
        .domain([paddedMin, paddedMax])
        .range([height - margin.bottom, margin.top]);

    // X scale - account for both individual and cumulative max.
    // Partial-fill overlays plot the filled cumulative tip even when the area layer is off.
    const maxIndividual = d3.max(allData, getIndividualValue) || 1;
    const maxCumulative = d3.max(activeData, getCumulativeValue) || 1;
    const partialOverlayActive = !isSellOnly && buySeries.length > 0 && ghostSeries.length > 0;
    const maxValue = Math.max(
        maxIndividual,
        (showCumulative || partialOverlayActive) ? maxCumulative : 0
    );

    const x = d3.scaleLinear()
        .domain([0, maxValue * 1.1])
        .range([margin.left, width - margin.right]);

    // Buy and sell both start at the first-order price; split that band so colours stay adjacent.
    const layout = window.OrderSkewChartLayout;
    const colliding = layout.sharedPrices(buySeries, sellSeries);
    const heights = layout.bandHeights(uniquePrices, y, barHeight, barPadding);
    const rectFor = (d, side) => layout.barRect(y(d.price), heights.get(d.price), side, colliding.has(d.price));

    // Mid price label
    const midLabel = document.getElementById("mid-price-label");
    if (midLabel) {
        if (isSellOnly) {
            midLabel.textContent = 'Sell Ladder';
        } else if (isBuyOnly) {
            midLabel.textContent = 'Buy Ladder';
        } else {
            midLabel.textContent = `Mid ≈ ${fmtPrice(mid)}`;
        }
    }

    // Create layer groups - areaGroup first so it renders behind bars
    const areaGroup = svg.append("g").attr("class", "cumulative-layer");
    const barsGroup = svg.append("g").attr("class", "bars-layer");
    const avgLinesGroup = svg.append("g").attr("class", "avg-lines-layer");

    // Draw cumulative areas if enabled (draw first so they appear behind bars)
    if (showCumulative) {
        const drawCumulativeArea = (series, areaClass, colorVar, side) => {
            if (!series.length) return;
            const color = getComputedStyle(document.body).getPropertyValue(colorVar).trim();
            
            // Manually construct the area path to ensure left edge always starts at margin.left
            // Create a stepped area: each segment is a rectangle from margin.left to cumulative value
            let pathData = [];
            
            for (let i = 0; i < series.length; i++) {
                const d = series[i];
                const rect = rectFor(d, side);
                const yTop = rect.y;
                const yBottom = rect.y + rect.height;
                const xRight = x(getCumulativeValue(d));
                
                if (i === 0) {
                    // Start at top-left of first segment
                    pathData.push(`M ${margin.left} ${yTop}`);
                } else {
                    // From previous segment's bottom-left, step up to current top
                    const prevRect = rectFor(series[i - 1], side);
                    const prevYBottom = prevRect.y + prevRect.height;
                    pathData.push(`L ${margin.left} ${prevYBottom}`);
                    pathData.push(`L ${margin.left} ${yTop}`);
                }
                
                // Draw rectangle for this segment: top-right -> bottom-right -> bottom-left
                pathData.push(`L ${xRight} ${yTop}`);      // Extend right
                pathData.push(`L ${xRight} ${yBottom}`);   // Step down
                pathData.push(`L ${margin.left} ${yBottom}`); // Back to left
            }
            
            // Close the path back to start
            if (series.length > 0) {
                const firstRect = rectFor(series[0], side);
                pathData.push(`L ${margin.left} ${firstRect.y}`);
                pathData.push('Z');
            }
            
            areaGroup.append("path")
                .attr("class", areaClass)
                .attr("fill", color)
                .attr("opacity", 0.4)
                .attr("d", pathData.join(' '));
        };
        drawCumulativeArea(buySeries, "buy-cum-area", "--color-chart-buy-area", "buy");
        drawCumulativeArea(sellSeries, "sell-cum-area", "--color-chart-sell-area", "sell");
    }

    // Prefer workspace tokens; fall back to legacy -start tokens / hard defaults for styles.css pages.
    const cssColor = (names, fallback) => {
        const style = getComputedStyle(document.body);
        for (const name of names) {
            const value = style.getPropertyValue(name).trim();
            if (value) return value;
        }
        return fallback;
    };

    // Draw bars if enabled
    if (showBars) {
        const drawBars = (series, className, colorVar, side) => {
            if (!series.length) return;
            barsGroup.selectAll(`.${className}`)
                .data(series).enter().append("rect")
                .attr("class", className)
                .attr("x", margin.left)
                .attr("y", d => rectFor(d, side).y)
                .attr("width", 0).attr("height", d => rectFor(d, side).height)
                .attr("fill", getComputedStyle(document.body).getPropertyValue(colorVar).trim())
                .attr("opacity", 0.7).attr("rx", 2)
                .attr("width", d => Math.max(0, x(getIndividualValue(d)) - margin.left));
        };
        drawBars(buySeries, "buy-bar", "--color-chart-buy-start", "buy");
        drawBars(sellSeries, "sell-bar", "--color-chart-sell-start", "sell");
        if (ghostSeries.length) {
            const ghostColor = cssColor(
                ["--color-chart-ghost", "--color-chart-buy", "--color-chart-buy-start"],
                "#a8c4b6"
            );
            barsGroup.selectAll(".buy-bar-unfilled")
                .data(ghostSeries).enter().append("rect")
                .attr("class", "buy-bar-unfilled")
                .attr("x", margin.left)
                .attr("y", d => rectFor(d, "ghost").y)
                .attr("height", d => rectFor(d, "ghost").height)
                .attr("fill", ghostColor).attr("opacity", 0.34).attr("rx", 2)
                .attr("width", d => Math.max(0, x(getIndividualValue(d)) - margin.left));
        }
    }

    // Mid price guide: quiet solid colour (no dash pattern).
    if (!isSellOnly && !isBuyOnly) {
        const midColor = cssColor(["--color-chart-mid", "--color-border-strong", "--color-text-muted"], "#9aab9f");
        svg.append("line")
            .attr("class", "mid-price-line")
            .attr("x1", margin.left)
            .attr("x2", width - margin.right)
            .attr("y1", y(mid))
            .attr("y2", y(mid))
            .attr("stroke", midColor)
            .attr("stroke-width", 1.25)
            .attr("opacity", 0.55);
    }
    const drawAvgMarker = (price, colorNames, fallback, className) => {
        if (price === null || !Number.isFinite(price) || price <= 0) return;
        const avgY = y(price);
        if (avgY < margin.top || avgY > height - margin.bottom) return;
        const color = cssColor(colorNames, fallback);
        avgLinesGroup.append("line")
            .attr("class", className)
            .attr("x1", margin.left)
            .attr("x2", width - margin.right)
            .attr("y1", avgY)
            .attr("y2", avgY)
            .attr("stroke", color)
            .attr("stroke-width", 1.75)
            .attr("opacity", 0.88);
        avgLinesGroup.append("circle")
            .attr("class", `${className}-cap`)
            .attr("cx", margin.left)
            .attr("cy", avgY)
            .attr("r", 3.25)
            .attr("fill", color)
            .attr("opacity", 0.95);
    };

    // Solid colour averages: buy/sell hue + end caps distinguish them from the mid guide.
    drawAvgMarker(avgBuyPrice, ["--color-chart-buy", "--color-chart-buy-start"], "#599a83", "avg-entry-line");
    if (!isSellOnly && !isBuyOnly) {
        drawAvgMarker(avgSellPrice, ["--color-chart-sell", "--color-chart-sell-start"], "#bd8454", "avg-sell-line");
    }

    // Partial fills: chart-native avg × spent/volume cues (no extra metric cards).
    const partialFill = window.OrderSkewChartPartialFill;
    if (partialFill?.draw) {
        partialFill.draw({
            svg, margin, width, height, x, y, compact,
            buySeries,
            unfilledCount: ghostSeries.length,
            avgBuyPrice,
            isValue,
            isSellOnly,
            fmtPrice,
            fmtAmount,
            cssColor
        });
    }

    // Y-axis (Price) - use actual bar prices so ticks align with bar centers
    // Label as many bar prices as fit without overlapping, always keeping the lowest and highest.
    const minTickGap = 22;
    const tickValues = [];
    let lastY = -Infinity;
    [...uniquePrices].reverse().forEach(price => {
        if (y(price) - lastY >= minTickGap) {
            tickValues.push(price);
            lastY = y(price);
        }
    });
    const lowest = uniquePrices[0];
    if (!tickValues.includes(lowest)) {
        if (y(lowest) - lastY < minTickGap && tickValues.length > 1) tickValues.pop();
        tickValues.push(lowest);
    }

    const yAxis = d3.axisLeft(y)
        .tickValues(tickValues)
        .tickFormat(d => fmtPrice(d));

    svg.append("g")
        .attr("transform", `translate(${margin.left},0)`)
        .call(yAxis)
        .attr("class", "text-[10px]")
        .call(g => g.selectAll("path").attr("stroke", "var(--color-border-strong)"))
        .call(g => g.selectAll("line").attr("stroke", "var(--color-border)").attr("opacity", 0.3))
        .call(g => g.selectAll("text").attr("fill", "var(--color-text-secondary)"));

    // X-axis
    const xAxis = d3.axisBottom(x)
        .ticks(Math.max(2, Math.floor((width - margin.left - margin.right) / 110)))
        .tickFormat(d => Math.abs(d) >= 1000 ? `${isValue ? '$' : ''}${d3.format('.3~s')(d)}` : isValue ? fmtPrice(d) : fmtAmount(d));

    svg.append("g")
        .attr("transform", `translate(0,${height - margin.bottom})`)
        .call(xAxis)
        .attr("class", "text-[10px]")
        .call(g => g.selectAll("path").attr("stroke", "var(--color-border-strong)"))
        .call(g => g.selectAll("line").remove())
        .call(g => g.selectAll("text").attr("fill", "var(--color-text-secondary)"));

    // Phones drop the axis title: the unit button above the chart already names the unit.
    if (!compact) {
        svg.append("text")
            .attr("x", (width + margin.left - margin.right) / 2)
            .attr("y", height - 5)
            .attr("fill", "currentColor")
            .attr("text-anchor", "middle")
            .attr("font-size", "14px")
            .text(isValue ? "Value ($)" : "Quantity");
    }

    // Tooltip and hover zones
    const tooltip = d3.select("#tooltip");
    const allBarsData = [
        ...buySeries.map(d => ({ ...d, isBuy: true, isUnfilled: false, side: "buy" })),
        ...ghostSeries.map(d => ({ ...d, isBuy: true, isUnfilled: true, side: "ghost" })),
        ...sellSeries.map(d => ({ ...d, isBuy: false, isUnfilled: false, side: "sell" }))
    ];

    svg.selectAll(".hover-zone")
        .data(allBarsData)
        .enter()
        .append("rect")
        .attr("class", "hover-zone")
        .attr("x", margin.left)
        .attr("y", d => rectFor(d, d.side).y - 2)
        .attr("width", width - margin.left - margin.right)
        .attr("height", d => rectFor(d, d.side).height + 4)
        .attr("fill", "transparent")
        .style("cursor", "crosshair")
        .on("mouseenter", function(event, d) {
            // Highlight bar
            if (showBars) {
                const barClass = d.isUnfilled ? ".buy-bar-unfilled" : (d.isBuy ? ".buy-bar" : ".sell-bar");
                barsGroup.selectAll(barClass)
                    .filter(bd => bd.price === d.price)
                    .attr("opacity", 1)
                    .attr("stroke", d.isBuy ? "var(--color-chart-buy)" : "var(--color-chart-sell)")
                    .attr("stroke-width", 2);
            }

            // Highlight cumulative area
            if (showCumulative) {
                const areaClass = d.isBuy ? ".buy-cum-area" : ".sell-cum-area";
                areaGroup.selectAll(areaClass)
                    .attr("opacity", 0.6);
            }

            // Show tooltip
            const cumulativeLabel = d.isBuy ? "If Filled To This Rung:" : "Cumulative:";
            const qtyLabel = d.isBuy ? "Qty" : "Vol";
            const avgBuyLine = d.isBuy && Number.isFinite(d.avg) && d.avg > 0
                ? `<div>Avg Buy: ${fmtPrice(d.avg)}</div>`
                : '';
            const avgSellLine = !d.isBuy && Number.isFinite(d.avg) && d.avg > 0
                ? `<div>Avg Sell: ${fmtPrice(d.avg)}</div>`
                : '';
            const sideClass = d.isBuy ? "tooltip-side-buy" : "tooltip-side-sell";
            const html = `
                <div class="tooltip-title ${sideClass}">
                    ${d.isBuy ? "Buy" : "Sell"} Order #${d.rung}${d.isUnfilled ? " (Unfilled)" : ""}
                </div>
                <div>Price: ${fmtPrice(d.price)}</div>
                <div class="tooltip-section">
                    <div class="tooltip-section-label">Individual:</div>
                    <div>Vol: ${fmtAmount(d.individualQty)}</div>
                    <div>Val: ${d.isBuy ? fmtBuyValue(d.individualVal) : fmtPrice(d.individualVal)}</div>
                </div>
                <div class="tooltip-section">
                    <div class="tooltip-section-label">${cumulativeLabel}</div>
                    <div>${qtyLabel}: ${fmtAmount(d.cumulativeQty)}</div>
                    <div>Val: ${fmtPrice(d.cumulativeVal)}</div>
                    ${avgBuyLine}
                    ${avgSellLine}
                </div>
            `;

            tooltip.classed("hidden", false).style("opacity", 1).html(html);

            const box = tooltip.node().getBoundingClientRect();
            let left = event.pageX + 15;
            if (left + box.width > window.innerWidth) left = event.pageX - box.width - 15;
            tooltip.style("left", left + "px").style("top", (event.pageY - 40) + "px");

            // Cursor guide: solid side colour instead of a dashed rule.
            svg.selectAll(".cursor-line").remove();
            svg.append("line")
                .attr("class", "cursor-line")
                .attr("x1", margin.left)
                .attr("x2", width - margin.right)
                .attr("y1", y(d.price))
                .attr("y2", y(d.price))
                .attr("stroke", d.isBuy ? "var(--color-chart-buy)" : "var(--color-chart-sell)")
                .attr("stroke-width", 1.5)
                .attr("opacity", 0.72);
        })
        .on("mousemove", function(event) {
            const box = tooltip.node().getBoundingClientRect();
            let left = event.pageX + 15;
            if (left + box.width > window.innerWidth) left = event.pageX - box.width - 15;
            tooltip.style("left", left + "px").style("top", (event.pageY - 40) + "px");
        })
        .on("mouseleave", function(event, d) {
            if (showBars) {
                const barClass = d.isUnfilled ? ".buy-bar-unfilled" : (d.isBuy ? ".buy-bar" : ".sell-bar");
                const bars = barsGroup.selectAll(barClass).filter(bd => bd.price === d.price);
                if (d.isUnfilled) bars.attr("opacity", 0.34).attr("stroke", "none");
                else bars.attr("opacity", 0.7).attr("stroke", "none");
            }
            if (showCumulative) {
                const areaClass = d.isBuy ? ".buy-cum-area" : ".sell-cum-area";
                areaGroup.selectAll(areaClass)
                    .attr("opacity", 0.4);
            }
            tooltip.classed("hidden", true).style("opacity", 0);
            svg.selectAll(".cursor-line").remove();
        });
}

// Any redraw or cleared chart removes the hover zones, so a tooltip left open by a tap would show the old plan.
function hideDepthTooltip() {
    d3.select("#tooltip").classed("hidden", true).style("opacity", 0);
}

// Expose to global scope
window.drawDepthChart = drawDepthChart;
window.hideDepthTooltip = hideDepthTooltip;
