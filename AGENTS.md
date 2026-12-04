# OrderSkew project instructions

OrderSkew is the standalone Trading Plan Calculator. Former tools are preserved in https://github.com/yanniedog/orderskew-tools-archive and must not be reintroduced here.

## Required verification

- Node 22+, no root dependencies to install.
- Run `npm run test:calculator` and JavaScript syntax checks before merge.
- Before claiming a deploy complete, run `npm run test:production:all` from the repository root. It must exit 0. Fix, redeploy and rerun on failure.
- Final deploy reports must include the exact command, exit code and pass/fail summary by check group. Never describe unrun checks as passed.
- The production suite verifies www/apex calculator availability and asset MIME types, hashes and local parity on each origin, plus real 404/410 responses for retired tool/hub routes and supported API method/path pairs. It has no skip flags or backend/tool tests.
- Browser QA must cover desktop/mobile calculator edits, light/dark themes, live graph/table updates and console errors.

## Pull request review and merge gates

The same profile as AR-app and AR-local; the canonical steps are in `WORKFLOW.md` and `.github/MERGE_POLICY.md`.

- Required checks on `main`: `calculator` and `bot-feedback-gate`, squash-only merges, conversation resolution required. Reviewers (CodeRabbit, Sourcery, Codex connector, Copilot, Gemini) are advisory and never block merge liveness, but their substantive feedback is not.
- Every agent must read all bot and human review threads on its PR, post one `## Feedback plan`, implement the valid findings in one push, reply in-thread with `Implemented`, `Deferred` or `Declined` plus evidence, and resolve each thread. Check with `npm run pr:bot-feedback-check -- --pr <n>`.
- Monitor gates once per turn (`gh pr checks <n> --required`; no watch or sleep loops). Squash merge only when both required checks are green on the current head and the task authorizes merging: `npm run pr:arm-and-park -- --pr <n>`.
- Late (post-merge) bot feedback must be prevented by waiting for gates and reviews first. If it still appears, run `npm run pr:bot-feedback-audit` and fix every substantive thread in a follow-up PR.
- Settings (admin token, outside the PR): `npm run repo-merge-settings:apply` and `npm run branch-protection:apply`. Keep exactly one Codex-equivalent reviewer path enabled.
- `scripts/*.mjs` and `scripts/lib/` are vendored from `cursor-global-workflow`; mirror any local fix back to that repo, and keep them exempt from the file-size limits. Local fixes over the vendored baseline: admin enforcement always on, no shell interpolation of branch names, `pr:merge` runs the gates first, full review-thread comment pagination, quota/noise bot threads ignored by the gate.

## Hosting

Production: https://www.orderskew.com. Static deploys follow main pushes. Root `404.html` prevents the static host's SPA fallback from serving the calculator at former tool paths. Do not restore redirects to the tools hub.

The retirement handlers under `functions/` only return HTTP 410 for former tool APIs/pages on every method, bypassing cached static responses. They must never call former backends or store data. Root calculator assets remain static.

The former Vercel Domain Name Wizard backend project is disconnected from this Git repository. Its historical deployments and data are retained separately; it must not deploy from OrderSkew or gate calculator changes.

## Calculator


- **Entry**: root `index.html`; static, CDN deps. No build step. Local dev: e.g. `python -m http.server 8000`.
- **Workspace design**: `workspace.css` owns tokens and the shell; `workspace.layout.css` owns the page layout, `workspace.controls.css`, `workspace.results.css`, `workspace.responsive.css`, `workspace.dialogs.css` and `workspace.session.css` separate controls, output, breakpoints, dialogs and the save/asset UI. The root page has its own header/footer and does not load the shared subpage frame. Keep calculator interactions instant. Check light/dark themes, mode buttons, settings tabs, overview accounting, menus and dialogs after UI changes.
- **Fixed chart layout**: One chart stays on screen while the user switches settings tabs (Plan, Range, Allocation, Fees; `main.panels.js`) so every change is visible instantly. The chart is hidden only in the Orders view of the Chart/Orders switch. Two-pane layout (settings left, chart right) applies at `min-width:981px` or short landscape (on tall wide screens the left pane is opt-in, see Desktop dock layout); `TWO_PANE_QUERY` in `main.mobile-workspace.js` must match `workspace.layout.css`. Cards are never stacked into long vertical lists; the header carries only Open, Save and a menu. There is no landing intro, jump navigation or advanced-mode toggle.
- **Fixed shell, no stacked cards**: below the two-pane breakpoint (`main.mobile-workspace.js` and `workspace.layout.css` share the query) the page is `100dvh` and never scrolls. The graph fills the space above the always-open "Adjust plan" dock (it cannot be collapsed); the dial covers every plan parameter including fees, bounds/spacing/fee-type modes and sell-only cost basis, and the Chart/Orders switch is the only other view (there is no Settings view). `--mobile-dock-space` reserves room for the fixed dock; keep the dock, stats strip, toolbars and footnote compact so the Buy and sell chart stays tall (about 340px at 390x844) and the dial's `Starting price` label never clips. On the single-column layout every binary or three-way choice is one cycle button (`main.cycle-toggles.js`): the chart toolbar's Buy/Sell legend cycles Buy, Buy and sell, Sell by clicking the matching `.mode-dropdown-option`, Quantity/Value cycles chart units and the Chart/Orders button switches views, each by clicking its original control and announcing current and next state in its `aria-label`. The segmented Chart/Orders and Quantity/Value controls keep their ids and are hidden below the two-pane breakpoint, where they are shown instead of the cycle buttons. Switching to sell-only with an untouched held quantity prefills it from the buy plan's volume (`Calculator.suggestSellQuantity`). Summary metrics use an auto-fit grid that wraps and never scrolls horizontally. Desktop follows the same toolbar and metrics rules with the segmented toggles. Do not reintroduce sticky or stacked cards.
- **Desktop dock layout**: screens at least 981px wide and 661px tall (`DOCK_DESKTOP` in `workspace.desktop.css`, mirrored in the stats-strip query of `workspace.responsive.css`) reuse the phone layout: connected single-row stats strip, a chart that fills the fixed shell and the same "Adjust plan" dock (`main.mobile-controls.js`, `workspace.mobile-controls.css`, shared `main.slider-model.js`) centered at the bottom with the Buy/Sell legend as the mode cycle. The stacked-slider form (`#config-column`, `main.desktop-sliders.js`, typed fields) is secondary: the dock's "All settings" button (`main.desktop-dock.js`) opens it as a left pane and remembers the choice. Short wide screens (height 660px or less) keep the always-visible form and hide the dock. Do not fork dock logic for desktop; extend the shared files.
- **Mobile live control**: `main.mobile-controls.js` connects a vertical, snap-to-center parameter dial (selection band plus up/down cues) to one horizontal slider. Preserve the full-form events as the source of truth, mode-aware parameter visibility, keyboard selection, collapse/reopen, and shared holdable fine-step buttons. Releasing the slider (change, pointerup/cancel, touchend, keyup) pinned at a soft end re-derives the scale from the current value via `expandedBounds` in `main.slider-model.js`, exactly as the step buttons do, without writing the value; true bounds (orders, range, skew, fee %, binary options, zero quantity, buy-low ceiling, sell-high floor) stay pinned. Switching parameters or modes must cancel held steps.
- **Mobile graph view**: `main.mobile-workspace.js` places the sticky graph above the settings on single-column layouts and returns to the top after guided setup. Wheel haptics must degrade gracefully on unsupported devices.
- **Saved plans and unsaved changes**: Saved JSON is version 2 with optional `asset` and `savedAt`; files named `orderskew_<asset>_<YYYYMMDD-HHMMSS>.json` (`main.config.js`). Older files without these fields must keep loading. `main.session.js` is the pure dirty-state tracker (copy or order viewing arms a prompt before the next settings change when the plan differs from the saved baseline); `main.session.ui.js` owns the save dialog, unsaved prompt, editable asset tag and `beforeunload` (native browser prompt only). Regression tests live in `tests/session.test.cjs`.
- **Ladder placement**: every ladder includes the starting price and the range end. `prices()` in `calculator.plan.js` places the first rung exactly at the starting price and the last at the range end (evenly in absolute or by ratio in relative spacing), so a single plan's buy and sell ladders both start at the starting price. The label is "Starting price" everywhere.
- **Constant phone chart**: Phones (max-width 700px) always show the same six stat cells in two fixed 38px rows (buy-only fills the last two with Orders and Lowest buy), hide the "Adjust plan" title row and chart footnote visually (still announced), and drop the chart axis title, so the chart is the same size in buy, buy + sell and sell modes. Keep toolbars and the dock single-height in every mode; verify by measuring `#depth-chart` per mode in a browser.
- **Asset versions**: Edit the root source files, then run `npm run assets:calculator` and commit both `index.html` and generated `calculator-assets/`. Each deployed filename includes a hash of its content; do not edit generated copies. Production overrides short cache lifetimes, so query versions and revalidation headers alone did not protect returning sessions. Content filenames make long caching safe. `npm run test:calculator` rejects stale references, missing/tampered artifacts and obsolete generated filenames. Hashes normalize CRLF/LF for portable checkouts.
- **Readability and disclosure**: Keep primary labels and table values at least 16px, supporting text at least 14px, and inputs at least 44px high. `main.disclosure.js` keeps collapsed summaries aligned with current settings. Changing modes, loading a plan or using guided setup must preserve accurate summaries; invalid settings must reveal the affected tab and field. Narrow layouts reflow instead of shrinking text.
- **Calculator checks**: Node 22+, no root dependencies to install. Run `npm run test:calculator` for accounting, validation, precision, configuration and CSV regressions. CI runs this command and JavaScript syntax checks. Browser QA must also cover the root calculator at desktop and mobile widths; the numerical suite does not establish browser or production correctness.


## Code Quality Standards


- **Max file size**: 300 lines (flag for review), 500+ lines (trigger refactor).
- **Max function size**: 50 lines.
- **DRY**: No duplicate code across 3+ locations.
- **Modularity**: Single responsibility per file/function.

