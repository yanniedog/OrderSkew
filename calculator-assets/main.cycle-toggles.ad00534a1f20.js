// One button that steps through a set of states by activating the existing control for the next state.
// The underlying controls stay the source of truth for validation, unsaved-change prompts and recalculation.
(function () {
    window.OrderSkewCycle = {
        bind(button, { name, steps, current, activate }) {
            if (!button) return () => {};
            const position = () => Math.max(0, steps.findIndex(([key]) => key === current()));
            const refresh = () => {
                const [, label] = steps[position()];
                const [, nextLabel] = steps[(position() + 1) % steps.length];
                button.setAttribute('aria-label', `${name}: ${label}. Activate to switch to ${nextLabel}.`);
                const text = button.querySelector('.cycle-text');
                if (text) text.textContent = label;
            };
            button.addEventListener('click', () => {
                activate(steps[(position() + 1) % steps.length][0]);
                refresh();
            });
            refresh();
            return refresh;
        }
    };
})();
