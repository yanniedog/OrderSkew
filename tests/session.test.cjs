const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./calculator-harness.cjs');

function setup(fields, mode) {
    const h = harness(fields, mode);
    for (const file of ['main.config.js', 'main.session.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), h.context);
    }
    return { ...h, Config: h.context.window.OrderSkewConfig, Session: h.context.window.OrderSkewSession };
}
const savedAt = new Date(2026, 11, 4, 9, 5, 7);

test('saved file names start with orderskew and carry the asset and local date and time', () => {
    const { Config } = setup();
    assert.equal(Config.fileName('BTC', savedAt), 'orderskew_BTC_20261204-090507.json');
    assert.equal(Config.fileName('  eth / usdt  ', savedAt), 'orderskew_eth-usdt_20261204-090507.json');
    assert.equal(Config.fileName('BRK.B', new Date(2027, 0, 2, 23, 59, 1)), 'orderskew_BRK-B_20270102-235901.json');
});

test('asset names are trimmed, bounded and cannot escape the file name', () => {
    const { Config } = setup();
    assert.equal(Config.sanitizeAsset('  Bitcoin \n  Cash  '), 'Bitcoin Cash');
    assert.equal(Config.sanitizeAsset('x'.repeat(100)).length, 40);
    assert.equal(Config.sanitizeAsset(undefined), '');
    const slug = Config.assetSlug('../../etc\\passwd:*?"<>|');
    assert.match(slug, /^[A-Za-z0-9-]+$/);
    assert.match(Config.fileName('../../x', savedAt), /^orderskew_[A-Za-z0-9-]+_\d{8}-\d{6}\.json$/);
    assert.equal(Config.assetSlug('\u6BD4\u7279\u5E01'), 'asset');
    assert.equal(Config.assetSlug('Caf\u00E9'), 'Cafe');
});

test('saved JSON embeds the asset and an ISO timestamp, and restores both', () => {
    const h = setup({ rungsInput: 7 });
    const config = h.Config.capture(h.els, { asset: ' ETH ', savedAt });
    assert.equal(config.version, 2);
    assert.equal(config.asset, 'ETH');
    assert.equal(config.savedAt, savedAt.toISOString());
    const parsed = h.Config.parse(JSON.stringify(config));
    assert.equal(parsed.asset, 'ETH');
    assert.equal(parsed.savedAt, savedAt.toISOString());
    assert.equal(parsed.numberOfRungs, '7');
    assert.equal(JSON.stringify(parsed), JSON.stringify(config));
});

test('files saved before asset tracking still load, and unusable metadata is dropped', () => {
    const h = setup();
    const legacy = h.Config.capture(h.els);
    assert.equal('asset' in legacy, false);
    const parsed = h.Config.parse(JSON.stringify(legacy));
    assert.equal('asset' in parsed, false);
    assert.equal('savedAt' in parsed, false);
    for (const bad of [{ asset: 42, savedAt: 'not a date' }, { asset: '   ', savedAt: 12 }, { savedAt: '' }]) {
        const result = h.Config.parse(JSON.stringify({ ...legacy, ...bad }));
        assert.equal('asset' in result, false);
        assert.equal('savedAt' in result, false);
    }
});

test('saving downloads the named file and reports what was embedded', () => {
    const h = setup({}, 'buy-only');
    const downloads = [];
    h.context.URL = { createObjectURL: blob => `blob:${blob.parts.join('')}`, revokeObjectURL() {} };
    h.context.Blob = class { constructor(parts) { this.parts = parts; } };
    h.context.document = {
        createElement: () => ({ click() { downloads.push({ name: this.download, href: this.href }); }, remove() {} }),
        body: { appendChild() {} }
    };
    h.context.window.OrderSkewModules.attachConfigMethods(h.App, h.els);
    const info = h.App.saveConfig('  SOL ', savedAt);
    assert.deepEqual({ ...info }, { fileName: 'orderskew_SOL_20261204-090507.json', savedAt: savedAt.toISOString(), asset: 'SOL' });
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].name, info.fileName);
    const saved = JSON.parse(downloads[0].href.slice('blob:'.length));
    assert.equal(saved.asset, 'SOL');
    assert.equal(saved.savedAt, savedAt.toISOString());
    assert.equal(saved.tradingMode, 'buy-only');
});

test('a fresh plan is clean and any edit makes it unsaved', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    assert.equal(session.hasUnsavedChanges('plan-a'), false);
    assert.equal(session.shouldPromptOnLeave('plan-a'), false);
    assert.equal(session.hasUnsavedChanges('plan-b'), true);
    assert.equal(session.shouldPromptOnLeave('plan-b'), true);
});

test('saving clears the unsaved state until the plan changes again', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    session.markSaved('plan-b');
    assert.equal(session.hasUnsavedChanges('plan-b'), false);
    assert.equal(session.shouldPromptOnLeave('plan-b'), false);
    assert.equal(session.hasUnsavedChanges('plan-c'), true);
    assert.equal(session.shouldPromptOnLeave('plan-c'), true);
    assert.equal(session.hasUnsavedChanges('plan-a'), true, 'returning to the initial plan is still unsaved after a save');
});

test('copying or viewing orders makes the next change require a save first', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    assert.equal(session.needsSaveBeforeChange('plan-a'), false);
    session.expose('plan-a');
    assert.equal(session.needsSaveBeforeChange('plan-a'), true);
    assert.equal(session.shouldPromptOnLeave('plan-a'), true, 'an exposed unsaved plan prompts on leave');
});

test('saving or continuing without saving ends the save-first requirement', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    session.expose('plan-a');
    session.markSaved('plan-a');
    assert.equal(session.needsSaveBeforeChange('plan-a'), false);
    assert.equal(session.shouldPromptOnLeave('plan-a'), false);
    session.expose('plan-a');
    assert.equal(session.needsSaveBeforeChange('plan-a'), false, 'a saved plan needs no save');
    const other = Session.create('plan-a');
    other.expose('plan-a');
    other.acknowledge();
    assert.equal(other.needsSaveBeforeChange('plan-a'), false);
    other.expose('plan-a');
    assert.equal(other.needsSaveBeforeChange('plan-a'), true, 'a later copy asks again');
});

test('exposure applies only to the plan that was copied', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    session.expose('plan-b');
    assert.equal(session.needsSaveBeforeChange('plan-c'), false);
    assert.equal(session.needsSaveBeforeChange('plan-b'), true);
});

test('loading a file marks that plan as the saved baseline', () => {
    const { Session } = setup();
    const session = Session.create('plan-a');
    session.expose('plan-a');
    session.markSaved('loaded-plan');
    assert.equal(session.needsSaveBeforeChange('loaded-plan'), false);
    assert.equal(session.hasUnsavedChanges('loaded-plan'), false);
    assert.equal(session.hasUnsavedChanges('loaded-plan-edited'), true);
});
