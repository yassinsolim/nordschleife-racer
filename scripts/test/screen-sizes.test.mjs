// the screen's size: read once, then again on every resize, with the pixel
// ratio capped at 2 however many dots the screen has
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const screen = { width: 1280, height: 720, ratio: 1, resizeCbs: [] };
globalThis.window = {
    innerWidth: screen.width,
    innerHeight: screen.height,
    devicePixelRatio: screen.ratio,
    addEventListener: (name, cb) => {
        if (name === 'resize') screen.resizeCbs.push(cb);
    },
    matchMedia: () => ({ matches: false }),
};

const { default: Sizes } = await import('../../src/Application/Utils/Sizes.ts');

const resize = (width, height, ratio) => {
    screen.width = width;
    screen.height = height;
    screen.ratio = ratio;
    globalThis.window.innerWidth = width;
    globalThis.window.innerHeight = height;
    globalThis.window.devicePixelRatio = ratio;
    screen.resizeCbs.forEach((cb) => cb());
};

test('the size reads the window and the ratio is capped at 2', () => {
    const sizes = new Sizes();
    assert.deepEqual([sizes.width, sizes.height, sizes.pixelRatio], [1280, 720, 1]);
    // a phone with 3 dots per css pixel still renders at 2
    resize(390, 844, 3);
    assert.equal(sizes.pixelRatio, 2);
    assert.deepEqual([sizes.width, sizes.height], [390, 844]);
    // a fractional ratio under the cap is kept
    resize(1280, 720, 1.5);
    assert.equal(sizes.pixelRatio, 1.5);
});

test('a resize fires the event with the new size on the bus', () => {
    const sizes = new Sizes();
    const fired = [];
    sizes.on('resize', () => fired.push(sizes.width));
    resize(1920, 1080, 1);
    assert.deepEqual(fired, [1920]);
    assert.deepEqual([sizes.width, sizes.height], [1920, 1080]);
    assert.equal(fired.length, 1, 'one resize, one event');
});
