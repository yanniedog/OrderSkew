const test = require('node:test');
const assert = require('node:assert/strict');
const harness = require('./calculator-harness.cjs');

const wide = { currPrice: 73.11, priceRangeMode: 'floor', buyFloor: 5.849,
    spacingMode: 'fibonacci', rungsInput: 7, startCap: 50000 };

function assertIncreasing(h, plan) {
    const rows = [...plan.buyLadder, ...plan.unfilledBuyLadder];
    for (const key of ['capital', 'netCapital']) {
        const show = h.Utils.buyValueFormatter(rows, key, key === 'netCapital');
        const displayed = rows.map(row => Number(show(row[key]).replace(/[$,]/g, '')));
        for (let i = 1; i < rows.length; i++) {
            assert.ok(rows[i].price < rows[i - 1].price);
            assert.ok(rows[i][key] > rows[i - 1][key], key + ' must increase at ' + i);
            assert.ok(displayed[i] > displayed[i - 1], key + ' must display a higher amount at ' + i);
        }
    }
    const budget = h.els.feeSettlement.value === 'external' ? 'netCapital' : 'capital';
    const spent = rows.reduce((sum, row) => sum + row[budget], 0);
    assert.ok(Math.abs(spent - Number(h.els.startCap.value)) < 1e-7);
}

test('seven fixed-price Fibonacci orders increase for every positive standard skew setting', () => {
    const h = harness(wide, 'buy-only');
    for (let skew = 1; skew <= 100; skew++) {
        h.els.skew.value = String(skew);
        const plan = h.calculate();
        assertIncreasing(h, plan);
        if (skew === 50) {
            const [above, last] = plan.buyLadder.slice(-2);
            assert.equal(above.price.toFixed(4), '20.2429');
            assert.equal(last.price, 5.849);
            assert.ok(last.capital > 1.1 * above.capital);
        }
    }
});

test('positive skew increases gross and net buys across fee types, partial fills and spacing', () => {
    for (const feeType of ['percent', 'fixed']) for (const feeSettlement of ['netted', 'external']) {
        for (const spacingMode of ['absolute', 'relative', 'fibonacci']) {
            const h = harness({ ...wide, spacingMode, skew: 1, feeType, feeSettlement,
                priceRangeMode: 'fibonacci', fibLevel: 88.6, executedRungs: 4 }, 'buy-sell');
            const plan = h.calculate();
            assert.equal(plan.buyLadder.length, 4);
            assertIncreasing(h, plan);
        }
    }
});

test('dense ladders and small skews preserve differences through display rounding', () => {
    for (const skew of [1e-12, 0.1, 1, 50, 100]) {
        const h = harness({ ...wide, startCap: 100, skew, rungsInput: 1000 }, 'buy-only');
        assertIncreasing(h, h.calculate());
    }
});

test('zero skew stays flat and Fibonacci skew still starts with two equal weights', () => {
    const zero = harness({ ...wide, skew: 0 }).calculate().buyLadder;
    assert.ok(zero.every(r => r.capital === zero[0].capital));
    const fib = harness({ ...wide, skewMode: 'fibonacci', skew: 100 }).calculate().buyLadder;
    assert.equal(fib[1].capital, fib[0].capital);
    assert.equal(fib[2].capital, 2 * fib[0].capital);
});
