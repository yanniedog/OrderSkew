// OrderSkew module: attachEventMethods
(function () {
    window.OrderSkewModules = window.OrderSkewModules || {};

    window.OrderSkewModules.attachEventMethods = (App, els) => {
        Object.assign(App, {
        bindEvents: () => {
            const menuCloseRegistry = [];
            const closeAllMenusExcept = (keepOpenFn) => {
                menuCloseRegistry.forEach((closeFn) => {
                    if (closeFn !== keepOpenFn) closeFn();
                });
            };

            if (window.OrderSkewBindChartEvents) window.OrderSkewBindChartEvents(App, els);
            if (window.OrderSkewBindIntroEvents) window.OrderSkewBindIntroEvents(App, els);

            // Fees Toggle
            if (els.showFeesToggle) {
                els.showFeesToggle.addEventListener('change', () => {
                    State.showFees = els.showFeesToggle.checked;
                    App.updateUI(State.currentPlanData);
                });
            }

            // Copy decimal places
            if (els.copyDecimalPlaces) {
                els.copyDecimalPlaces.addEventListener('input', () => {
                    const v = parseInt(els.copyDecimalPlaces.value, 10);
                    State.copyDecimalPlaces = Number.isFinite(v) ? Math.min(CONSTANTS.MAX_COPY_DECIMALS, Math.max(0, v)) : CONSTANTS.MAX_COPY_DECIMALS;
                    els.copyDecimalPlaces.value = State.copyDecimalPlaces;
                    localStorage.setItem(CONSTANTS.STORAGE_PREFIX + 'copy_decimal_places', String(State.copyDecimalPlaces));
                    if (State.currentPlanData) {
                        App.updateUI(State.currentPlanData);
                        App.redrawChart();
                    }
                });
            }

            // Slider Syncs
            const syncSlider = (slider, input, display) => {
                if (!slider || !input) return;
                slider.addEventListener('input', () => {
                    input.value = slider.value;
                    if(display) display.textContent = slider.value;
                    App.debouncedCalc();
                });
                input.addEventListener('input', () => {
                    if (input.value !== '' && input.validity.valid) slider.value = input.value;
                    if(display) display.textContent = input.value;
                    App.debouncedCalc();
                });
                if(display) display.textContent = slider.value;
            };

            syncSlider(els.rungs, els.rungsInput, els.rungsDisplay);
            syncSlider(els.depth, els.depthInput, els.depthDisplayLabel);
            
            // Skew Sync
            if (els.skew) {
                els.skew.addEventListener('input', () => {
                    App.debouncedCalc();
                });
            }

            // Format currency inputs with commas
            Utils.bindCurrencyInput(els.startCap, App.debouncedCalc);
            Utils.bindCurrencyInput(els.currPrice, App.debouncedCalc);
            Utils.bindCurrencyInput(els.currPriceSell, App.debouncedCalc);

            // Standard Inputs
            const inputs = [els.buyFloor, els.sellCeiling, els.existQty, els.existAvg, els.feeValue];
            inputs.forEach(el => { if(el) el.addEventListener('input', App.debouncedCalc); });

            // Fee Type Toggle Buttons
            const feeTypePercent = document.getElementById('fee_type_percent');
            const feeTypeFixed = document.getElementById('fee_type_fixed');
            const feeDollarPrefix = document.getElementById('fee_dollar_prefix');
            if (feeTypePercent && feeTypeFixed) {
                const updateFeeType = (value) => {
                    if (els.feeType) els.feeType.value = value;
                    if (value === 'percent') {
                        feeTypePercent.classList.add('active');
                        feeTypeFixed.classList.remove('active');
                        if (feeDollarPrefix) feeDollarPrefix.classList.add('hidden');
                        if (els.feeValue) els.feeValue.style.paddingLeft = '';
                    } else {
                        feeTypeFixed.classList.add('active');
                        feeTypePercent.classList.remove('active');
                        if (feeDollarPrefix) feeDollarPrefix.classList.remove('hidden');
                        if (els.feeValue) els.feeValue.style.paddingLeft = '2.5rem';
                    }
                    App.calculatePlan();
                };
                feeTypePercent.addEventListener('click', () => updateFeeType('percent'));
                feeTypeFixed.addEventListener('click', () => updateFeeType('fixed'));
                updateFeeType('percent');
            }

            // Spacing Mode Toggle Buttons
            let previousSpacing = null;
            const spacingButtons = document.querySelectorAll('.spacing-mode-btn');
            const updateSpacingModeUI = value => spacingButtons.forEach(button => {
                button.classList.toggle('active', button.dataset.value === value);
            });
            spacingButtons.forEach(button => button.addEventListener('click', () => {
                previousSpacing = null;
                els.spacingMode.value = button.dataset.value;
                els.spacingMode.dispatchEvent(new Event('change'));
            }));
            updateSpacingModeUI(els.spacingMode?.value || 'absolute');

            // Range Type Toggle Buttons
            const rangeButtons = document.querySelectorAll('.range-type-btn');
            const updateRangeTypeUI = value => rangeButtons.forEach(button => {
                button.classList.toggle('active', button.dataset.value === value);
            });
            CONSTANTS.FIB_DEPTHS.forEach(depth => els.fibLevel.add(new Option(depth + '%', depth)));
            els.fibLevel.value = '61.8';
            els.fibLevel.addEventListener('input', () => App.calculatePlan());
            els.skewMode.addEventListener('change', () => App.calculatePlan());
            rangeButtons.forEach(button => button.addEventListener('click', () => {
                const next = button.dataset.value, current = els.priceRangeMode.value;
                if (current === next) return;
                if (next === 'floor') App.fixedBoundsFromRange?.();
                if (next === 'fibonacci') {
                    previousSpacing = els.spacingMode.value;
                    els.spacingMode.value = 'fibonacci';
                } else if (current === 'fibonacci' && previousSpacing) {
                    els.spacingMode.value = previousSpacing;
                    previousSpacing = null;
                }
                updateSpacingModeUI(els.spacingMode.value);
                els.priceRangeMode.value = next;
                els.priceRangeMode.dispatchEvent(new Event('change'));
            }));
            window.addEventListener('orderskew:loaded', () => { previousSpacing = null; });
            updateRangeTypeUI(els.priceRangeMode.value);

            // Selects
            [els.priceRangeMode, els.feeSettlement, els.spacingMode].forEach(el => {
                if(el) el.addEventListener('change', (e) => {
                    if (e.target === els.priceRangeMode) {
                        App.togglePriceMode();
                        updateRangeTypeUI(els.priceRangeMode.value);
                    }
                    if (e.target === els.spacingMode) updateSpacingModeUI(els.spacingMode.value);
                    App.calculatePlan();
                });
            });

            // Direct workspace choices keep all three strategies one action away.
            const modeOptions = [...document.querySelectorAll('.mode-dropdown-option')];
            const buyModeInputs = document.getElementById('buy-mode-inputs');
            const sellModeInputs = document.getElementById('sell-mode-inputs');
            const currentPriceSell = document.getElementById('current_price_sell');
            let autoQuantity = null;
            const prefillSellQuantity = (mode) => {
                if (mode !== 'sell-only' || State.tradingMode === 'sell-only' || !els.existQty) return;
                const suggested = Calculator.suggestSellQuantity({
                    held: els.existQty.value.trim(), previous: autoQuantity, plan: State.currentPlanData });
                if (suggested === null) return;
                autoQuantity = suggested;
                els.existQty.value = suggested;
            };
            const setTradingMode = (mode) => {
                State.tradingMode = mode;
                State.sellOnlyMode = mode === 'sell-only';
                State.buyOnlyMode = mode === 'buy-only';
                if (els.sellOnlyCheck) els.sellOnlyCheck.checked = State.sellOnlyMode;
                if (els.startCapLabel) els.startCapLabel.textContent = 'Initial Capital';
                modeOptions.forEach(option => option.setAttribute('aria-pressed', String(option.dataset.mode === mode)));
                buyModeInputs?.classList.toggle('hidden', State.sellOnlyMode);
                sellModeInputs?.classList.toggle('hidden', !State.sellOnlyMode);
                document.body.classList.toggle('sell-mode-active', State.sellOnlyMode);
                document.body.classList.toggle('buy-only-mode-active', State.buyOnlyMode);
                if (State.sellOnlyMode) App.switchTab('sell');
                else if (State.buyOnlyMode) App.switchTab('buy');
                else State.sellOnlyHighestExecuted = null;
                App.updateModeLabels();
                App.calculatePlan();
            };
            App.setTradingMode = setTradingMode;
            const chooseMode = (mode) => { prefillSellQuantity(mode); App.prefillPartialSellBasis?.(mode); setTradingMode(mode); };
            modeOptions.forEach((option, index) => {
                option.addEventListener('click', () => chooseMode(option.dataset.mode));
                option.addEventListener('keydown', event => {
                    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1
                        : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
                    if (!direction) return;
                    event.preventDefault();
                    const next = modeOptions[(index + direction + modeOptions.length) % modeOptions.length];
                    next.focus();
                    chooseMode(next.dataset.mode);
                });
            });
            setTradingMode(State.tradingMode);

            // Sync price inputs between modes
            if (currentPriceSell && els.currPrice) {
                currentPriceSell.addEventListener('input', () => {
                    els.currPrice.value = currentPriceSell.value;
                    App.debouncedCalc();
                });
                els.currPrice.addEventListener('input', () => {
                    currentPriceSell.value = els.currPrice.value;
                });
            }

            // Legacy checkbox handler
            if (els.sellOnlyCheck) {
                els.sellOnlyCheck.addEventListener('change', () => {
                    setTradingMode(els.sellOnlyCheck.checked ? 'sell-only' : 'buy-sell');
                });
            }

            // Tabs & Buttons
            if (els.tabBuy) els.tabBuy.addEventListener('click', () => App.switchTab('buy'));
            if (els.tabSell) els.tabSell.addEventListener('click', () => App.switchTab('sell'));
            if (els.themeBtn) els.themeBtn.addEventListener('click', App.toggleTheme);

            const setupMenuToggle = ({ buttonEl, dropdownEl, itemSelector }) => {
                if (!buttonEl || !dropdownEl) return;

                const openClasses = ['opacity-100', 'visible'];
                const closedClasses = ['opacity-0', 'invisible'];

                const isOpen = () => dropdownEl.classList.contains('opacity-100');

                const close = () => {
                    dropdownEl.classList.remove(...openClasses);
                    dropdownEl.classList.add(...closedClasses);
                    buttonEl.setAttribute('aria-expanded', 'false');
                };

                dropdownEl.addEventListener('keydown', (event) => {
                    if (event.key === 'Escape') { close(); buttonEl.focus(); }
                });
                buttonEl.addEventListener('keydown', (event) => {
                    if (event.key === 'Escape') close();
                });

                const open = () => {
                    closeAllMenusExcept(close);
                    dropdownEl.classList.remove(...closedClasses);
                    dropdownEl.classList.add(...openClasses);
                    buttonEl.setAttribute('aria-expanded', 'true');
                };

                const toggle = () => {
                    if (isOpen()) {
                        close();
                    } else {
                        open();
                    }
                };

                menuCloseRegistry.push(close);

                buttonEl.addEventListener('click', (event) => {
                    event.stopPropagation();
                    toggle();
                });

                document.addEventListener('click', (event) => {
                    if (!dropdownEl.contains(event.target) && !buttonEl.contains(event.target) && isOpen()) {
                        close();
                    }
                });

                if (itemSelector) {
                    dropdownEl.addEventListener('click', (event) => {
                        const item = event.target.closest(itemSelector);
                        if (item && isOpen()) {
                            // Defer close for links so navigation isn't cancelled when dropdown hides
                            const isLink = item.tagName === 'A' && item.getAttribute('href');
                            if (isLink) {
                                setTimeout(close, 0);
                            } else {
                                close();
                            }
                        }
                    });
                }
            };

            // Actions Menu Toggle
            const actionsMenuBtn = document.getElementById('actions-menu-btn');
            const actionsMenuDropdown = document.getElementById('actions-menu-dropdown');
            setupMenuToggle({
                buttonEl: actionsMenuBtn,
                dropdownEl: actionsMenuDropdown,
                itemSelector: '[data-menu-close-on-click]',
            });

            const downloadBtn = document.getElementById('download-csv-btn');
            if (downloadBtn) downloadBtn.addEventListener('click', App.exportCSV);
            const quickLoadConfigFile = document.getElementById('quick-load-config-file');
            if (quickLoadConfigFile) quickLoadConfigFile.addEventListener('change', App.loadConfig);

            // QR Modal and donation addresses
            const DONATION_ADDRESSES = {
                sol: 'F6mjNXKBKzjmKTK1Z9cWabFHZYtxMg8rojuNuppX2EG1',
                ada: '',
                bnb: '',
                doge: '',
                xmr: ''
            };
            const DONATION_LABELS = { sol: 'SOL wallet', ada: 'ADA wallet', bnb: 'BNB wallet', doge: 'DOGE wallet', xmr: 'XMR wallet' };
            const donationChain = document.getElementById('donation-chain');
            const donationAddress = document.getElementById('donation-address');
            const donationCopy = document.getElementById('donation-copy');
            const donationQr = document.getElementById('donation-qr');
            const donationNetworkLabel = document.getElementById('donation-network-label');
            const updateDonationUI = (chain) => {
                const addr = DONATION_ADDRESSES[chain] || '';
                if (donationAddress) {
                    donationAddress.textContent = addr || 'Address not configured';
                    donationAddress.dataset.address = addr;
                }
                if (donationNetworkLabel) donationNetworkLabel.textContent = DONATION_LABELS[chain] || 'Wallet';
                if (donationCopy) donationCopy.disabled = !addr;
                if (donationQr && typeof QRCode !== 'undefined') {
                    donationQr.innerHTML = '';
                    if (addr) new QRCode(donationQr, { text: addr, width: 160, height: 160 });
                }
            };
            if (donationChain) {
                donationChain.addEventListener('change', () => updateDonationUI(donationChain.value));
            }
            if (donationCopy && donationAddress) {
                donationCopy.addEventListener('click', () => {
                    const addr = donationAddress.dataset.address;
                    if (addr) Utils.copyToClipboard(addr);
                });
            }
            if (donationAddress) {
                donationAddress.addEventListener('click', () => {
                    const addr = donationAddress.dataset.address;
                    if (addr) Utils.copyToClipboard(addr);
                });
            }
            const toggleModal = Utils.bindModal(els.qrModal, [els.solBtn], [els.qrBackdrop, els.qrClose]);
            if (els.qrModal && els.solBtn) {
                els.solBtn.addEventListener('click', () => {
                    const chain = donationChain?.value || 'sol';
                    updateDonationUI(chain);
                });
            }

            // Global Escape key handler
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    if (els.qrModal?.classList.contains('open')) toggleModal(false);
                    if (window._orderSkewToggleHowItWorks) window._orderSkewToggleHowItWorks(false);
                }
            });

            // Make helper tooltips clickable
            const helperTooltips = document.querySelectorAll('.helper-tooltip');
            helperTooltips.forEach(tooltipBtn => {
                // Create tooltip content div if it doesn't exist
                if (!tooltipBtn.dataset.tooltipInitialized) {
                    tooltipBtn.dataset.tooltipInitialized = 'true';
                    const title = tooltipBtn.getAttribute('title');
                    if (title) {
                        tooltipBtn.removeAttribute('title'); // Remove native tooltip
                        
                        const tooltipContent = document.createElement('div');
                        tooltipContent.className = 'helper-tooltip-popup hidden absolute z-50 mt-2 p-2 bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg shadow-lg text-xs text-[var(--color-text-secondary)] max-w-xs';
                        tooltipContent.textContent = title;
                        tooltipBtn.parentElement.style.position = 'relative';
                        tooltipBtn.parentElement.appendChild(tooltipContent);
                        
                        tooltipBtn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const isHidden = tooltipContent.classList.contains('hidden');
                            // Close all other tooltips
                            document.querySelectorAll('.helper-tooltip-popup').forEach(t => {
                                if (t !== tooltipContent) t.classList.add('hidden');
                            });
                            tooltipContent.classList.toggle('hidden', !isHidden);
                        });
                    }
                }
            });
            
            // Close tooltips when clicking outside
            document.addEventListener('click', (e) => {
                if (!e.target.closest('.helper-tooltip') && !e.target.closest('.helper-tooltip-popup')) {
                    document.querySelectorAll('.helper-tooltip-popup').forEach(tooltip => {
                        tooltip.classList.add('hidden');
                    });
                }
            });
        },

        });
    };
})();
