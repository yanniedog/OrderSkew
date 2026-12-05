const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const harness = require('./calculator-harness.cjs');

function fakeButton() {
    const attributes = {}, listeners = [], text = { textContent: '' };
    return {
        attributes, text, click() { listeners.forEach(listener => listener()); },
        addEventListener: (type, listener) => listeners.push(listener),
        setAttribute: (name, value) => { attributes[name] = value; },
        querySelector: () => text
    };
}

function bindCycle(steps, initial) {
    const context = vm.createContext({ window: {} });
    vm.runInContext(fs.readFileSync('main.cycle-toggles.js', 'utf8'), context);
    const button = fakeButton(), activated = [];
    let state = initial;
    const refresh = context.window.OrderSkewCycle.bind(button, {
        name: 'Units', steps, current: () => state, activate: key => { activated.push(key); state = key; }
    });
    return { button, activated, refresh, setState: key => { state = key; } };
}

test('a cycle button announces the current and next state, then activates the next control', () => {
    const steps = [['volume', 'Quantity'], ['value', 'Value']];
    const c = bindCycle(steps, 'volume');
    assert.equal(c.button.attributes['aria-label'], 'Units: Quantity. Activate to switch to Value.');
    assert.equal(c.button.text.textContent, 'Quantity');
    c.button.click();
    assert.deepEqual(c.activated, ['value']);
    assert.equal(c.button.attributes['aria-label'], 'Units: Value. Activate to switch to Quantity.');
    c.button.click();
    assert.deepEqual(c.activated, ['value', 'volume']);
});

test('a three-step cycle wraps and external state changes refresh the announcement', () => {
    const steps = [['buy-only', 'Buy only'], ['buy-sell', 'Buy and sell'], ['sell-only', 'Sell only']];
    const c = bindCycle(steps, 'sell-only');
    assert.equal(c.button.attributes['aria-label'], 'Units: Sell only. Activate to switch to Buy only.');
    c.setState('buy-sell');
    c.refresh();
    assert.equal(c.button.attributes['aria-label'], 'Units: Buy and sell. Activate to switch to Sell only.');
});

test('a missing cycle button is ignored so the desktop-only markup still works', () => {
    const context = vm.createContext({ window: {} });
    vm.runInContext(fs.readFileSync('main.cycle-toggles.js', 'utf8'), context);
    const refresh = context.window.OrderSkewCycle.bind(null, { name: 'x', steps: [['a', 'A']], current: () => 'a', activate() {} });
    assert.equal(typeof refresh, 'function');
});

test('every cycle button keeps its underlying controls and ids', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    for (const id of ['view-chart', 'view-orders', 'chart-unit-volume', 'chart-unit-value', 'view-cycle', 'chart-unit-cycle', 'chart-mode-cycle'])
        assert.match(html, new RegExp(`id="${id}"`));
    for (const id of ['view-cycle', 'chart-unit-cycle', 'chart-mode-cycle'])
        assert.match(html, new RegExp(`<button id="${id}"[^>]*class="[^"]*cycle-button[^"]*"[^>]*aria-label="[^"]+Activate to switch to`));
    const events = fs.readFileSync('main.events.chart.js', 'utf8');
    assert.match(events, /Chart units/);
    assert.match(fs.readFileSync('main.panels.js', 'utf8'), /name: 'Results view'/);
});

test('phones show cycle buttons and the two-pane layout shows the segmented controls', () => {
    const css = fs.readFileSync('workspace.layout.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(css, /\.view-switch, \.chart-unit \{ display:none; \}/);
    const twoPane = css.slice(css.indexOf('@media (min-width:981px), (min-width:600px) and (max-height:660px)'));
    assert.match(twoPane, /\.view-switch, \.chart-unit \{ display:flex; \}/);
    assert.match(twoPane, /#view-cycle, #chart-unit-cycle \{ display:none; \}/);
});

test('sell-only prefills an untouched quantity from the buy plan volume', () => {
    const plan = harness({ startCap: 1000 }, 'buy-sell').calculate();
    const bought = plan.summary.buyTotalVolume;
    const { Calculator } = harness();
    for (const held of ['', '0', '0.0'])
        assert.equal(Calculator.suggestSellQuantity({ held, previous: null, plan }), String(Number(bought.toPrecision(10))));
    assert.equal(Calculator.suggestSellQuantity({ held: '12', previous: null, plan }), null);
    assert.equal(Calculator.suggestSellQuantity({ held: '', previous: null, plan: null }), null);
});

test('a quantity the app prefilled follows a changed buy plan, but an edited one does not', () => {
    const { Calculator } = harness();
    const small = harness({ startCap: 1000 }, 'buy-only').calculate();
    const large = harness({ startCap: 9000 }, 'buy-only').calculate();
    const first = Calculator.suggestSellQuantity({ held: '0', previous: null, plan: small });
    const second = Calculator.suggestSellQuantity({ held: first, previous: first, plan: large });
    assert.equal(second, String(Number(large.summary.buyTotalVolume.toPrecision(10))));
    assert.notEqual(second, first);
    assert.equal(Calculator.suggestSellQuantity({ held: '5', previous: first, plan: large }), null);
});


test('brand mark and favicon match buy-side skew (short near first order, longer toward the lowest)', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    const brandSymbol = html.match(/<span class="brand-symbol">([\s\S]*?)<\/span>/);
    assert.ok(brandSymbol, 'brand-symbol element missing');
    const brandSvg = brandSymbol[1];
    assert.match(brandSvg, /<svg[\s\S]*path d="M4 4h5M4 9h9M4 14h13M4 19h16"/);
    assert.doesNotMatch(brandSvg, /path d="M4 19h5M4 14h9M4 9h13M4 4h16"/);
    assert.match(html, /rel="icon"[^>]*M8 6h5M8 12h9M8 18h13M8 24h16/);
});

test('the first order is named consistently and the dial label fits its column', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.doesNotMatch(html, /[Rr]eference price/);
    assert.match(html, /<label for="current_price">First order<\/label>/);
    assert.match(html, /<label for="current_price_sell">First order<\/label>/);
    assert.match(html, /<label for="buy_floor">Lowest order<\/label>/);
    assert.match(html, /<label for="sell_ceiling">Highest order<\/label>/);
    assert.match(fs.readFileSync('main.accessibility.js', 'utf8'), /current_price: 'First order',\s+current_price_sell: 'First order'/);
    assert.match(fs.readFileSync('main.mobile-dial.js', 'utf8'), /\['price', 'First order', 'current_price'\]/);
    const css = fs.readFileSync('workspace.mobile-controls.css', 'utf8');
    assert.match(css, /grid-template-columns:112px minmax\(0,1fr\)/);
    assert.match(css, /white-space:nowrap/);
});

test('phone chrome stays compact and the chart keeps one mode-independent size', () => {
    const responsive = fs.readFileSync('workspace.responsive.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(responsive, /\.metrics-grid \{ grid-template-columns:repeat\(3,minmax\(0,1fr\)\); grid-template-rows:repeat\(2,38px\);/);
    assert.doesNotMatch(responsive, /buy-only-mode-active \.metrics-grid/);
    assert.match(responsive, /body\.buy-only-mode-active \.metric\.buy-only-fill \{ display:flex; \}/);
    assert.match(responsive, /\.chart-footnote \{ position:absolute; width:1px; height:1px;/);
    assert.match(responsive, /\.chart-toolbar, \.chart-legend \{ flex-wrap:nowrap; \}/);
    const html = fs.readFileSync('index.html', 'utf8');
    assert.equal((html.match(/class="metric buy-only-fill"/g) || []).length, 2);
    assert.match(fs.readFileSync('workspace.results.css', 'utf8'), /\.metric\.buy-only-fill \{ display:none; \}/);
    assert.match(fs.readFileSync('workspace.layout.css', 'utf8'), /#depth-wrapper \{ flex:1 1 auto; height:auto; min-height:140px; \}/);
    const dock = fs.readFileSync('workspace.mobile-controls.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(dock, /height:110px; padding-block:33px;/);
    assert.match(dock, /@media\(max-width:700px\) \{ \.mobile-controls summary \{ position:absolute;/);
    assert.match(dock, /grid-template-rows:52px;/);
    assert.match(fs.readFileSync('main.mobile-workspace.js', 'utf8'), /\+ 16px \+ env\(safe-area-inset-bottom\)/);
    const charts = fs.readFileSync('charts.js', 'utf8');
    assert.match(charts, /const compact = !!window\.matchMedia\?\.\('\(max-width:700px\)'\)\.matches;/);
    assert.match(charts, /if \(!compact\) \{\s+svg\.append\("text"\)/);
});

test('phones keep the stats on one row and move chart commentary out of the chart view', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    const responsive = fs.readFileSync('workspace.responsive.css', 'utf8');
    const ui = fs.readFileSync('main.ui.js', 'utf8');
    assert.match(html, /class="metric metric-detail"><p><span class="metric-full">Asset quantity/);
    assert.match(html, /class="metric metric-detail"><p><span class="metric-full">Total fees/);
    assert.match(responsive, /@media\(max-width:700px\) \{[\s\S]*\.chart-footnote \{ display:none; \}/);
    assert.match(html, /id="orders-summary-quantity"/);
    assert.match(ui, /'orders-summary-fees': Utils\.fmtCurrDisplay\(s\.totalFees\)/);
    assert.match(html, /Projected profit assumes every order fills and includes all trading fees\./);
    assert.match(html, /Sell-only plans need an Average Cost Basis\./);
});
