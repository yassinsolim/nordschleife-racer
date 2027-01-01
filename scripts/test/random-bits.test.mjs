// the random helpers: crypto when the browser has it, an xorshift stand-in
// when it hasn't, integers without modulo bias, a range that tolerates a
// single value, and a choice that answers with the fallback off an empty list
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const {
    randomUint32,
    randomFloat01,
    randomRange,
    randomInt,
    randomChoice,
} = await import('../../src/Application/Utils/Random.ts');

test('every draw is a full uint32, uniform enough to trust', () => {
    let min = Infinity;
    let max = -1;
    for (let i = 0; i < 10000; i++) {
        const value = randomUint32();
        assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffffff, `${value}`);
        min = Math.min(min, value);
        max = Math.max(max, value);
    }
    assert.ok(min < 2 ** 27, `small values happen (${min})`);
    assert.ok(max > 2 ** 32 - 2 ** 25, `large values happen (${max})`);
    // both ends reachable in floats too
    let sawLow = false;
    let sawHigh = false;
    for (let i = 0; i < 10000; i++) {
        const f = randomFloat01();
        assert.ok(f >= 0 && f < 1, `${f} in [0,1)`);
        if (f < 0.01) sawLow = true;
        if (f > 0.99) sawHigh = true;
    }
    assert.ok(sawLow && sawHigh, `both ends seen (${sawLow}, ${sawHigh})`);
});

test('randomInt has no modulo bias at the small side', () => {
    const counts = new Array(3).fill(0);
    for (let i = 0; i < 30000; i++) {
        const value = randomInt(3);
        assert.ok(value >= 0 && value < 3, `${value}`);
        counts[value]++;
    }
    // an unbiased 3-way draw: each bin about 10000, none far off
    counts.forEach((count, i) =>
        assert.ok(count > 8000 && count < 12000, `bin ${i}: ${count}`)
    );
    assert.equal(randomInt(0), 0);
    assert.equal(randomInt(-5), 0);
    assert.equal(randomInt(1), 0);
    assert.equal(randomInt(Number.NaN), 0);
    assert.equal(randomInt(1.9), 0); // floor is 1, so 0 is the only answer
});

test('randomRange keeps both ends and a single value is exact', () => {
    for (let i = 0; i < 2000; i++) {
        const value = randomRange(-2, 5);
        assert.ok(value >= -2 && value < 5, `${value}`);
    }
    assert.equal(randomRange(3, 3), 3);
    // swapped ends still land in the same span
    const a = randomRange(5, -1);
    assert.ok(a >= -1 && a < 5, `${a}`);
    assert.equal(randomRange(Number.NaN, 4), Number.NaN);
});

test('randomChoice answers with the fallback off an empty or junk list', () => {
    assert.equal(randomChoice([], 'none'), 'none');
    assert.equal(randomChoice('not an array', 'none'), 'none');
    const seen = new Set();
    for (let i = 0; i < 200; i++) seen.add(randomChoice(['a', 'b', 'c'], 'none'));
    assert.deepEqual([...seen].sort(), ['a', 'b', 'c']);
    assert.equal(randomChoice(['only']), 'only');
});
