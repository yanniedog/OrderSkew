// Saving, the editable asset tag, and unsaved-change prompts.
document.addEventListener('DOMContentLoaded', () => {
    const field = id => document.getElementById(id);
    const { OrderSkewConfig: Config, OrderSkewSession: Session, OrderSkewEls: els } = window;
    const assetInput = field('plan-asset'), savedAtLabel = field('plan-saved-at');
    const saveDialog = field('save-dialog'), unsavedDialog = field('unsaved-dialog');
    const saveInput = field('save-asset'), saveError = field('save-error');
    const signature = () => JSON.stringify([Config.capture(els), Config.sanitizeAsset(assetInput.value)]);
    const tracker = Session.create(signature());
    const defaults = Config.capture(els);
    let afterDecision = null;

    const formatSaved = iso => new Date(iso).toLocaleString(undefined,
        { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const setMeta = ({ asset = '', savedAt = null }) => {
        assetInput.value = asset;
        savedAtLabel.hidden = !savedAt;
        savedAtLabel.textContent = savedAt ? `Saved ${formatSaved(savedAt)}` : '';
    };
    const notify = text => {
        const toast = field('toast');
        toast.textContent = text;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2500);
    };

    const updateFileName = () => {
        field('save-filename').textContent = Config.fileName(saveInput.value, new Date());
        saveError.hidden = true;
    };
    const openSave = then => {
        afterDecision = then || null;
        saveInput.value = assetInput.value;
        updateFileName();
        saveDialog.showModal();
        saveInput.focus();
    };
    const confirmSave = event => {
        event.preventDefault();
        if (!Config.sanitizeAsset(saveInput.value)) {
            saveError.textContent = 'Enter the stock or crypto asset this plan is for.';
            saveError.hidden = false;
            saveInput.focus();
            return;
        }
        const info = App.saveConfig(saveInput.value);
        setMeta(info);
        tracker.markSaved(signature());
        saveDialog.close();
        notify(`Saved ${info.fileName}`);
        const next = afterDecision;
        afterDecision = null;
        next?.();
    };
    field('save-dialog-form').addEventListener('submit', confirmSave);
    saveInput.addEventListener('input', updateFileName);
    field('save-cancel').addEventListener('click', () => { afterDecision = null; saveDialog.close(); });
    field('quick-save-config-btn').addEventListener('click', () => openSave());

    const askToSave = (message, then, title = 'Save before changing?') => {
        if (unsavedDialog.open || saveDialog.open) return;
        afterDecision = then || null;
        field('unsaved-dialog-title').textContent = title;
        field('unsaved-message').textContent = message;
        unsavedDialog.showModal();
    };
    field('unsaved-save').addEventListener('click', () => {
        const next = afterDecision;
        unsavedDialog.close();
        openSave(next);
    });
    field('unsaved-continue').addEventListener('click', () => {
        tracker.acknowledge();
        const next = afterDecision;
        afterDecision = null;
        unsavedDialog.close();
        next?.();
    });
    unsavedDialog.addEventListener('cancel', () => { afterDecision = null; });

    const CHANGE_MESSAGE = 'You copied a value from the order table for this plan, and it is not saved. '
        + 'Save it first so you can return to exactly what you entered on your exchange.';
    const REPLACE_MESSAGE = 'This plan has unsaved changes. Save it before replacing it?';
    const settingControls = '#config-column :is(input, select, .mode-dropdown-option, .segmented-control button), '
        + ':is(#mobile-parameter-orders, #mobile-parameter-range, #mobile-parameter-skew)[aria-selected="true"], #mobile-control-slider, #mobile-step-up, #mobile-step-down, #chart-mode-cycle, #partial-fill-action';
    const idleKeys = ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape', 'CapsLock'];
    const caretKeys = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'];
    const editsValue = (event, control) => {
        if (control.id.startsWith('mobile-parameter-')) return event.type === 'click';
        if (event.type !== 'keydown') return true;
        if (event.ctrlKey || event.metaKey || event.altKey || idleKeys.includes(event.key) || /^F\d+$/.test(event.key)) return false;
        const typing = control.matches('input:not([type=range]):not([type=checkbox])');
        return !(typing && caretKeys.includes(event.key));
    };
    const clickableControls = 'button, [role=option], .mode-dropdown-option, input[type=checkbox], input[type=radio]';
    const replayBlockedEdit = control => {
        if (!control.isConnected) return;
        if (control.matches(clickableControls)) control.click();
        else control.focus();
    };
    const intercept = event => {
        const control = event.isTrusted && event.target.closest?.(settingControls);
        if (!control || !editsValue(event, control) || !tracker.needsSaveBeforeChange(signature())) return;
        event.preventDefault();
        event.stopPropagation();
        askToSave(CHANGE_MESSAGE, () => replayBlockedEdit(control));
    };
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'keydown', 'beforeinput']
        .forEach(type => document.addEventListener(type, intercept, { capture: true, passive: false }));

    const replacePrompt = () => {
        const current = signature();
        if (tracker.needsSaveBeforeChange(current)) return CHANGE_MESSAGE;
        return tracker.hasUnsavedChanges(current) ? REPLACE_MESSAGE : null;
    };
    const fileInput = field('quick-load-config-file');
    field('open-plan-btn').addEventListener('click', () => {
        const message = replacePrompt();
        if (message) askToSave(message, () => fileInput.click());
        else fileInput.click();
    });
    const startOver = field('start-over-btn');
    startOver.addEventListener('click', event => {
        const message = event.isTrusted && replacePrompt();
        if (!message) return;
        event.stopImmediatePropagation();
        askToSave(message, () => startOver.click());
    }, true);

    const RESET_MESSAGE = 'Resetting restores the default plan. Save your current plan first?';
    const resetPlan = () => {
        window.State.sellOnlyHighestExecuted = null;
        App.applyConfig(defaults);
        [els.startCap, els.currPrice, els.currPriceSell].forEach(el => { el.value = Utils.formatNumberWithCommas(el.value); });
        setMeta({});
        App.resetCopyCellHighlights();
        App.setView('chart');
        tracker.markSaved(signature());
        notify('Plan reset');
    };
    const onResetClick = event => {
        const message = event.isTrusted && (tracker.needsSaveBeforeChange(signature()) || tracker.hasUnsavedChanges(signature()))
            ? RESET_MESSAGE : null;
        if (message) askToSave(message, resetPlan, 'Save before resetting?');
        else resetPlan();
    };
    // Toolbar Reset is the primary control; the more-options item shares the same save-first path.
    ['reset-plan-btn', 'reset-plan-menu-btn'].forEach(id => field(id).addEventListener('click', onResetClick));

    window.addEventListener('orderskew:copied', () => tracker.expose(signature()));
    window.addEventListener('orderskew:loaded', event => {
        setMeta(event.detail);
        tracker.markSaved(signature());
    });
    window.addEventListener('beforeunload', event => {
        if (!tracker.shouldPromptOnLeave(signature())) return;
        event.preventDefault();
        event.returnValue = '';
    });
});
