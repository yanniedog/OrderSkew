// Versioned settings files, validated before any form field is changed.
(function () {
    const fields = {
        startingCapital: 'startCap', currentPrice: 'currPrice', existingQuantity: 'existQty',
        existingAvgPrice: 'existAvg', numberOfRungs: 'rungsInput', skewValue: 'skew',
        depth: 'depthInput', buyFloor: 'buyFloor', sellCeiling: 'sellCeiling',
        feeValue: 'feeValue', feeType: 'feeType', feeSettlement: 'feeSettlement',
        spacingMode: 'spacingMode', priceRangeMode: 'priceRangeMode'
    };
    const choices = { tradingMode: ['buy-only', 'sell-only', 'buy-sell'],
        feeType: ['percent', 'fixed'], feeSettlement: ['netted', 'external'],
        spacingMode: ['absolute', 'relative', 'fibonacci'], priceRangeMode: ['width', 'floor', 'fibonacci'] };
    const MAX_ASSET_LENGTH = 40;
    const pad = (n, width = 2) => String(n).padStart(width, '0');
    const Config = {
        capture: (els, meta) => {
            const executed = Utils.stripCommas(els.executedRungs?.value || '').trim();
            return { version: 2, tradingMode: State.tradingMode,
                ...Object.fromEntries(Object.entries(fields).map(([key, ref]) => [key, Utils.stripCommas(els[ref]?.value)])),
                ...(els.priceRangeMode?.value === 'fibonacci' ? { depth: els.fibLevel.value } : {}),
                ...(els.skewMode?.value === 'fibonacci' ? { skewMode: 'fibonacci' } : {}),
                ...(executed ? { executedRungs: executed } : {}),
                ...(State.tradingMode === 'buy-sell' && State.frozenBuys ? { filledBuyPlan: { ...State.frozenBuys } } : {}),
                ...(meta ? { asset: Config.sanitizeAsset(meta.asset), savedAt: meta.savedAt.toISOString() } : {}) };
        },
        sanitizeAsset: text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_ASSET_LENGTH).trim(),
        assetSlug: text => Config.sanitizeAsset(text).normalize('NFKD').replace(/[^\x00-\x7f]/g, '')
            .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'asset',
        timestamp: date => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-`
            + `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
        fileName: (asset, date) => `orderskew_${Config.assetSlug(asset)}_${Config.timestamp(date)}.json`,
        parseMeta: config => {
            const meta = {};
            if (typeof config.asset === 'string' && Config.sanitizeAsset(config.asset)) meta.asset = Config.sanitizeAsset(config.asset);
            const savedAt = typeof config.savedAt === 'string' ? new Date(config.savedAt) : null;
            if (savedAt && Number.isFinite(savedAt.getTime())) meta.savedAt = savedAt.toISOString();
            return meta;
        },
        parse: (text) => {
            const config = JSON.parse(text);
            if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('Expected a settings object.');
            if (config.version !== undefined && config.version !== 2) throw Error('Unsupported settings version.');
            if ('skewMode' in config && !['standard', 'fibonacci'].includes(config.skewMode)) throw Error('Invalid skewMode.');
            const expected = config.version === 2 ? ['tradingMode', ...Object.keys(fields)]
                : ['startingCapital', 'numberOfRungs', 'skewValue', 'depth'];
            for (const key of expected) {
                const value = config[key];
                if (choices[key]) {
                    if (!choices[key].includes(value)) throw Error(`Invalid ${key}.`);
                } else if (!['number', 'string'].includes(typeof value) ||
                    (String(value).trim() !== '' && !Number.isFinite(Number(Utils.stripCommas(value))))) {
                    throw Error(`Invalid ${key}.`);
                }
            }
            for (const [key, min, max, integer] of [['numberOfRungs', 2, CONSTANTS.MAX_ORDERS, true], ['skewValue', 0, 100, false], ['depth', 0.1, 99, false]]) {
                if (key === 'depth' && config.version === 2 && config.priceRangeMode === 'floor') continue;
                const n = Number(config[key]);
                if (n < min || n > max || (integer && !Number.isInteger(n))) throw Error(`Invalid ${key}.`);
            }
            const filledBuyPlan = Config.parseFilledBuyPlan(config.filledBuyPlan);
            if (filledBuyPlan) config.filledBuyPlan = filledBuyPlan; else delete config.filledBuyPlan;
            if ('executedRungs' in config && String(config.executedRungs ?? '').trim() !== '') {
                const raw = String(config.executedRungs).trim();
                const filled = Number(Utils.stripCommas(raw));
                const buyOrders = filledBuyPlan ? filledBuyPlan.N : Number(config.numberOfRungs);
                if (!['number', 'string'].includes(typeof config.executedRungs) || !Number.isInteger(filled) || filled < 1 || filled > buyOrders)
                    throw Error('Invalid executedRungs.');
            }
            // A pinned buy side only exists for a partial fill in Buy and sell mode.
            const pinnedFill = String(config.executedRungs ?? '').trim();
            if (filledBuyPlan && !(config.version === 2 && config.tradingMode === 'buy-sell' && pinnedFill !== '' && Number(Utils.stripCommas(pinnedFill)) < filledBuyPlan.N))
                throw Error('Invalid filledBuyPlan.');
            if (config.version === 2) Config.validatePlan(config);
            else if (!(Number(Utils.stripCommas(config.startingCapital)) > 0)) throw Error('Invalid startingCapital.');
            const executed = String(config.executedRungs ?? '').trim();
            return { ...Object.fromEntries(['version', ...expected].filter(key => key in config).map(key => [key, config[key]])),
                ...(executed ? { executedRungs: executed } : {}),
                ...(filledBuyPlan ? { filledBuyPlan } : {}),
                ...(config.version === 2 && config.skewMode ? { skewMode: config.skewMode } : {}),
                ...Config.parseMeta(config) };
        },
        // Buy-side settings pinned by a partial fill in Buy and sell mode (see Calculator.buySideSettings).
        parseFilledBuyPlan: plan => {
            if (plan === undefined || plan === null) return null;
            if (typeof plan !== 'object' || Array.isArray(plan)) throw Error('Invalid filledBuyPlan.');
            const n = key => (typeof plan[key] === 'number' && Number.isFinite(plan[key]) ? plan[key] : NaN);
            const out = { C: n('C'), currentPrice: n('currentPrice'), N: n('N'), S: n('S'), spacingMode: plan.spacingMode,
                buyPriceEnd: n('buyPriceEnd'), feeType: plan.feeType, feeValue: n('feeValue'), feeSettlement: plan.feeSettlement };
            const valid = out.C > 0 && out.currentPrice > 0 && Number.isInteger(out.N) && out.N >= 2 && out.N <= CONSTANTS.MAX_ORDERS
                && out.S >= 0 && out.S <= 100 && out.buyPriceEnd > 0 && out.buyPriceEnd < out.currentPrice
                && out.feeValue >= 0 && (out.feeType !== 'percent' || out.feeValue < 100)
                && ['feeType', 'feeSettlement', 'spacingMode'].every(key => choices[key].includes(out[key]));
            // Before strict skew, frozen orders were saved without an allocation version.
            out.skewVersion = plan.skewVersion === undefined ? 1 : plan.skewVersion;
            if (![1, 2].includes(out.skewVersion)) throw Error('Invalid filledBuyPlan.');
            out.skewMode = plan.skewMode === undefined ? 'standard' : plan.skewMode;
            if (!valid || !['standard', 'fibonacci'].includes(out.skewMode)) throw Error('Invalid filledBuyPlan.');
            if (plan.priceRangeMode !== undefined || plan.depth !== undefined) {
                if (plan.priceRangeMode !== 'fibonacci' || !CONSTANTS.FIB_DEPTHS.includes(plan.depth)
                    || out.buyPriceEnd !== out.currentPrice * (1 - plan.depth / 100)) throw Error('Invalid filledBuyPlan.');
                out.priceRangeMode = 'fibonacci';
                out.depth = plan.depth;
            }
            return out;
        },
        validatePlan: config => {
            const number = key => String(config[key]).trim() === '' ? NaN : Number(Utils.stripCommas(config[key]));
            const executed = 'executedRungs' in config && String(config.executedRungs ?? '').trim() !== '' ? number('executedRungs') : null;
            const settings = { tradingMode: config.tradingMode, priceRangeMode: config.priceRangeMode,
                skewMode: config.skewMode || 'standard',
                C: number(config.tradingMode === 'sell-only' ? 'existingQuantity' : 'startingCapital'),
                currentPrice: number('currentPrice'), N: number('numberOfRungs'), S: number('skewValue'), depth: number('depth'),
                executedBuyRungs: config.tradingMode === 'sell-only' ? null : executed,
                frozenBuys: config.tradingMode === 'buy-sell' ? config.filledBuyPlan ?? null : null,
                existingAvgPrice: String(config.existingAvgPrice).trim() === '' ? null : number('existingAvgPrice'),
                feeType: config.feeType, feeValue: number('feeValue'), feeSettlement: config.feeSettlement, spacingMode: config.spacingMode };
            const bounds = config.priceRangeMode === 'floor'
                ? { buyPriceEnd: number('buyFloor'), sellPriceEnd: number('sellCeiling') }
                : { buyPriceEnd: settings.currentPrice * (1 - settings.depth / 100), sellPriceEnd: settings.currentPrice * (1 + settings.depth / 100) };
            const validation = Calculator.validateSettings(settings, config.priceRangeMode, bounds);
            if (!validation.isReady) throw Error(validation.invalidMessages.join(' '));
            if (config.tradingMode === 'sell-only') bounds.buyPriceEnd = settings.currentPrice;
            if (config.tradingMode === 'buy-only') bounds.sellPriceEnd = settings.currentPrice;
            const error = Calculator.getPlanError(Calculator.createPlan({ ...settings, ...bounds }));
            if (error) throw Error(error);
        },
        csv: (plan, settings) => {
            const rows = [['Setting', 'Value'],
                ...Object.entries(settings).map(([key, value]) => [key, value && typeof value === 'object' ? JSON.stringify(value) : value]), [], ['Summary', 'Value'],
                ...Object.entries(plan.summary), [],
                ['Type', 'Rung', 'Price', 'Size', 'Value', 'Fee', 'Net cash flow', 'Profit', 'Average price'],
                ...plan.buyLadder.map(r => ['Buy', r.rung, r.price, r.assetSize, r.capital, r.fee, -r.capital, '', r.avg]),
                ...plan.sellLadder.map(r => ['Sell', r.rung, r.price, r.assetSize, r.capital, r.fee,
                    r.capital - r.fee, r.profit, r.avg])];
            return rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
        }
    };
    window.OrderSkewConfig = Config;
    window.OrderSkewModules.attachConfigMethods = (App, els) => {
        const download = (text, type, name) => {
            const url = URL.createObjectURL(new Blob([text], { type }));
            const link = document.createElement('a');
            link.href = url; link.download = name;
            document.body.appendChild(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
        App.saveConfig = (asset, savedAt = new Date()) => {
            const fileName = Config.fileName(asset, savedAt);
            download(JSON.stringify(Config.capture(els, { asset, savedAt }), null, 2), 'application/json', fileName);
            return { fileName, savedAt: savedAt.toISOString(), asset: Config.sanitizeAsset(asset) };
        };
        App.exportCSV = () => {
            App.calculatePlan();
            if (!State.currentPlanData) return;
            download(Config.csv(State.currentPlanData, Config.capture(els)), 'text/csv;charset=utf-8', 'orderskew_plan.csv');
        };
        App.applyConfig = config => {
            State.frozenBuys = config.filledBuyPlan ? { ...config.filledBuyPlan } : null;
            for (const [key, ref] of Object.entries(fields)) if (key in config && els[ref]) els[ref].value = config[key];
            if (els.executedRungs) els.executedRungs.value = config.executedRungs ?? '';
            if (config.version === 2) {
                if (els.skewMode) els.skewMode.value = config.skewMode || 'standard';
                if (els.fibLevel) els.fibLevel.value = config.priceRangeMode === 'fibonacci' ? String(Number(config.depth)) : '61.8';
                els.currPriceSell.value = els.currPrice.value;
                App.setTradingMode(config.tradingMode);
                document.getElementById(config.feeType === 'fixed' ? 'fee_type_fixed' : 'fee_type_percent')?.click();
            }
            [els.rungsInput, els.executedRungs, els.depthInput, els.skew].forEach(el => el?.dispatchEvent(new Event('input')));
            [els.priceRangeMode, els.spacingMode, els.feeSettlement].forEach(el => el?.dispatchEvent(new Event('change')));
            App.calculatePlan();
        };
        App.loadConfig = async event => {
            const input = event.target;
            const file = input?.files?.[0];
            if (!file) return;
            try {
                if (file.size > 100000) throw Error('Settings file is too large.');
                const config = Config.parse(await file.text());
                App.applyConfig(config);
                window.dispatchEvent(new CustomEvent('orderskew:loaded', { detail: { asset: config.asset || '', savedAt: config.savedAt || null } }));
                if (config.version !== 2) alert('Loaded legacy settings. This older file has no price, trading mode, range type or fees; check those fields before using the plan.');
            } catch (error) { alert(`Could not load settings: ${error.message}`); }
            finally { input.value = ''; }
        };
    };
})();
