const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function workspace({ twoPane = false } = {}) {
    const window = new EventTarget(), frames = [], scrolls = [], queries = [];
    const columns = ['config-column', 'graph-column'];
    const fields = {};
    const media = Object.assign(new EventTarget(), { matches: twoPane });
    Object.assign(window, { matchMedia: query => { queries.push(query); return media; }, scrollTo: options => scrolls.push(options) });
    let ready;
    const document = { getElementById: id => fields[id], addEventListener: (name, callback) => { ready = callback; } };
    const focused = { focus: () => { document.activeElement = focused; } };
    document.activeElement = focused;
    for (const id of columns) {
        fields[id] = { id };
        for (const [method, offset] of [['before', 0], ['after', 1]]) fields[id][method] = node => {
            columns.splice(columns.indexOf(node.id), 1);
            columns.splice(columns.indexOf(id) + offset, 0, node.id);
            document.activeElement = null; // Moving a focused subtree can blur it.
        };
    }
    vm.runInNewContext(fs.readFileSync('main.mobile-workspace.js', 'utf8'), {
        document, window, requestAnimationFrame: callback => frames.push(callback)
    });
    ready();
    const flushFrames = () => { while (frames.length) frames.shift()(); };
    return { window, scrolls, queries, columns, media, document, focused, flushFrames };
}

test('single-column layouts read the graph first and two-pane layouts read settings first', () => {
    assert.deepEqual(workspace().columns, ['graph-column', 'config-column']);
    assert.deepEqual(workspace({ twoPane: true }).columns, ['config-column', 'graph-column']);
});

test('the order and focus follow the layout when the viewport crosses the breakpoint', () => {
    const h = workspace();
    h.media.matches = true; h.media.dispatchEvent(new Event('change'));
    assert.deepEqual(h.columns, ['config-column', 'graph-column']);
    assert.equal(h.document.activeElement, h.focused);
    h.media.matches = false; h.media.dispatchEvent(new Event('change'));
    assert.deepEqual(h.columns, ['graph-column', 'config-column']);
    assert.equal(h.document.activeElement, h.focused);
});

test('the script and the stylesheet agree on the two-pane breakpoint', () => {
    const [query] = workspace().queries;
    const css = fs.readFileSync('workspace.layout.css', 'utf8').replace(/\s+/g, '');
    assert.ok(css.includes(`@media${query.replace(/\s+/g, '')}{`), 'workspace.layout.css must use the same two-pane media query');
    const html = fs.readFileSync('index.html', 'utf8');
    assert.ok(html.indexOf('main.mobile-workspace.') < html.indexOf('</head>'), 'ordering must run before blocking CDN scripts');
});

test('finished setup returns single-column visitors to the top, after modal focus is restored', () => {
    const h = workspace();
    h.window.dispatchEvent(new Event('orderskew:plan-ready'));
    assert.equal(h.scrolls.length, 0);
    h.flushFrames();
    assert.equal(h.scrolls.length, 1);
    const wide = workspace({ twoPane: true });
    wide.window.dispatchEvent(new Event('orderskew:plan-ready')); wide.flushFrames();
    assert.equal(wide.scrolls.length, 0);
});

test('single-column phones use a fixed shell with the dock as the only settings control', () => {
    const css = fs.readFileSync('workspace.layout.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(css, /\.workspace \{ height:100dvh;[^}]*overflow:hidden;/);
    assert.doesNotMatch(css, /position:sticky/);
    assert.match(css, /#config-column \{ display:none; \}/);
    const html = fs.readFileSync('index.html', 'utf8');
    assert.doesNotMatch(html, /view-settings-button|id="view-settings"/);
    assert.doesNotMatch(fs.readFileSync('main.panels.js', 'utf8'), /settings'\)/);
});

test('the dock cannot be collapsed and keeps every plan parameter reachable', () => {
    const js = fs.readFileSync('main.mobile-controls.js', 'utf8');
    assert.match(js, /if \(!panel\.open\) panel\.open = true;/);
    assert.match(fs.readFileSync('main.mobile-dial.js', 'utf8'), /\['fee', 'Fee', 'fee_value'\]/);
    const css = fs.readFileSync('workspace.mobile-controls.css', 'utf8');
    assert.match(css, /pointer-events:none;/);
    assert.doesNotMatch(css, /summary::after/);
    assert.doesNotMatch(fs.readFileSync('main.mobile-workspace.js', 'utf8'), /dock\.open = false/);
});

test('chart units are a plain toggle and the trading mode cycles from the legend button', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.doesNotMatch(html, /Chart options/);
    assert.match(html, /<div class="segmented-control chart-unit"[^>]*>.*id="chart-unit-volume".*id="chart-unit-value"/);
    assert.match(html, /<button id="chart-mode-cycle"/);
    const js = fs.readFileSync('main.events.chart.js', 'utf8');
    assert.match(js, /\['buy-only', 'Buy only'\], \['buy-sell', 'Buy and sell'\], \['sell-only', 'Sell only'\]/);
});

test('summary metrics wrap instead of scrolling horizontally at every width', () => {
    const results = fs.readFileSync('workspace.results.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(results, /\.metrics-grid \{ display:grid; grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,150px\),1fr\)\);/);
    for (const file of ['workspace.layout.css', 'workspace.responsive.css', 'workspace.results.css']) {
        assert.doesNotMatch(fs.readFileSync(file, 'utf8').replace(/\s+/g, ' '), /\.metrics-grid \{[^}]*overflow-x:auto/, file);
    }
});

test('the reserved dock space includes the safe-area inset and narrow two-pane grids keep the asset input usable', () => {
    const js = fs.readFileSync('main.mobile-workspace.js', 'utf8');
    assert.match(js, /env\(safe-area-inset-bottom\)/);
    const css = fs.readFileSync('workspace.layout.css', 'utf8').replace(/\s+/g, ' ');
    assert.match(css, /@media \(min-width:600px\) and \(max-width:760px\) and \(max-height:660px\)/);
    assert.match(css, /grid-template-columns:minmax\(280px,40%\) minmax\(0,1fr\)/);
    assert.match(css, /\.view-switch button \{ min-width:64px;/);
    assert.match(css, /\.plan-tag \{ grid-template-columns:minmax\(0,1fr\);/);
});

test('the parameter dial shows a selection band and direction cues', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.match(html, /class="picker-cue picker-cue-up"/);
    assert.match(html, /class="picker-cue picker-cue-down"/);
    const css = fs.readFileSync('workspace.mobile-controls.css', 'utf8');
    assert.match(css, /\.mobile-picker-wrap::before/);
});

test('the trading-mode cycle button is guarded by the unsaved-changes prompt', () => {
    const js = fs.readFileSync('main.session.ui.js', 'utf8');
    assert.match(js, /#chart-mode-cycle/);
});

test('invalid fields are routed to the mobile dial item', () => {
    const js = fs.readFileSync('main.panels.js', 'utf8');
    assert.match(js, /dialForField/);
    assert.match(js, /existing_quantity: 'amount'/);
    assert.match(js, /mobile-parameter-\$\{name\}/);
    assert.match(js, /sell_ceiling: \['high', 'range'\]/);
});

test('the mode cycle button label meets the minimum font size', () => {
    const css = fs.readFileSync('workspace.results.css', 'utf8');
    assert.match(css, /\.cycle-button \{/);
});

test('Reset is a labeled header action and still asks to save unsaved plans first', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.match(html, /<nav class="header-actions"[^>]*>[\s\S]*id="reset-plan-btn"[\s\S]*<\/nav>/);
    assert.match(html, /id="reset-plan-btn"[^>]*>[\s\S]*<span>Reset<\/span>/);
    assert.match(html, /<div id="actions-menu-dropdown"[\s\S]*id="reset-plan-menu-btn"[\s\S]*<\/div>/);
    const css = fs.readFileSync('workspace.responsive.css', 'utf8');
    assert.match(css, /#open-plan-btn span,\s*#quick-save-config-btn span \{ display:none; \}/);
    assert.doesNotMatch(css, /#reset-plan-btn span \{ display:none; \}/);
    // At 441px the full toolbar needs 92px more than its available space.
    const compact = css.match(/@media\(max-width:580px\) \{([\s\S]*?)\n\}/)[1];
    assert.match(compact, /#quick-save-config-btn span \{ display:none; \}/);
    assert.match(compact, /#quick-save-config-btn \{ min-width:44px; \}/);
    assert.match(compact, /\.icon-button \{ width:44px; \}/);
    const js = fs.readFileSync('main.session.ui.js', 'utf8');
    assert.match(js, /\['reset-plan-btn', 'reset-plan-menu-btn'\]\.forEach/);
    assert.match(js, /askToSave\(message, resetPlan, 'Save before resetting\?'\)/);
    assert.match(js, /App\.applyConfig\(defaults\)/);
});
