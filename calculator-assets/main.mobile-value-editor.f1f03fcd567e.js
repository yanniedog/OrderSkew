// Double tap (or double click, Enter, Space) on the dock readout swaps it for a text box to type an exact value.
// The caller writes the committed number through the full form events, so validation and calculation are unchanged.
{
    const DOUBLE_TAP_MS = 350, DOUBLE_TAP_PX = 24;
    const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
    // Tolerates currency symbols, percent signs, thousands separators and whitespace.
    const parse = text => {
        const plain = String(text).replace(/[\s$%,]/g, '');
        return NUMBER.test(plain) ? Number(plain) : NaN;
    };
    function bind({ wrapper, output, editable, current, start, commit, invalid }) {
        const input = document.createElement('input');
        input.type = 'text';
        input.id = 'mobile-control-edit';
        input.className = 'mobile-value-input';
        input.setAttribute('inputmode', 'decimal');
        input.setAttribute('enterkeyhint', 'done');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('autocapitalize', 'off');
        input.setAttribute('spellcheck', 'false');
        input.setAttribute('aria-label', 'Exact value');
        input.hidden = true;
        wrapper.append(input);
        let editing = false, lastTap = null;
        const close = restoreFocus => {
            if (!editing) return;
            editing = false;
            input.hidden = true;
            output.hidden = false;
            wrapper.classList.toggle('is-editing', false);
            if (restoreFocus) wrapper.focus?.({ preventScroll: true });
        };
        const open = () => {
            if (editing || !editable()) return false;
            start();
            input.value = current();
            editing = true;
            output.hidden = true;
            input.hidden = false;
            wrapper.classList.toggle('is-editing', true);
            input.focus({ preventScroll: true });
            input.select?.();
            return true;
        };
        const finish = (apply, restoreFocus) => {
            if (!editing) return;
            const value = parse(input.value);
            close(restoreFocus);
            if (!apply) return;
            if (Number.isFinite(value)) commit(value);
            else invalid();
        };
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); finish(true, true); }
            if (event.key === 'Escape') { event.preventDefault(); finish(false, true); }
        });
        input.addEventListener('blur', () => finish(true, false));
        wrapper.addEventListener('dblclick', open);
        wrapper.addEventListener('keydown', event => {
            if (editing || event.target !== wrapper || !['Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            open();
        });
        // Not every browser synthesises dblclick from touch, so two quick taps in one place also open the editor.
        wrapper.addEventListener('pointerup', event => {
            const tap = { time: event.timeStamp, x: event.clientX ?? 0, y: event.clientY ?? 0 };
            const again = lastTap && tap.time - lastTap.time <= DOUBLE_TAP_MS
                && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) <= DOUBLE_TAP_PX;
            lastTap = again ? null : tap;
            if (again) open();
        });
        return { open, cancel: () => finish(false, false), isEditing: () => editing };
    }
    window.OrderSkewValueEditor = { parse, bind, DOUBLE_TAP_MS, DOUBLE_TAP_PX };
}
