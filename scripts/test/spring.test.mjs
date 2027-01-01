// the camera's critically damped spring: moves toward a target without ever
// overshooting it, converges at the same pace whatever the frame rate, and
// setting it snaps without a leftover velocity
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { Spring } = await import(
    '../../src/Application/Racing/Camera/spring.ts'
);

test('the spring settles on the target without overshooting', () => {
    for (const omega of [2, 8, 20]) {
        const spring = new Spring();
        let worst = 0;
        for (let i = 0; i < 600; i++)
            worst = Math.max(worst, spring.step(1, omega, 1 / 60) - 1);
        assert.ok(spring.value > 0.999, `${omega} rad/s settles: ${spring.value}`);
        assert.ok(worst <= 1e-9, `${omega} rad/s never overshoots (max ${worst})`);
    }
});

test('the pace is the same at 30, 60 and 144 fps', () => {
    // drive the same simulated seconds at three frame rates from the same
    // start, and compare how far along they got
    const settled = (dt, frames) => {
        const spring = new Spring();
        spring.value = 0;
        spring.velocity = 1;
        for (let i = 0; i < frames; i++) spring.step(2, 6, dt);
        return spring.value;
    };
    const p30 = settled(1 / 30, 30);
    const p60 = settled(1 / 60, 60);
    const p144 = settled(1 / 144, 144 * (30 / 60) * 2); // same second, near enough
    const spread = Math.max(p30, p60, p144) - Math.min(p30, p60, p144);
    assert.ok(spread < 0.02, `30/60/144 fps within 2% (${spread.toFixed(4)})`);
    // and it has actually moved most of the way
    assert.ok(p60 > 1 && p60 < 2, `progressive, not instant (${p60.toFixed(3)})`);
});

test('the spring moves in place: stepping costs nothing to the collector', () => {
    // nothing is allocated in step, so a long run stays flat in memory
    const spring = new Spring();
    let before = 0;
    // eslint-disable-next-line no-undef
    if (globalThis.gc) globalThis.gc();
    before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 200000; i++) spring.step(i % 3, 10, 1 / 60);
    if (globalThis.gc) globalThis.gc();
    const grown = process.memoryUsage().heapUsed - before;
    assert.ok(grown < 4 * 1024 * 1024, `heap grew ${(grown / 1024).toFixed(0)} KiB`);
});

test('set snaps and forgets the velocity', () => {
    const spring = new Spring();
    spring.step(0, 10, 1 / 60);
    spring.step(0, 10, 1 / 60);
    spring.set(5);
    assert.equal(spring.value, 5);
    assert.equal(spring.velocity, 0);
    // a fresh step starts from rest at the new value
    const next = spring.step(5, 10, 1 / 60);
    assert.equal(next, 5);
});

test('a zero dt changes nothing, and a big one still lands short of the target', () => {
    const spring = new Spring();
    spring.value = 3;
    spring.velocity = -2;
    assert.equal(spring.step(3, 10, 0), 3);
    // one big step, the way a tab wake hands the spring a long frame
    const value = spring.step(0, 4, 2);
    assert.ok(value > 0 && value < 3, `halfway after a long frame (${value.toFixed(3)})`);
});
