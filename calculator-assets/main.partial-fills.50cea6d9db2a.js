// Partial buy execution: inspect partial ladder fills and convert executed buys into a sell ladder.
(function () {
    const formatExact = value => String(value);
    window.OrderSkewModules = window.OrderSkewModules || {};

    window.OrderSkewModules.attachPartialFillMethods = (App, els) => {
        let autoBasis = null, lastValidOrders = null;
        const clampOnOrderCountChange = () => {
            const rawN = Number(Utils.stripCommas((els.rungsInput || els.rungs)?.value));
            if (!Number.isInteger(rawN) || rawN < 2 || rawN > CONSTANTS.MAX_ORDERS) return;
            if (lastValidOrders !== null && rawN !== lastValidOrders && els.executedRungs?.value.trim() && !State.frozenBuys) {
                const filled = Number(Utils.stripCommas(els.executedRungs.value));
                if (Number.isInteger(filled) && filled >= rawN) els.executedRungs.value = '';
            }
            lastValidOrders = rawN;
        };
        const syncPartialFillAction = (plan = State.currentPlanData) => {
            const button = typeof document !== 'undefined' ? document.getElementById?.('partial-fill-action') : null;
            if (!button) return;
            if (!plan?.isPartialBuy || State.tradingMode === 'sell-only') { button.hidden = true; return; }
            const count = plan.executedBuyCount, toBuySell = State.tradingMode === 'buy-only';
            const full = button.querySelector?.('.partial-fill-full'), short = button.querySelector?.('.partial-fill-short');
            if (full) full.textContent = toBuySell ? `Create sell ladder (${count} fills)` : `Sell ${count} fills only`;
            if (short) short.textContent = toBuySell ? `Add sells (${count})` : `Sell only (${count})`;
            button.setAttribute('aria-label', toBuySell
                ? `Use ${count} filled buy orders to create a sell ladder`
                : `Switch to Sell only using ${count} filled buy orders`);
            button.hidden = false;
        };
        const startingPrice = () => Number(Utils.stripCommas(els.currPrice?.value));
        const rangeDepth = () => {
            const source = els.priceRangeMode?.value === 'fibonacci' ? els.fibLevel : els.depthInput;
            const raw = Number(Utils.stripCommas(source?.value));
            return Number.isFinite(raw) && raw >= 0.1 && raw <= 99 ? raw : 20;
        };
        // Turns the percentage range into the same two prices, so switching to fixed prices never changes the plan.
        App.fixedBoundsFromRange = () => {
            const price = startingPrice(), depth = rangeDepth();
            if (!(Number.isFinite(price) && price > 0)) return;
            // A pinned buy ladder keeps its own lowest order; the range now only sets the sell side.
            const floor = State.frozenBuys && State.tradingMode === 'buy-sell' ? State.frozenBuys.buyPriceEnd : price * (1 - depth / 100);
            if (els.buyFloor) els.buyFloor.value = formatExact(floor);
            if (els.sellCeiling) els.sellCeiling.value = formatExact(price * (1 + depth / 100));
        };
        // With buys partly filled the buy ladder is pinned, so the lowest order (or the range that sets it) is read-only.
        const syncBoundsLock = () => {
            const locked = Boolean(window.OrderSkewSliderModel?.partialFillActive?.());
            const message = 'Locked while Buys filled is set. Set Buys filled to All to change it.';
            const pinned = 'Fixed by the filled buy orders. Set Buys filled to All to change it.';
            [[els.depthInput, locked, message], [els.buyFloor, locked, message], [els.startCap, Boolean(State.frozenBuys), pinned]]
                .forEach(([input, on, text]) => {
                    if (!input) return;
                    input.readOnly = on;
                    if (on) input.title = text; else input.removeAttribute?.('title');
                });
            if (els.fibLevel) els.fibLevel.disabled = locked;
            if (typeof document === 'undefined') return;
            for (const mode of ['width', 'floor', 'fibonacci']) {
                const button = document.getElementById?.('price_range_' + mode);
                const current = els.priceRangeMode?.value;
                if (button) button.disabled = locked && mode !== current && !(current === 'width' && mode === 'floor');
            }
        };
        const anchorBoundsForPartialSell = () => {
            if (els.priceRangeMode?.value === 'fibonacci') return;
            const price = startingPrice(), depth = rangeDepth();
            if (!(Number.isFinite(price) && price > 0)) return;
            if (els.priceRangeMode?.value !== 'floor') {
                App.fixedBoundsFromRange();
                const floorBtn = typeof document !== 'undefined' ? document.getElementById?.('price_range_floor') : null;
                if (floorBtn) floorBtn.click();
                else if (els.priceRangeMode) { els.priceRangeMode.value = 'floor'; App.togglePriceMode?.(); }
            } else if (els.sellCeiling && !(Number(Utils.stripCommas(els.sellCeiling.value)) > price)) {
                els.sellCeiling.value = formatExact(price * (1 + depth / 100));
            }
        };
        const writeHoldingsFromPartial = plan => {
            const qty = plan.summary.buyTotalVolume;
            const basis = qty > 0 ? plan.summary.buyTotalValue / qty : NaN;
            if (els.existQty && qty > 0) els.existQty.value = formatExact(qty);
            if (els.existAvg && Number.isFinite(basis)) {
                autoBasis = formatExact(basis);
                els.existAvg.value = autoBasis;
            }
        };
        const activateMode = mode => {
            const option = typeof document !== 'undefined' ? document.querySelector?.(`.mode-dropdown-option[data-mode="${mode}"]`) : null;
            if (option) option.click();
            else App.setTradingMode?.(mode);
        };
        // Buy and sell mode with a partial fill treats the filled buys as history: the buy side is pinned to the
        // settings it had when it became partial, and later edits only reshape the sell ladder.
        const filledCount = () => {
            const raw = Utils.stripCommas(els.executedRungs?.value || '').trim();
            return raw === '' ? null : Number(raw);
        };
        const releaseFrozenBuys = () => {
            if (!State.frozenBuys) return;
            const filled = filledCount(), orders = Number(Utils.stripCommas((els.rungsInput || els.rungs)?.value));
            const sameLadder = orders === State.frozenBuys.N;
            State.frozenBuys = null;
            // A fill counted on the pinned ladder means nothing on a ladder with a different order count.
            if (filled !== null && (!sameLadder || filled >= orders) && els.executedRungs) els.executedRungs.value = '';
        };
        const syncFrozenBuys = () => {
            const filled = filledCount(), inBuySell = State.tradingMode === 'buy-sell';
            // Once pinned, only an explicit All (blank or every pinned order) or leaving the mode releases it;
            // invalid or half-typed counts keep the pinned buys and simply fail validation.
            if (State.frozenBuys) {
                if (!inBuySell || filled === null || filled === State.frozenBuys.N) releaseFrozenBuys();
                return;
            }
            const orders = Number(Utils.stripCommas((els.rungsInput || els.rungs)?.value));
            if (!inBuySell || !(Number.isInteger(filled) && filled >= 1 && filled < orders)) return;
            // Judge only the buy side, so an unfinished sell-side field cannot delay the snapshot past later buy edits,
            // and never pin a buy ladder that is not executable.
            const buySide = { ...App.resolvePlanSettings(), tradingMode: 'buy-only', frozenBuys: null };
            if (!Calculator.validateSettings(buySide, els.priceRangeMode?.value,
                App.resolvePriceBounds(buySide.currentPrice, buySide.depth)).isReady) return;
            const bounds = { ...App.resolvePriceBounds(buySide.currentPrice, buySide.depth), sellPriceEnd: buySide.currentPrice };
            if (Calculator.getPlanError(Calculator.createPlan({ ...buySide, ...bounds }))) return;
            State.frozenBuys = Calculator.buySideSettings({ ...buySide, ...bounds });
        };
        App.syncFrozenBuys = syncFrozenBuys;
        const baseCalculate = App.calculatePlan;
        App.calculatePlan = (...args) => {
            syncFrozenBuys();
            clampOnOrderCountChange();
            baseCalculate(...args);
            syncPartialFillAction(State.currentPlanData);
            syncBoundsLock();
        };
        App.syncPartialFillAction = syncPartialFillAction;
        App.syncBoundsLock = syncBoundsLock;
        App.prefillPartialSellBasis = mode => {
            if (mode !== 'sell-only' || State.tradingMode === 'sell-only' || !els.existAvg) return;
            const suggested = Calculator.suggestSellBasis({
                basis: els.existAvg.value.trim(), previous: autoBasis, plan: State.currentPlanData });
            if (suggested !== null) { autoBasis = suggested; els.existAvg.value = suggested; }
            const plan = State.currentPlanData, volume = plan?.summary?.buyTotalVolume;
            if (plan?.isPartialBuy && els.existQty && volume > 0 && els.existQty.value === String(Number(volume.toPrecision(10)))) {
                els.existQty.value = formatExact(volume);
            }
        };
        App.applyPartialFillToSell = () => {
            const plan = State.currentPlanData;
            if (!plan?.isPartialBuy || State.tradingMode === 'sell-only') return false;
            writeHoldingsFromPartial(plan);
            if (State.tradingMode === 'buy-only') {
                anchorBoundsForPartialSell();
                activateMode('buy-sell');
                const highDial = typeof document !== 'undefined' ? document.getElementById?.('mobile-parameter-high') : null;
                if (highDial && !highDial.hidden) highDial.click();
                return true;
            }
            if (els.currPriceSell && els.currPrice) els.currPriceSell.value = els.currPrice.value;
            activateMode('sell-only');
            return true;
        };
        els.executedRungs?.addEventListener?.('input', () => App.debouncedCalc());
        if (typeof document !== 'undefined') {
            document.getElementById?.('partial-fill-action')?.addEventListener?.('click', () => App.applyPartialFillToSell());
        }
    };
})();
