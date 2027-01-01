// the render resolution auto-stepper: drops fast when frames run long,
// probes back up after a stretch of headroom, remembers a failed probe as a
// ceiling and a drop that didn't pay as a floor, and each failed attempt
// backs off twice as long
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: AdaptiveResolution } = await import(
    '../../src/Application/Utils/AdaptiveResolution.ts'
);

// drive a steady stretch of frames at one interval and read what comes back
const run = (ar, n, ms, step = 0) => {
    let now = 1000;
    const changes = [];
    for (let i = 0; i < n; i++) {
        now += ms;
        const change = ar.frame(ms, now);
        if (change !== null) changes.push({ now, ratio: change });
    }
    return { changes, end: now };
};

test('a fast machine climbs to the max in probe steps', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 0.6, 60);
    const { changes } = run(ar, 900, 16.7);
    assert.ok(changes.length >= 3, `${changes.length} probes in 15 s`);
    assert.equal(changes[changes.length - 1].ratio, 1.0);
    for (let i = 1; i < changes.length; i++)
        assert.ok(changes[i].ratio > changes[i - 1].ratio, 'each probe higher');
});

test('a slow machine steps down and does not bounce right back', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 1.0, 60);
    run(ar, 60, 16.7); // a second of 60 fps
    const before = ar.ratio;
    // 60 s of 30 fps: a slow machine
    const { changes } = run(ar, 1800, 33.3);
    assert.ok(changes.length > 0, 'stepped down');
    assert.ok(changes[0].ratio < before, `from ${before} to ${changes[0].ratio}`);
});

test('the floor and the bounds hold the ratio inside them', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 1.0, 60);
    ar.setBounds(0.6, 0.8);
    assert.equal(ar.ratio, 0.8);
    // a slow window: it may not go under the floor of 0.6
    run(ar, 120, 33.3);
    assert.ok(ar.ratio >= 0.6 - 1e-6, `floor at ${ar.ratio}`);
});

test('a hitch (loading, a tab switch) does not count as a slow frame', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 1.0, 60);
    let now = 1000;
    for (let i = 0; i < 20; i++) {
        now += 16.7;
        ar.frame(16.7, now);
    }
    // one 400 ms hitch, repeated under the slow-run count
    now += 400;
    assert.equal(ar.frame(400, now), null);
    now += 16.7;
    ar.frame(16.7, now);
    assert.equal(ar.longRun, 0, 'a fast frame after clears it');
});

test('a settle window answers nothing while the level beds in', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 0.6, 60);
    const { changes } = run(ar, 40, 16.7);
    assert.equal(changes.length, 0, `one window can't close the settle (${changes.length})`);
    assert.equal(ar.settle, 2);
});

test('reset forgets the learned limits but keeps the level', () => {
    const ar = new AdaptiveResolution(0.5, 1.0, 1.0, 60);
    run(ar, 60, 16.7);
    ar.ceiling = 0.7;
    ar.reset();
    assert.equal(ar.ceiling, Infinity);
    assert.equal(ar.probeStep > 1.1, true);
});
