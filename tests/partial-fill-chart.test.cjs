const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const harness = require('./calculator-harness.cjs');

const loadPartial = () => {
    const context = { window: {}, globalThis: null };
    context.globalThis = context;
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'charts.partial-fill.js'), 'utf8'),
        context
    );
    return context.window.OrderSkewChartPartialFill;
};

const withCumulatives = (ladder) => {
    let cumQty = 0, cumVal = 0;
    return ladder.map(rung => {
        cumQty += rung.assetSize;
        cumVal += rung.netCapital;
        return { ...rung, cumulativeQty: cumQty, cumulativeVal: cumVal, avg: cumVal / cumQty };
    });
};

test('partial overlay gate: only buy/buy-sell with a true subset of fills', () => {
    const { isPartialOverlay } = loadPartial();
    assert.equal(isPartialOverlay({ isSellOnly: false, filledCount: 6, unfilledCount: 4 }), true);
    assert.equal(isPartialOverlay({ isSellOnly: false, filledCount: 10, unfilledCount: 0 }), false);
    assert.equal(isPartialOverlay({ isSellOnly: true, filledCount: 6, unfilledCount: 4 }), false);
    assert.equal(isPartialOverlay({ isSellOnly: false, filledCount: 0, unfilledCount: 4 }), false);
});

test('filled metrics expose avg, spent and collective volume from the deepest filled rung', () => {
    const { filledMetrics, resolveAvg } = loadPartial();
    const plan = harness({ executedRungs: '6' }, 'buy-only').calculate();
    const series = withCumulatives(plan.buyLadder.slice().sort((a, b) => b.price - a.price));
    const metrics = filledMetrics(series);

    assert.ok(metrics);
    assert.equal(metrics.high, plan.buyLadder[0].price);
    assert.equal(metrics.low, plan.buyLadder.at(-1).price);
    assert.ok(Math.abs(metrics.quantity - plan.summary.buyTotalVolume) < 1e-9);
    assert.ok(Math.abs(metrics.spent - plan.summary.buyTotalValue) < 1e-6);
    assert.ok(Math.abs(metrics.chartValue - plan.buyLadder.reduce((s, r) => s + r.netCapital, 0)) < 1e-9);
    assert.ok(Math.abs(metrics.avg - plan.summary.avgBuy) < 1e-9);
    assert.ok(Math.abs(resolveAvg(plan.summary.avgBuy, metrics) - plan.summary.avgBuy) < 1e-9);
    assert.ok(Math.abs(resolveAvg(null, metrics) - plan.summary.avgBuy) < 1e-9);
    assert.equal(filledMetrics([]), null);
});

test('buy-sell partial plans still carry unfilled ghosts for the overlay gate', () => {
    const plan = harness({ executedRungs: '4' }, 'buy-sell').calculate();
    const { isPartialOverlay } = loadPartial();
    assert.equal(plan.isPartialBuy, true);
    assert.equal(plan.buyLadder.length, 4);
    assert.equal(plan.unfilledBuyLadder.length, 6);
    assert.equal(isPartialOverlay({
        isSellOnly: false,
        filledCount: plan.buyLadder.length,
        unfilledCount: plan.unfilledBuyLadder.length
    }), true);
});

test('partial-fill overlay labels keep ≥14px supporting text (AGENTS.md)', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'charts.partial-fill.js'), 'utf8');
    assert.match(source, /const size = 14;/);
    assert.doesNotMatch(source, /compact \? 10 : 11/);
    assert.doesNotMatch(source, /fontSize:\s*1[0-3]\b/);
});

test('chart x-domain keeps filled cumulative when partial overlay is active', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'charts.js'), 'utf8');
    assert.match(source, /partialOverlayActive/);
    assert.match(
        source,
        /\(showCumulative \|\| partialOverlayActive\) \? maxCumulative : 0/
    );
});

const stubSelection = () => {
    const nodes = [];
    const sel = {
        nodes,
        append(tag) {
            const child = stubSelection();
            child.tag = tag;
            nodes.push(child);
            return child;
        },
        attr(key, value) {
            this.attrs = this.attrs || {};
            this.attrs[key] = value;
            return this;
        },
        style(key, value) {
            this.styles = this.styles || {};
            this.styles[key] = value;
            return this;
        },
        text(value) {
            this.content = value;
            return this;
        }
    };
    return sel;
};

test('draw appends band, extent, avg span, node and labels for a partial plan', () => {
    const { draw } = loadPartial();
    const plan = harness({ executedRungs: '4' }, 'buy-only').calculate();
    const buySeries = withCumulatives(plan.buyLadder.slice().sort((a, b) => b.price - a.price));
    const tip = buySeries.at(-1);
    const margin = { top: 10, right: 16, bottom: 26, left: 72 };
    const width = 390;
    const height = 400;
    const xMax = tip.cumulativeQty * 1.1;
    const yMin = Math.min(...buySeries.map(d => d.price)) * 0.9;
    const yMax = Math.max(...buySeries.map(d => d.price)) * 1.1;
    const svg = stubSelection();

    const drawn = draw({
        svg,
        margin,
        width,
        height,
        x: (v) => margin.left + ((v / xMax) * (width - margin.left - margin.right)),
        y: (v) => height - margin.bottom - (((v - yMin) / (yMax - yMin)) * (height - margin.top - margin.bottom)),
        buySeries,
        unfilledCount: plan.unfilledBuyLadder.length,
        avgBuyPrice: plan.summary.avgBuy,
        isValue: false,
        isSellOnly: false,
        fmtPrice: (n) => String(n),
        fmtAmount: (n) => String(n),
        cssColor: () => '#599a83'
    });

    assert.equal(drawn, true);
    const overlay = svg.nodes.find(n => n.attrs?.class === 'partial-fill-overlay');
    assert.ok(overlay);
    const classes = overlay.nodes.map(n => n.attrs?.class).filter(Boolean);
    assert.ok(classes.includes('partial-fill-band'));
    assert.ok(classes.includes('partial-fill-extent'));
    assert.ok(classes.includes('partial-fill-avg-span'));
    assert.ok(classes.includes('partial-fill-node'));
    const labels = overlay.nodes.filter(n => String(n.attrs?.class || '').includes('partial-fill-label'));
    assert.equal(labels.length, 3);
    assert.ok(labels.every(n => n.styles?.['font-size'] === '14px'));
});
