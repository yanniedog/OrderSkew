// Single-column layouts read graph first; the two-pane layout reads settings first.
// The media query must match the two-pane rule in workspace.layout.css.
const TWO_PANE_QUERY = '(min-width:981px), (min-width:600px) and (max-height:660px)';
function orderWorkspace(twoPane) {
    const field = id => document.getElementById(id);
    const focused = document.activeElement;
    if (twoPane.matches) field('config-column').after(field('graph-column'));
    else field('config-column').before(field('graph-column'));
    if (focused !== document.activeElement) focused?.focus({ preventScroll: true });
}
function reserveDockSpace() {
    const dock = document.getElementById('mobile-controls');
    if (!dock) return;
    if (window.innerHeight < 740) dock.open = false;
    const update = () => {
        const height = dock.getBoundingClientRect().height;
        document.documentElement.style.setProperty('--mobile-dock-space', height ? `calc(${Math.ceil(height)}px + 20px + env(safe-area-inset-bottom))` : '0px');
    };
    update();
    if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(dock);
    window.addEventListener('resize', update);
}
document.addEventListener('DOMContentLoaded', () => {
    const twoPane = window.matchMedia(TWO_PANE_QUERY);
    orderWorkspace(twoPane);
    twoPane.addEventListener('change', () => orderWorkspace(twoPane));
    reserveDockSpace();
    window.addEventListener('orderskew:plan-ready', () => {
        // Modal focus restoration runs in a mutation observer before the next frame.
        requestAnimationFrame(() => {
            if (!twoPane.matches) window.scrollTo({ top: 0, behavior: 'instant' });
        });
    });
});
