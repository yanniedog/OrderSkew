// Wide screens reuse the mobile "Adjust plan" dock. The full settings form stays available as an optional left pane.
{
    const KEY = () => `${CONSTANTS.STORAGE_PREFIX}settings_pane`;
    const read = () => { try { return localStorage.getItem(KEY()) === 'open'; } catch { return false; } };
    const write = open => { try { localStorage.setItem(KEY(), open ? 'open' : 'closed'); } catch { /* Storage can be blocked. */ } };
    document.addEventListener('DOMContentLoaded', () => {
        const button = document.getElementById('desktop-settings-toggle');
        const grid = document.getElementById('main-content-grid');
        if (!button || !grid) return;
        const set = open => {
            grid.classList.toggle('settings-open', open);
            button.setAttribute('aria-expanded', String(open));
        };
        set(read());
        button.addEventListener('click', () => {
            const open = !grid.classList.contains('settings-open');
            set(open);
            write(open);
        });
    });
}
