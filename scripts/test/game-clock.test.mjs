// the game clock: a delta clamped to 50 ms so a tab hidden for a minute
// doesn't throw the physics, reset to 16 ms when the tab comes back, and a
// start that only moves when the loading screen ends without keeping the
// idle clock
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

let clock = 1000;
performance.now = () => clock;

let rafCallbacks = [];
globalThis.window = {
    requestAnimationFrame: (cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
    },
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener: () => {},
    matchMedia: () => ({ matches: false }),
};
// keep the shim document but watch what it's asked: the clock reads the
// visibility state, the ui bus registers its listener on the same document
const uiListeners = new Map();
globalThis.document.visibilityState = 'visible';
globalThis.document.addEventListener = (name, cb) => {
    uiListeners.set(name, cb);
};
globalThis.document.dispatchEvent = (event) => {
    const cb = uiListeners.get(event.type);
    if (cb) cb(event);
};

const { default: Time } = await import('../../src/Application/Utils/Time.ts');
const UIEventBus = (await import('../../src/Application/UI/EventBus.ts')).default;

// one raf tick with the clock advanced
const tickBy = (ms) => {
    clock += ms;
    const cbs = rafCallbacks;
    rafCallbacks = [];
    cbs.forEach((cb) => cb());
};

test('a delta is clamped to 50 ms however long the frame took', () => {
    const time = new Time();
    assert.equal(time.delta, 16);
    tickBy(200);
    assert.equal(time.delta, 50);
    assert.equal(time.elapsed, 200);
    // a normal 16 ms frame keeps its delta
    tickBy(16);
    assert.equal(time.delta, 16);
    // and a backwards clock clamps to nothing
    clock -= 100;
    tickBy(-100);
    assert.equal(time.delta, 0);
});

test('coming back to the tab measures from now, not from before', () => {
    const time = new Time();
    tickBy(5000);
    // the tab was hidden: visibility flips visible
    clock += 60000;
    uiListeners.get('visibilitychange')();
    tickBy(16);
    assert.equal(time.delta, 16, 'the 60 s away is not one delta');
    assert.equal(time.elapsed, 65016, 'only the start moves, not the elapsed');
});

test('the loading screen reset moves the start unless the clock is kept', () => {
    const time = new Time();
    tickBy(5000);
    assert.equal(time.elapsed, 5000);
    // loading ends: the start moves to now, but only the next tick sees it
    UIEventBus.dispatch('loadingScreenDone', {});
    assert.equal(time.elapsed, 5000);
    tickBy(16);
    assert.equal(time.elapsed, 16, 'a fresh clock');
    assert.equal(time.delta, 16);
    // ...but a loading screen that keeps the clock leaves it running
    clock += 4000;
    UIEventBus.dispatch('loadingScreenDone', { keepClock: true });
    tickBy(16);
    assert.equal(time.elapsed, 4032);
});
