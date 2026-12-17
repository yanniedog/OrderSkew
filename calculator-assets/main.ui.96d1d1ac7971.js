// OrderSkew module: attachUIMethods
(function () {
    window.OrderSkewModules = window.OrderSkewModules || {};

    window.OrderSkewModules.attachUIMethods = (App, els) => {
        Object.assign(App, {
        redrawChart: (plan = State.currentPlanData) => {
            if (!plan || typeof drawDepthChart !== 'function') return;
            const wrapper = document.getElementById('depth-wrapper');
            if (wrapper && (!wrapper.clientWidth || !wrapper.clientHeight)) return;
            const summary = plan.summary;
            drawDepthChart('#depth-chart', plan.buyLadder, plan.sellLadder, summary?.avgBuy, summary?.avgSell, plan.unfilledBuyLadder);
        },


        ensureTableBottomSpace: () => {
            const tableContainer = document.querySelector('.card.overflow-hidden');
            if (!tableContainer) return;
            
            const isMobile = window.innerWidth < 1024;
            tableContainer.style.marginBottom = isMobile ? '24px' : '48px';
        },


        loadTheme: () => {
            const saved = localStorage.getItem(CONSTANTS.STORAGE_PREFIX + 'theme');
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            State.theme = saved || (prefersDark ? 'dark' : 'light');
            App.applyTheme();
        },


        toggleTheme: () => {
            State.theme = State.theme === 'light' ? 'dark' : 'light';
            localStorage.setItem(CONSTANTS.STORAGE_PREFIX + 'theme', State.theme);
            App.applyTheme();
        },


        applyTheme: () => {
            document.body.className = document.body.className.replace(/theme-\w+/, `theme-${State.theme}`);
            if (State.theme === 'dark') {
                els.iconSun?.classList.remove('hidden');
                els.iconMoon?.classList.add('hidden');
            } else {
                els.iconSun?.classList.add('hidden');
                els.iconMoon?.classList.remove('hidden');
            }
            // Update theme toggle text in menu
            const themeToggleText = document.getElementById('theme-toggle-text');
            if (themeToggleText) {
                themeToggleText.textContent = State.theme === 'dark' ? 'Light Mode' : 'Dark Mode';
            }
            App.calculatePlan();
        },


        loadCopyDecimalPlaces: () => {
            const saved = localStorage.getItem(CONSTANTS.STORAGE_PREFIX + 'copy_decimal_places');
            const parsed = saved !== null ? parseInt(saved, 10) : 8;
            State.copyDecimalPlaces = Number.isFinite(parsed) ? Math.min(CONSTANTS.MAX_COPY_DECIMALS, Math.max(0, parsed)) : CONSTANTS.MAX_COPY_DECIMALS;
            if (els.copyDecimalPlaces) els.copyDecimalPlaces.value = State.copyDecimalPlaces;
        },


        setMode: (mode) => {
            State.mode = mode;
            App.calculatePlan();
        },


        togglePriceMode: () => {
            if (!els.priceRangeMode) return;
            const mode = els.priceRangeMode.value;
            const fib = document.getElementById('fib-range-field');
            if (fib) fib.hidden = mode !== 'fibonacci';
            els.widthContainer?.classList.toggle('hidden', mode !== 'width');
            els.floorContainer?.classList.toggle('hidden', mode !== 'floor');
        },


        switchTab: (tab) => {
            State.activeTab = tab;
            const activeClass = "table-tab-btn buy-only-content flex-1 py-3 sm:py-2.5 text-xs font-medium text-[var(--color-primary)] border-b-2 border-[var(--color-primary)] transition-colors";
            const inactiveClass = "table-tab-btn sell-only-content flex-1 py-3 sm:py-2.5 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] border-b-2 border-transparent transition-colors";
            const activeClassSell = "table-tab-btn sell-only-content flex-1 py-3 sm:py-2.5 text-xs font-medium text-[var(--color-primary)] border-b-2 border-[var(--color-primary)] transition-colors";
            const inactiveClassBuy = "table-tab-btn buy-only-content flex-1 py-3 sm:py-2.5 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] border-b-2 border-transparent transition-colors";
            
            if (els.tabBuy) els.tabBuy.className = tab === 'buy' ? activeClass : inactiveClassBuy;
            if (els.tabSell) els.tabSell.className = tab === 'sell' ? activeClassSell : inactiveClass;
            els.panelBuy?.classList.toggle('hidden', tab !== 'buy');
            els.panelSell?.classList.toggle('hidden', tab !== 'sell');
        },


        updateModeLabels: () => {
            const buyLabel = 'Buy Orders';
            const sellLabel = 'Sell Orders';

            const tabBuyLabel = document.getElementById('tab-buy-label');
            const tabSellLabel = document.getElementById('tab-sell-label');
            if (tabBuyLabel) tabBuyLabel.textContent = buyLabel;
            if (tabSellLabel) tabSellLabel.textContent = sellLabel;

            const legendBuy = document.getElementById('legend-buy-label');
            const legendSell = document.getElementById('legend-sell-label');
            if (legendBuy) legendBuy.textContent = 'Buy';
            if (legendSell) legendSell.textContent = 'Sell';

            const labelBuySide = document.getElementById('label-buy-side');
            const labelSellSide = document.getElementById('label-sell-side');
            if (labelBuySide) labelBuySide.textContent = 'Buy Side';
            if (labelSellSide) labelSellSide.textContent = 'Sell Side';

            const labelAvgBuy = document.getElementById('label-avg-buy');
            const labelAvgSell = document.getElementById('label-avg-sell');
            if (labelAvgBuy) labelAvgBuy.textContent = 'Avg Buy';
            if (labelAvgSell) labelAvgSell.textContent = 'Avg Sell';

            const buyTableLastCol = document.getElementById('buy-table-last-col');
            const sellTableLastCol = document.getElementById('sell-table-last-col');
            if (buyTableLastCol) buyTableLastCol.textContent = 'Avg Price';
            if (sellTableLastCol) sellTableLastCol.textContent = 'Profit';

            const buyRangeLabel = document.getElementById('buy-range-label');
            const sellRangeLabel = document.getElementById('sell-range-label');
            if (buyRangeLabel) buyRangeLabel.textContent = 'Lowest order';
            if (sellRangeLabel) sellRangeLabel.textContent = 'Highest order';
        },

        updateCopyCellHighlight: () => {
            document.querySelectorAll('[data-copy-cell-id]').forEach((cell) => {
                const cellId = cell.getAttribute('data-copy-cell-id');
                cell.classList.toggle('copy-cell-selected', cellId === State.selectedCopyCellId);
                cell.classList.toggle('copy-cell-copied', State.copiedCellIds?.has(cellId));
            });
        },

        resetCopyCellHighlights: () => {
            State.selectedCopyCellId = null;
            if (State.copiedCellIds && typeof State.copiedCellIds.clear === 'function') {
                State.copiedCellIds.clear();
            } else {
                State.copiedCellIds = new Set();
            }
            App.updateCopyCellHighlight();
        },

        setFieldValidationState: (missingFieldIds = []) => {
            const ids = new Set(missingFieldIds);
            const fields = [
                els.startCap,
                els.currPrice,
                els.currPriceSell,
                els.buyFloor,
                els.sellCeiling,
                els.existQty, els.existAvg, els.rungsInput, els.executedRungs, els.depthInput, els.fibLevel, els.skew, els.feeValue
            ];
            fields.forEach((field) => {
                if (!field || !field.id) return;
                field.classList.toggle('input-required-missing', ids.has(field.id));
                field.setAttribute('aria-invalid', String(ids.has(field.id)));
            });
            const firstInvalid = fields.find(field => field?.id && ids.has(field.id));
            if (firstInvalid) App.revealField?.(firstInvalid);
        },

        setPendingOutputs: (validation) => {
            const missingIds = Array.isArray(validation?.missingIds) ? validation.missingIds : [];
            const invalidIds = Array.isArray(validation?.invalidIds) ? validation.invalidIds : [];
            const invalidMessages = Array.isArray(validation?.invalidMessages) ? validation.invalidMessages : [];
            const hasMultiple = [...new Set([...missingIds, ...invalidIds])].length > 1;
            const simpleMessage = hasMultiple
                ? 'Fix the fields highlighted in red.'
                : 'Fix the field highlighted in red.';
            const detailMessage = invalidMessages.length ? ` ${invalidMessages.join(' ')}` : '';

            App.setFieldValidationState([...new Set([...missingIds, ...invalidIds])]);
            App.syncPartialFillAction?.(null);
            window.hideDepthTooltip?.();
            const chartSummaryOverlay = document.getElementById('chart-summary-overlay');
            if (chartSummaryOverlay) chartSummaryOverlay.classList.add('hidden');

            const summaryIds = [
                'chart-summary-net-profit',
                'chart-summary-roi',
                'chart-summary-avg-buy',
                'chart-summary-avg-sell',
                'chart-summary-total-fees',
                'chart-summary-total-quantity',
                'chart-summary-buy-value',
                'chart-summary-buy-volume',
                'chart-summary-sell-value',
                'chart-summary-sell-volume',
                'plan-primary-value', 'plan-average-value', 'plan-order-count', 'plan-range', 'plan-order-total', 'plan-low-value',
                'orders-summary-count', 'orders-summary-quantity', 'orders-summary-fees'
            ];
            summaryIds.forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.textContent = '-';
            });

            const midPriceLabel = document.getElementById('mid-price-label');
            if (midPriceLabel) midPriceLabel.textContent = 'Complete required inputs to generate projections.';

            const chart = document.getElementById('depth-chart');
            if (chart) chart.innerHTML = '';

            const chartEmptyState = document.getElementById('chart-empty-state');
            if (chartEmptyState) {
                chartEmptyState.classList.remove('hidden');
                chartEmptyState.innerHTML = `<div class="outputs-empty-panel"><p class="outputs-empty-title">${simpleMessage}</p><p class="outputs-empty-subtitle">Chart and ladder values will appear once corrected.${detailMessage}</p></div>`;
            }

            const buyTbody = document.getElementById('buy-ladder-body');
            const sellTbody = document.getElementById('sell-ladder-body');
            const colSpan = State.showFees ? 6 : 5;
            const row = `
                <tr>
                    <td colspan="${colSpan}" class="px-4 py-5">
                        <div class="outputs-table-empty">
                            <p class="outputs-table-empty-title">${simpleMessage}</p>
                            <p class="outputs-table-empty-note">Table rows will appear once corrected.${detailMessage}</p>
                        </div>
                    </td>
                </tr>
            `;
            if (buyTbody) buyTbody.innerHTML = row;
            if (sellTbody) sellTbody.innerHTML = row;
        },


        updateUI: (plan) => {
            if (!plan) return;
            App.setFieldValidationState([]);
            const chartSummaryOverlay = document.getElementById('chart-summary-overlay');
            if (chartSummaryOverlay) chartSummaryOverlay.classList.remove('hidden');
            const chartEmptyState = document.getElementById('chart-empty-state');
            if (chartEmptyState) chartEmptyState.classList.add('hidden');
            const s = plan.summary;
            const displayCurrency = value => value === null ? '—' : Utils.fmtCurrDisplay(value);
            const partial = Boolean(plan.isPartialBuy);
            const profitNote = document.getElementById('profit-note');
            if (profitNote) profitNote.textContent = State.tradingMode === 'buy-only'
                ? (partial
                    ? `First ${plan.executedBuyCount} of ${plan.plannedBuyCount} buy orders filled; create a sell ladder to project profit.`
                    : 'Buy plan only; profit needs an exit price.')
                : s.netProfit === null ? 'Enter Average Cost Basis to calculate profit.'
                : partial ? `Sized from ${plan.executedBuyCount} of ${plan.plannedBuyCount} filled buy orders. Profit includes all trading fees.`
                : 'Assumes every order fills. Profit includes all trading fees.';
            const setTxt = (id, val) => { const el = document.getElementById(id); if(el) el.textContent = val; };
            const setCls = (id, cls) => { const el = document.getElementById(id); if(el) el.className = cls; };
            
            const orderPrices = [...plan.buyLadder, ...plan.sellLadder].map(r => r.price);
            const orderCount = partial
                ? (State.tradingMode === 'buy-only'
                    ? `${plan.executedBuyCount} of ${plan.plannedBuyCount} buy orders filled`
                    : `${plan.executedBuyCount} buy fills + ${plan.sellLadder.length} sell orders`)
                : `${orderPrices.length} orders`;
            const summaryMap = {
                'plan-primary-label': State.tradingMode === 'sell-only' ? 'Sell order value' : (partial ? 'Capital spent' : 'Buy order value'),
                'plan-primary-short': partial && State.tradingMode !== 'sell-only' ? 'Spent' : 'Value',
                'plan-average-short': State.tradingMode === 'sell-only' ? 'Avg exit' : 'Avg entry',
                'plan-primary-value': displayCurrency(State.tradingMode === 'sell-only' ? s.sellTotalValue : s.buyTotalValue),
                'plan-average-label': State.tradingMode === 'sell-only' ? 'Avg. net exit' : 'Average entry',
                'plan-average-value': displayCurrency(State.tradingMode === 'sell-only' ? s.avgSell : s.avgBuy),
                'plan-order-count': orderCount,
                'plan-order-total': partial ? `${plan.executedBuyCount} / ${plan.plannedBuyCount}` : String(orderPrices.length),
                'plan-range': `${Utils.fmtCurrDisplay(Math.min(...orderPrices))} – ${Utils.fmtCurrDisplay(Math.max(...orderPrices))}`,
                'plan-low-value': plan.buyLadder.length ? Utils.fmtCurrDisplay(Math.min(...plan.buyLadder.map(r => r.price))) : '—',
                'orders-summary-count': orderCount,
                'orders-summary-quantity': Utils.fmtNumDisplay(s.totalQuantity),
                'orders-summary-fees': Utils.fmtCurrDisplay(s.totalFees),
                'chart-summary-net-profit': displayCurrency(s.netProfit),
                'chart-summary-roi': s.roi === null ? '—' : Utils.fmtPct(s.roi),
                'chart-summary-avg-buy': displayCurrency(s.avgBuy),
                'chart-summary-avg-sell': displayCurrency(s.avgSell),
                'chart-summary-total-fees': Utils.fmtCurrDisplay(s.totalFees), 
                'chart-summary-total-quantity': Utils.fmtNumDisplay(s.totalQuantity),
                'chart-summary-buy-value': Utils.fmtCurrDisplay(s.buyTotalValue),
                'chart-summary-buy-volume': Utils.fmtNumDisplay(s.buyTotalVolume),
                'chart-summary-sell-value': Utils.fmtCurrDisplay(s.sellTotalValue),
                'chart-summary-sell-volume': Utils.fmtNumDisplay(s.sellTotalVolume)
            };
            Object.entries(summaryMap).forEach(([id, val]) => setTxt(id, val));
            setCls('chart-summary-net-profit', `summary-value font-bold ${s.netProfit >= 0 ? 'text-[var(--color-primary)]' : 'text-[var(--color-invalid)]'}`);
            setCls('chart-summary-roi', `summary-value font-bold ${s.roi >= 0 ? 'text-green-600' : 'text-red-500'}`);

            document.querySelectorAll('.fee-col').forEach(el => el.classList.toggle('hidden', !State.showFees));

            const renderRow = (r, isSell, formatValue) => {
                const side = isSell ? 'sell' : 'buy';
                const priceCellId = `${side}-${r.rung}-price`;
                const sizeCellId = `${side}-${r.rung}-size`;
                const selectedPriceClass = State.selectedCopyCellId === priceCellId ? 'copy-cell-selected' : '';
                const selectedSizeClass = State.selectedCopyCellId === sizeCellId ? 'copy-cell-selected' : '';
                const copiedPriceClass = State.copiedCellIds?.has(priceCellId) ? 'copy-cell-copied' : '';
                const copiedSizeClass = State.copiedCellIds?.has(sizeCellId) ? 'copy-cell-copied' : '';
                return `
                <td class="px-4 py-3 font-mono text-xs text-[var(--color-text-muted)]">${r.rung}</td>
                <td class="px-4 py-3 text-right font-mono"><button type="button" aria-label="Copy ${side} order ${r.rung} price: ${Utils.fmtNumDisplay(r.price)}" data-copy-cell-id="${priceCellId}" class="copy-value ${copiedPriceClass} ${selectedPriceClass}" onclick="App.copy('${r.price}', '${priceCellId}')">${Utils.fmtNumDisplay(r.price)}</button></td>
                <td class="px-4 py-3 text-right font-mono"><button type="button" aria-label="Copy ${side} order ${r.rung} quantity: ${Utils.fmtNumDisplay(r.assetSize)}" data-copy-cell-id="${sizeCellId}" class="copy-value ${copiedSizeClass} ${selectedSizeClass}" onclick="App.copy('${r.assetSize}', '${sizeCellId}')">${Utils.fmtNumDisplay(r.assetSize)}</button></td>
                <td class="px-4 py-3 text-right font-mono text-[var(--color-text-muted)]">${formatValue(r.capital)}</td>
                ${State.showFees ? `<td class="px-4 py-3 text-right font-mono text-[var(--color-text-muted)]">${Utils.fmtNumDisplay(r.fee)}</td>` : ''}
                <td class="px-4 py-3 text-right font-mono font-medium ${isSell ? (r.profit < 0 ? 'text-red-500' : 'text-green-600') : 'text-[var(--color-text-secondary)]'}">
                    ${r.unfilled ? 'Unfilled' : (isSell && r.profit === null ? '—' : Utils.fmtNumDisplay(isSell ? r.profit : r.avg))}
                </td>
            `;
            };

            const updateTable = (id, data, isSell) => {
                const tbody = document.getElementById(id);
                if (!tbody) return;
                const formatValue = isSell ? Utils.fmtNumDisplay : Utils.buyValueFormatter(data, 'capital');
                const colSpan = State.showFees ? 6 : 5;
                const spacerRow = `<tr><td colspan="${colSpan}" class="h-8"></td></tr>`;
                tbody.innerHTML = data.map((r, i) => 
                    `<tr class="${i%2===0?'table-row-even':'table-row-odd'}${r.unfilled ? ' unfilled-rung' : ''}">
                        ${renderRow(r, isSell, formatValue)}
                     </tr>`
                ).join('') + spacerRow;
            };
            const buyRows = State.tradingMode !== 'sell-only' && plan.unfilledBuyLadder?.length
                ? [...plan.buyLadder, ...plan.unfilledBuyLadder.map(r => ({ ...r, unfilled: true }))]
                : plan.buyLadder;
            updateTable('buy-ladder-body', buyRows, false);
            updateTable('sell-ladder-body', plan.sellLadder, true);

            App.redrawChart(plan);
            App.ensureTableBottomSpace();
        },

        copy: async (val, cellId = null) => {
            State.selectedCopyCellId = cellId || null;

            const decimals = Number.isFinite(State.copyDecimalPlaces) ? State.copyDecimalPlaces : CONSTANTS.MAX_COPY_DECIMALS;
            const formatted = Utils.formatForCopy(val, decimals);
            if (await Utils.copyToClipboard(formatted)) {
                if (cellId) State.copiedCellIds.add(cellId);
            }
            // A failed copy still counts: the user is told to copy the value manually.
            window.dispatchEvent(new Event('orderskew:copied'));
            App.updateCopyCellHighlight();
        },
        

        });
    };
})();
