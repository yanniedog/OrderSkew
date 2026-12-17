// OrderSkew - Main Application Logic (app.js)

// --- CONSTANTS & UTILS ---
const CONSTANTS = {
    STORAGE_PREFIX: 'orderskew_v2_',
    MAX_SKEW_RATIO: 10,
    MAX_ORDERS: 1000,
    FIB_DEPTHS: [23.6, 38.2, 50, 61.8, 78.6, 88.6],
    MAX_COPY_DECIMALS: 8,
    MAX_DISPLAY_DECIMALS: 6
};

const Utils = {
    clamp: (v, min, max) => Math.min(Math.max(v, min), max),
    debounce: (func, wait) => {
        let timeout;
        return function(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    },
    fmtCurr: (n, d) => {
        const dec = Number.isFinite(d) && d >= 0 ? Math.min(32, Math.round(d)) : 2;
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: dec, maximumFractionDigits: dec }).format(Number.isFinite(n) ? n : 0);
    },
    fmtCurrCompact: (n, d = 2) => {
        const dec = Number.isFinite(d) && d >= 0 ? Math.min(CONSTANTS.MAX_DISPLAY_DECIMALS, Math.round(d)) : 2;
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: dec }).format(Number.isFinite(n) ? n : 0);
    },
    fmtNum: (n, d=4) => Number.isFinite(n) ? n.toLocaleString('en-US', {minimumFractionDigits:0, maximumFractionDigits:d}) : '0',
    fmtSigFig: (n) => {
        if (!Number.isFinite(n) || n === 0) return '0';
        return new Intl.NumberFormat('en-US', { minimumSignificantDigits: 5, maximumSignificantDigits: 5 }).format(n);
    },
    fmtPct: (n) => Number.isFinite(n) ? n.toFixed(2) + '%' : '0.00%',
    getDisplayDecimals: (n, isCurrency = false) => {
        if (!Number.isFinite(n)) return isCurrency ? 2 : 0;
        const abs = Math.abs(n);
        if (abs === 0) return isCurrency ? 2 : 0;
        if (abs >= 1000) return isCurrency ? 2 : 2;
        if (abs >= 1) return isCurrency ? 2 : 4;
        if (abs >= 0.01) return isCurrency ? 4 : 6;
        return CONSTANTS.MAX_DISPLAY_DECIMALS;
    },
    fmtCurrDisplay: (n) => n !== 0 && Number.isFinite(n) && Math.abs(n) < 0.000001
        ? '$' + n.toExponential(5) : Utils.fmtCurrCompact(n, Utils.getDisplayDecimals(n, true)),
    fmtNumDisplay: (n) => n !== 0 && Number.isFinite(n) && Math.abs(n) < 0.000001
        ? n.toExponential(5) : Utils.fmtNum(n, Utils.getDisplayDecimals(n, false)),
    // A dense ladder can have sub-cent increases. Use enough decimals across
    // the column to distinguish them without changing the amounts or exports.
    buyValueFormatter: (rows, key, currency = false) => {
        let gap = Infinity;
        for (let i = 1; i < rows.length; i++) {
            const delta = rows[i][key] - rows[i - 1][key];
            if (delta > 0) gap = Math.min(gap, delta);
        }
        if (gap >= 0.01) return currency ? Utils.fmtCurrDisplay : Utils.fmtNumDisplay;
        const digits = Math.max(Utils.getDisplayDecimals(rows[0][key], currency), Math.ceil(-Math.log10(gap)));
        const prefix = currency ? '$' : '';
        if (digits > 15) return value => prefix + String(value);
        const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: digits });
        return value => prefix + (value < 1e-6 ? String(value) : format.format(value));
    },
    formatForCopy: (value, decimals = CONSTANTS.MAX_COPY_DECIMALS) => {
        const n = typeof value === 'number' ? value : parseFloat(String(value));
        if (!Number.isFinite(n)) return String(value);
        const dec = Number.isFinite(decimals) ? Utils.clamp(Math.round(decimals), 0, CONSTANTS.MAX_COPY_DECIMALS) : CONSTANTS.MAX_COPY_DECIMALS;
        if (dec > 0 && n !== 0 && Math.abs(n) < Math.pow(10, -dec)) return n.toExponential(dec - 1);
        let out = n.toFixed(dec).replace(/(\.\d*?[1-9])0+$/u, '$1').replace(/\.0+$/u, '');
        if (out === '-0') out = '0';
        return out;
    },
    formatNumberWithCommas: (value) => {
        if (value === null || value === undefined) return '';
        const strValue = value.toString();
        if (/^-?[\d.]+e[+-]?\d*$/i.test(strValue)) return strValue;
        if (strValue === '' || strValue === '-' || strValue === '.' || strValue === '-.') {
            return strValue;
        }
        const isNegative = strValue.startsWith('-');
        const endsWithDot = strValue.endsWith('.');
        let workingValue = isNegative ? strValue.slice(1) : strValue;
        const parts = workingValue.split('.');
        const intPartRaw = parts.shift() || '';
        const decimalPartRaw = parts.join('');
        const formattedInt = intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',') || '0';
        if (parts.length === 0 && !strValue.includes('.')) {
            return `${isNegative ? '-' : ''}${formattedInt}`;
        }
        if ((parts.length === 0 && strValue.includes('.')) || (parts.length >= 0 && decimalPartRaw.length === 0 && endsWithDot)) {
            return `${isNegative ? '-' : ''}${formattedInt}.`;
        }
        return `${isNegative ? '-' : ''}${formattedInt}.${decimalPartRaw}`;
    },
    stripCommas: (value) => (value ?? '').toString().replace(/,/g, ''),
    sanitizeInput: (value) => {
        if (value === null || value === undefined) return '';
        const strValue = value.toString();
        if (strValue === '' || strValue === '-' || strValue === '.' || strValue === '-.') return strValue;
        let sanitized = strValue.replace(/,/g, '');
        if (/^-?(?:\d+\.?\d*|\.\d+)e[+-]?\d*$/i.test(sanitized)) return sanitized;
        let sign = '';
        if (sanitized.startsWith('-')) { sign = '-'; sanitized = sanitized.slice(1); }
        sanitized = sanitized.replace(/[^0-9.]/g, '');
        const hadDecimal = sanitized.includes('.');
        const parts = sanitized.split('.');
        const integerPart = parts.shift() || '';
        const decimalPart = parts.join('');
        let normalized = sign + integerPart;
        if (hadDecimal) normalized += '.' + decimalPart;
        return normalized;
    },
    bindCurrencyInput: (el, callback) => {
        if (!el) return;
        el.addEventListener('focus', (e) => { e.target.value = Utils.stripCommas(e.target.value); });
        el.addEventListener('input', (e) => {
            const cursorPos = e.target.selectionStart || 0;
            const valueBefore = e.target.value;
            const normalized = Utils.sanitizeInput(valueBefore);
            e.target.value = normalized;
            const diff = e.target.value.length - valueBefore.length;
            e.target.setSelectionRange(Math.max(0, cursorPos + diff), Math.max(0, cursorPos + diff));
            if (callback) callback();
        });
        el.addEventListener('blur', (e) => { e.target.value = Utils.formatNumberWithCommas(Utils.sanitizeInput(e.target.value)); });
    },
    bindModal: (modal, openBtns, closeSelectors) => {
        const toggle = (show) => modal?.classList.toggle('open', show);
        openBtns.forEach(btn => btn?.addEventListener('click', () => toggle(true)));
        closeSelectors.forEach(el => el?.addEventListener('click', () => toggle(false)));
        return toggle;
    },
    setCookie: (name, value, days = 365) => {
        const maxAge = Math.max(0, Math.floor(days * 86400));
        document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
    },
    getCookie: (name) => {
        const match = document.cookie.match(new RegExp('(?:^|; )' + encodeURIComponent(name) + '=([^;]*)'));
        return match ? decodeURIComponent(match[1]) : '';
    },
    hideIntro: (introLayer) => {
        if (!introLayer) return;
        introLayer.style.opacity = '0';
        introLayer.style.pointerEvents = 'none';
        introLayer.style.display = 'none';
    },
    getSkewLabel: (v) => v === 0 ? "Flat" : v <= 30 ? "Gentle" : v <= 70 ? "Moderate" : "Aggressive",
    copyToClipboard: async (text) => {
        const previousFocus = document.activeElement;
        let copied = false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch (_) { /* Fall back to selection-based copying when permission is unavailable. */ }
        if (!copied) {
            const textArea = document.createElement('textarea');
            textArea.value = text;
            textArea.style.cssText = 'position:fixed;left:-9999px;top:0';
            document.body.appendChild(textArea);
            textArea.select();
            try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
            textArea.remove();
            previousFocus?.focus();
        }
        const toast = document.getElementById('toast');
        if (toast) {
            toast.textContent = copied ? 'Value copied!' : 'Copy failed. Select and copy the value manually.';
            toast.classList.add('show');
            setTimeout(() => toast.classList.remove('show'), 2000);
        }
        return copied;
    }
};

// --- STATE ---
const State = {
    currentPlanData: null,
    baselineBuySnapshot: null,
    sellOnlyHighestExecuted: null,
    frozenBuys: null, // buy-side settings pinned once buys are partly filled in Buy and sell mode
    selectedCopyCellId: null,
    copiedCellIds: new Set(),
    lastStrategySignature: null,
    activeTab: 'buy',
    theme: 'light',
    mode: 'simple',
    showFees: false,
    chartShowBars: true,
    chartShowCumulative: true,
    chartUnitType: 'volume',
    sellOnlyMode: false,
    buyOnlyMode: true,
    tradingMode: 'buy-only', // 'buy-sell', 'buy-only', 'sell-only'
    advancedMode: false,
    copyDecimalPlaces: 8
};

// --- CALCULATOR ENGINE ---
const Calculator = {
    buildSkewWeights: (count, skewValue) => {
        if (count <= 0) return [];
        if (skewValue <= 0) return Array(count).fill(1);
        const normalizedSkew = Utils.clamp(skewValue, 0, 100) / 100;
        const targetRatio = 1 + Math.pow(normalizedSkew, 1.2) * (CONSTANTS.MAX_SKEW_RATIO - 1);
        const minWeight = 1 / targetRatio;
        const curvature = 1 + normalizedSkew;
        
        return Array.from({ length: count }, (_, index) => {
            if (count === 1) return 1;
            const relativeIndex = index / (count - 1);
            const shapedIndex = Math.pow(relativeIndex, curvature);
            const curveValue = Math.pow(targetRatio, shapedIndex);
            return Math.max(curveValue - 1 + minWeight, Number.EPSILON);
        });
    },
    skewDensity: (x, skewValue) => {
        if (skewValue <= 0) return 1;
        const normalizedSkew = Utils.clamp(skewValue, 0, 100) / 100;
        const targetRatio = 1 + Math.pow(normalizedSkew, 1.2) * (CONSTANTS.MAX_SKEW_RATIO - 1);
        const minWeight = 1 / targetRatio;
        const curvature = 1 + normalizedSkew;
        const shapedIndex = Math.pow(Utils.clamp(x, 0, 1), curvature);
        const curveValue = Math.pow(targetRatio, shapedIndex);
        return Math.max(curveValue - 1 + minWeight, Number.EPSILON);
    },
    integrateSkewWeights: (count, skewValue, steps = 24) => {
        if (count <= 0) return [];
        if (skewValue <= 0) return Array(count).fill(1);
        const n = steps % 2 === 0 ? steps : steps + 1;
        const weights = [];
        for (let i = 0; i < count; i++) {
            const a = i / count;
            const b = (i + 1) / count;
            const h = (b - a) / n;
            let sum = Calculator.skewDensity(a, skewValue) + Calculator.skewDensity(b, skewValue);
            for (let j = 1; j < n; j++) {
                const x = a + h * j;
                sum += (j % 2 === 0 ? 2 : 4) * Calculator.skewDensity(x, skewValue);
            }
            weights.push((h / 3) * sum);
        }
        return weights;
    },
    // Integrate the skew target along the actual Fibonacci ladder, including any extra rungs.
    interpolatePrice: (prices, x) => {
        const position = x * (prices.length - 1);
        const i = Math.floor(position);
        if (i >= prices.length - 1) return prices.at(-1);
        return prices[i] + (prices[i + 1] - prices[i]) * (position - i);
    },
    computeTargetAvgBuy: ({ skewValue, currentPrice, buyPriceEnd, spacingMode, buyPrices }) => {
        if (!Number.isFinite(currentPrice) || !Number.isFinite(buyPriceEnd) || currentPrice <= 0 || buyPriceEnd <= 0) {
            return 0;
        }
        const ratio = buyPriceEnd / currentPrice;
        if (spacingMode === 'relative' && ratio <= 0) return 0;
        const steps = 600;
        const n = steps % 2 === 0 ? steps : steps + 1;
        const h = 1 / n;
        let sumF = 0;
        let sumFOverP = 0;
        for (let i = 0; i <= n; i++) {
            const x = i * h;
            const weight = (i === 0 || i === n) ? 1 : (i % 2 === 0 ? 2 : 4);
            const f = Calculator.skewDensity(x, skewValue);
            const price = spacingMode === 'fibonacci' ? Calculator.interpolatePrice(buyPrices, x)
                : spacingMode === 'relative' ? currentPrice * Math.pow(ratio, x)
                : currentPrice - (currentPrice - buyPriceEnd) * x;
            if (price > 0) {
                sumF += weight * f;
                sumFOverP += weight * (f / price);
            }
        }
        const intF = (h / 3) * sumF;
        const intFOverP = (h / 3) * sumFOverP;
        return intFOverP > 0 ? (intF / intFOverP) : 0;
    },
    adjustWeightsToTargetAvg: (weights, prices, targetAvg, skewVersion = 2) => {
        if (!Array.isArray(weights) || !Array.isArray(prices) || weights.length !== prices.length) {
            return weights;
        }
        if (!Number.isFinite(targetAvg) || targetAvg <= 0) return weights;
        if (!prices.every(p => Number.isFinite(p) && p > 0)) return weights;

        // Normalize prices so changing the asset's unit scale cannot overflow weights.
        const priceScale = Math.max(...prices);
        const scaledPrices = prices.map(p => p / priceScale);
        const avgForAlpha = (alpha) => {
            let sumW = 0;
            let sumWOverP = 0;
            for (let i = 0; i < weights.length; i++) {
                const w = weights[i];
                const p = prices[i];
                if (w <= 0 || p <= 0) continue;
                const wp = w * Math.pow(scaledPrices[i], alpha);
                sumW += wp;
                sumWOverP += wp / p;
            }
            return sumWOverP > 0 ? (sumW / sumWOverP) : 0;
        };

        let low = -12;
        let high = 12;
        let avgLow = avgForAlpha(low);
        let avgHigh = avgForAlpha(high);
        if (!Number.isFinite(avgLow) || !Number.isFinite(avgHigh) || avgLow === 0 || avgHigh === 0) {
            return weights;
        }
        let alpha = high;
        if (targetAvg <= avgLow) alpha = low;
        else if (targetAvg < avgHigh) {
            for (let i = 0; i < 64; i++) {
                const mid = (low + high) / 2;
                if (avgForAlpha(mid) < targetAvg) low = mid; else high = mid;
            }
            alpha = (low + high) / 2;
        }
        // The old cap is the exponent where the first pair ties. Stop halfway there
        // to preserve at least half of every original log-weight increase. Only
        // historical filled orders use the old cap when reloaded.
        const tie = Calculator.maxShapePreservingAlpha(weights, prices);
        alpha = Math.min(alpha, skewVersion === 1 ? tie : tie / 2);
        return weights.map((w, i) => w * Math.pow(scaledPrices[i], alpha));
    },
    // Adjacent corrected weights tie when rise / drop ** alpha = 1.
    maxShapePreservingAlpha: (weights, prices) => weights.slice(1).reduce((cap, w, i) => {
        const rise = w / weights[i], drop = prices[i] / prices[i + 1];
        return rise >= 1 && drop > 1 ? Math.min(cap, Math.log(rise) / Math.log(drop)) : cap;
    }, Infinity),

    computeEqualGrossAllocations: (totalQuantity, prices) => {
        const allocations = Array(prices.length).fill(0);
        const validEntries = prices.map((price, idx) => ({ price, idx })).filter(entry => entry.price > 0);
        if (totalQuantity <= 0 || validEntries.length === 0) return { allocations, quantityPerRung: 0 };
        const sharedQuantity = totalQuantity / validEntries.length;
        validEntries.forEach(({ idx }) => allocations[idx] = sharedQuantity);
        return { allocations, quantityPerRung: sharedQuantity };
    },

    deriveExecutedBuyTotals: (buyLadder, highestRung) => {
        if (!Array.isArray(buyLadder) || buyLadder.length === 0 || !Number.isFinite(highestRung)) {
            return { quantity: 0, netCapital: 0, fees: 0 };
        }
        const executed = buyLadder.filter(rung => rung.rung <= highestRung && rung.assetSize > 0);
        if (executed.length === 0) return { quantity: 0, netCapital: 0, fees: 0 };
        
        const quantity = executed.reduce((sum, rung) => sum + rung.assetSize, 0);
        const netCapital = executed.reduce((sum, rung) => sum + rung.netCapital, 0);
        const fees = executed.reduce((sum, rung) => sum + rung.fee, 0);
        return { quantity, netCapital, fees };
    }
};

// Expose to global scope for other modules
window.CONSTANTS = CONSTANTS;
window.Utils = Utils;
window.State = State;
window.Calculator = Calculator;
