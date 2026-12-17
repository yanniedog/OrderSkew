# Trading Plan Calculator

An interactive, browser-based tool for designing and stress-testing staged buy and sell ladders. The interface couples capital allocation controls with rich visualisations so traders can iterate on execution plans, quantify fees, and export a complete run-book.

## Optional Fibonacci settings

Choose Fibonacci under Range to measure each level from the first order. At $100 with a 61.8% drop, five buys land at $100, $76.40, $61.80, $50 and $38.20. Sells mirror these increases above $100. This selects Fibonacci spacing automatically. Choosing a different spacing keeps the endpoint.

Enter 2 to 1,000 orders per side. Smaller counts sample the levels including both ends. Extra orders split the widest gap at the golden ratio. For percentage or fixed ranges, standalone Fibonacci spacing still measures levels across the chosen range and bisects extra gaps.

Fibonacci skew is independent. At 0 the shares are equal. At 100 the weights follow 1, 1, 2, 3, 5 and so on for buy capital and sell quantity. Intermediate settings blend those shares. With many orders at full skew, early allocations can be extremely small.

On the mobile dial, reselect Range, Orders or Skew to cycle its options. Double-tap the selected value to enter an exact count.

## Features
- Guided configuration form for capital, ladder width, skew, and rung count with instant plan recalculation.
- Advanced mode supporting sell-only adjustments, equal-quantity overrides, absolute, relative or Fibonacci price spacing, and configurable trading fees (percent or fixed) with settlement controls.
- Dual D3-powered charts that visualise buy and sell ladders, including hover tooltips and executed rung tracking.
- Detailed buy/sell order tables with progressive averages, fee disclosure, and net profit projections.
- Snapshot exports to CSV, XLS, and PDF powered by `html2canvas` and `jsPDF` for downstream reporting.
- Responsive Tailwind CSS layout optimised for desktop and mobile review.

## Getting Started
1. Ensure you have a modern desktop browser (latest Chrome, Edge, Firefox, or Safari).
2. Clone or download this repository.
3. Open `index.html` directly in your browser, or run a lightweight HTTP server for local development:
   ```bash
   # Python 3
   python -m http.server 8000
   ```
4. Adjust the configuration sliders and settings tabs; the plan summary, charts, and ladders update automatically on every change.

## Exporting Plans
- Use the **Export Options** menu to download CSV, XLS, or PDF snapshots.
- CSV/XLS exports include current settings, summary metrics, and side-by-side ladders.
- PDF export captures the on-screen layout (configuration, charts, and tables) for quick sharing.

## Architecture Notes
- `index.html` hosts the static app shell and loads CDN dependencies (Tailwind CSS, D3.js v7, `html2canvas`, and `jsPDF`).
- Core logic is split across focused scripts: `app.js` (shared constants/state/calculator primitives), `main.panels.js`, `main.session.js`, `main.ui.js`, `main.calculator.js`, `main.events.workspace.js`, and `main.js` (bootstrap/composition).
- `State.currentPlanData` remains the single source of truth so charts, tables, exports, and summaries stay consistent.
- Sell-only workflows clone baseline buy ladders, track executed rungs, and derive existing positions for accurate profit and fee calculations.

## Development Tips
- Keep browser dev tools open to monitor console logs and verify there are no warnings/errors while editing.
- When extending the calculator, preserve DRY principles by updating shared helpers (formatting, fee handling, export builders) instead of duplicating logic.
- If you introduce new dependencies, prefer CDN builds compatible with static hosting since the project is currently serverless.

## Former tools

The five standalone tools and their backend source, shared assets, tests, lockfiles and history are preserved in [orderskew-tools-archive](https://github.com/yanniedog/orderskew-tools-archive). They are no longer hosted or developed in OrderSkew.

## Verification

Use Node 22+. Run `npm run test:calculator` locally. After deployment, run `npm run test:production:all`; it verifies calculator availability, deployed asset hashes/parity and real 404/410 responses for former tool routes on both production domains.
