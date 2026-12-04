// Single-column layouts read graph first; the two-pane layout reads settings first.
// The media query must match the two-pane rule in workspace.layout.css.
const TWO_PANE_QUERY = '(min-width:981px), (min-width:500px) and (max-height:660px)';
function orderWorkspace(twoPane) {
    const field = id => document.getElementById(id);
    const focused = document.activeElement;
    if (twoPane.matches) field('config-column').after(field('graph-column'));
    else field('config-column').before(field('graph-column'));
    if (focused !== document.activeElement) focused?.focus({ preventScroll: true });
}
document.addEventListener('DOMContentLoaded', () => {
    const twoPane = window.matchMedia(TWO_PANE_QUERY);
    orderWorkspace(twoPane);
    twoPane.addEventListener('change', () => orderWorkspace(twoPane));
    window.addEventListener('orderskew:plan-ready', () => {
        // Modal focus restoration runs in a mutation observer before the next frame.
        requestAnimationFrame(() => {
            if (!twoPane.matches) window.scrollTo({ top: 0, behavior: 'instant' });
        });
    });
});
