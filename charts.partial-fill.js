// Chart-native cues for partial buy fills: avg entry × collective spent/volume.
(function (root) {
    const isPartialOverlay = ({ isSellOnly, filledCount, unfilledCount }) =>
        !isSellOnly && filledCount > 0 && unfilledCount > 0;

    const filledMetrics = (buySeries = []) => {
        if (!buySeries.length) return null;
        const tip = buySeries[buySeries.length - 1];
        const quantity = tip.cumulativeQty;
        const chartValue = tip.cumulativeVal;
        // Capital includes fees (matches the stats "Capital spent"); chart value mode stays on net.
        const spent = buySeries.reduce(
            (sum, d) => sum + (Number.isFinite(d.capital) ? d.capital : (d.netCapital || 0)),
            0
        );
        if (!(quantity > 0) || !(chartValue > 0)) return null;
        return {
            high: Math.max(...buySeries.map(d => d.price)),
            low: Math.min(...buySeries.map(d => d.price)),
            quantity,
            chartValue,
            spent: spent > 0 ? spent : chartValue,
            avg: tip.avg
        };
    };

    const resolveAvg = (avgBuyPrice, metrics) => {
        if (avgBuyPrice !== null && Number.isFinite(avgBuyPrice) && avgBuyPrice > 0) return avgBuyPrice;
        return Number.isFinite(metrics?.avg) && metrics.avg > 0 ? metrics.avg : null;
    };

    const appendText = (group, { fill, opacity, fontSize, fontWeight, ...attrs }, text) => {
        const node = group.append('text');
        Object.entries(attrs).forEach(([key, value]) => node.attr(key, value));
        // Inline styles beat #depth-chart text { fill/font-size } rules.
        if (fill != null) node.style('fill', fill);
        if (opacity != null) node.style('opacity', opacity);
        if (fontSize != null) node.style('font-size', `${fontSize}px`);
        if (fontWeight != null) node.style('font-weight', fontWeight);
        node.text(text);
        return node;
    };

    const drawBandAndGuides = (group, { margin, height, color, yTop, yBottom, cumX, avgY }) => {
        const bandTop = Math.min(yTop, yBottom) - 4;
        const bandBottom = Math.max(yTop, yBottom) + 4;
        group.append('rect')
            .attr('class', 'partial-fill-band')
            .attr('x', margin.left)
            .attr('y', bandTop)
            .attr('width', Math.max(0, cumX - margin.left))
            .attr('height', Math.max(0, bandBottom - bandTop))
            .attr('fill', color)
            .attr('opacity', 0.1)
            .attr('rx', 3);
        group.append('line')
            .attr('class', 'partial-fill-extent')
            .attr('x1', cumX).attr('x2', cumX)
            .attr('y1', bandTop)
            .attr('y2', height - margin.bottom)
            .attr('stroke', color)
            .attr('stroke-width', 1.5)
            .attr('opacity', 0.55);
        group.append('line')
            .attr('class', 'partial-fill-extent-tick')
            .attr('x1', cumX).attr('x2', cumX)
            .attr('y1', height - margin.bottom)
            .attr('y2', height - margin.bottom + 5)
            .attr('stroke', color)
            .attr('stroke-width', 2)
            .attr('opacity', 0.9);
        group.append('line')
            .attr('class', 'partial-fill-avg-span')
            .attr('x1', margin.left).attr('x2', cumX)
            .attr('y1', avgY).attr('y2', avgY)
            .attr('stroke', color)
            .attr('stroke-width', 2.25)
            .attr('opacity', 0.8);
        group.append('circle')
            .attr('class', 'partial-fill-node')
            .attr('cx', cumX).attr('cy', avgY)
            .attr('r', 4)
            .attr('fill', color)
            .attr('stroke', 'var(--color-card)')
            .attr('stroke-width', 1.5)
            .attr('opacity', 0.95);
        return bandTop;
    };

    const drawLabels = (group, {
        margin, width, height, color, avgY, cumX, bandTop,
        avgLabel, spentLabel, volumeLabel, isValue
    }) => {
        // AGENTS.md: supporting text ≥14px; reflow placement instead of shrinking.
        const size = 14;
        const line = 16;
        const avgAbove = avgY - margin.top > line + 4;
        appendText(group, {
            class: 'partial-fill-label',
            x: margin.left + 6,
            y: avgAbove ? avgY - 6 : avgY + line,
            fill: color,
            fontSize: size,
            fontWeight: 600
        }, `Avg ${avgLabel}`);

        const primaryTag = isValue ? 'Spent' : 'Vol';
        const primary = isValue ? spentLabel : volumeLabel;
        const primaryY = bandTop > margin.top + line + 2 ? bandTop - 6 : bandTop + line;
        const primaryAnchor = cumX - margin.left > 96 ? 'end' : 'start';
        appendText(group, {
            class: 'partial-fill-label',
            x: primaryAnchor === 'end' ? cumX - 6 : cumX + 6,
            y: primaryY,
            'text-anchor': primaryAnchor,
            fill: color,
            fontSize: size,
            fontWeight: 600
        }, `${primaryTag} ${primary}`);

        const secondary = isValue ? `Vol ${volumeLabel}` : `Spent ${spentLabel}`;
        const roomRight = width - margin.right - cumX > 100;
        // Keep secondary clear of the Avg label (opposite side of the avg span).
        const secondaryY = avgAbove
            ? Math.min(height - margin.bottom - 4, avgY + line)
            : Math.max(margin.top + line, avgY - 6);
        appendText(group, {
            class: 'partial-fill-label partial-fill-label-secondary',
            x: roomRight ? cumX + 8 : cumX - 8,
            y: secondaryY,
            'text-anchor': roomRight ? 'start' : 'end',
            fill: color,
            fontSize: size,
            opacity: 0.92
        }, secondary);
    };

    const draw = (ctx) => {
        const {
            svg, margin, width, height, x, y, buySeries, unfilledCount,
            avgBuyPrice, isValue, isSellOnly, fmtPrice, fmtAmount, cssColor
        } = ctx;
        if (!isPartialOverlay({
            isSellOnly,
            filledCount: buySeries?.length || 0,
            unfilledCount: unfilledCount || 0
        })) return false;

        const metrics = filledMetrics(buySeries);
        const avg = resolveAvg(avgBuyPrice, metrics);
        if (!metrics || avg === null) return false;

        const cumMetric = isValue ? metrics.chartValue : metrics.quantity;
        const avgY = y(avg);
        const cumX = x(cumMetric);
        if (avgY < margin.top || avgY > height - margin.bottom) return false;
        if (cumX <= margin.left || cumX > width - margin.right) return false;

        const color = cssColor(
            ['--color-chart-buy', '--color-chart-buy-start'],
            '#599a83'
        );
        const group = svg.append('g')
            .attr('class', 'partial-fill-overlay')
            .attr('pointer-events', 'none');
        const yTop = y(metrics.high);
        const yBottom = y(metrics.low);
        const bandTop = drawBandAndGuides(group, {
            margin, height, color, yTop, yBottom, cumX, avgY
        });
        drawLabels(group, {
            margin, width, height, color, avgY, cumX, bandTop,
            avgLabel: fmtPrice(avg),
            spentLabel: fmtPrice(metrics.spent),
            volumeLabel: fmtAmount(metrics.quantity),
            isValue
        });
        return true;
    };

    root.OrderSkewChartPartialFill = {
        isPartialOverlay,
        filledMetrics,
        resolveAvg,
        draw
    };
})(typeof window !== 'undefined' ? window : globalThis);
