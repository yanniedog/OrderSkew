const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const DOCK_QUERY = '(min-width:981px) and (min-height:661px)';
const squash = file => fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ');

function dockScript({ stored, blocked } = {}) {
    const classes = new Set(), attributes = {}, storage = new Map(stored ? [['orderskew_v2_settings_pane', stored]] : []);
    const button = Object.assign(new EventTarget(), { setAttribute: (name, value) => { attributes[name] = value; } });
    const grid = { classList: {
        contains: name => classes.has(name),
        toggle: (name, on) => { on ? classes.add(name) : classes.delete(name); },
    } };
    const elements = { 'desktop-settings-toggle': button, 'main-content-grid': grid };
    let ready;
    vm.runInNewContext(fs.readFileSync('main.desktop-dock.js', 'utf8'), {
        CONSTANTS: { STORAGE_PREFIX: 'orderskew_v2_' },
        localStorage: blocked ? { getItem: blocked, setItem: blocked }
            : { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
        document: { getElementById: id => elements[id], addEventListener: (name, callback) => { ready = callback; } },
    });
    ready();
    return { button, classes, attributes, storage };
}

test('the all-settings toggle opens and closes the form pane and remembers the choice', () => {
    const h = dockScript();
    assert.equal(h.classes.has('settings-open'), false);
    assert.equal(h.attributes['aria-expanded'], 'false');
    h.button.dispatchEvent(new Event('click'));
    assert.equal(h.classes.has('settings-open'), true);
    assert.equal(h.attributes['aria-expanded'], 'true');
    assert.equal(h.storage.get('orderskew_v2_settings_pane'), 'open');
    h.button.dispatchEvent(new Event('click'));
    assert.equal(h.classes.has('settings-open'), false);
    assert.equal(h.storage.get('orderskew_v2_settings_pane'), 'closed');
    assert.equal(dockScript({ stored: 'open' }).classes.has('settings-open'), true);
});

test('blocked storage leaves the toggle working', () => {
    const h = dockScript({ blocked: () => { throw new Error('blocked'); } });
    h.button.dispatchEvent(new Event('click'));
    assert.equal(h.attributes['aria-expanded'], 'true');
});

test('wide screens reuse the phone dock and stats strip under one shared query', () => {
    const desktop = squash('workspace.desktop.css'), responsive = squash('workspace.responsive.css');
    assert.ok(desktop.includes(`@media ${DOCK_QUERY} {`), 'workspace.desktop.css must define the dock layout');
    assert.ok(responsive.includes(`@media(max-width:700px), ${DOCK_QUERY} {`), 'the stats strip must use the same dock query');
    assert.match(desktop, /#main-content-grid:not\(\.settings-open\) #config-column \{ display:none; \}/);
    assert.match(desktop, /\.workspace-footer \{ display:none; \}/);
});

test('the dock styles are shared with phones and only hidden on short landscape screens', () => {
    const css = squash('workspace.mobile-controls.css');
    assert.doesNotMatch(css, /@media\(max-width:980px\) \{/);
    assert.match(css, /@media\(min-width:600px\) and \(max-height:660px\) \{ \.mobile-controls:not\(\[hidden\]\) \{ display:none; \} \}/);
    assert.match(css, /\.desktop-settings-toggle \{ display:none; \}/);
});

test('the dock summary hosts the settings toggle and the script ships with the page', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.match(html, /<summary>Adjust plan .*<button id="desktop-settings-toggle"[^>]*aria-controls="config-column" aria-expanded="false">All settings<\/button><\/summary>/);
    assert.match(html, /calculator-assets\/main\.desktop-dock\.[a-f0-9]{12}\.js/);
    assert.ok(html.indexOf('main.mobile-controls.') < html.indexOf('main.desktop-dock.'));
});
