// what kind of device the page is on: a coarse pointer or a small window is
// a phone or tablet, brave hides the hardware numbers, and the memory a
// device is missing counts as plenty rather than slow
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const install = (over = {}) => {
    globalThis.window = {
        matchMedia: (query) => ({ matches: over[query] === true }),
        ...over.window,
    };
    const navigatorProps = {
        hardwareConcurrency: over.cores,
        deviceMemory: over.memory,
        brave: over.brave,
        value: undefined,
        configurable: true,
    };
    Object.defineProperty(globalThis, 'navigator', {
        value: navigatorProps,
        configurable: true,
    });
};

const { isMobileDevice, isLowPowerDevice } = await import(
    '../../src/Application/Utils/Device.ts'
);

const clean = () => {
    delete globalThis.window;
    delete globalThis.navigator;
};

test('a coarse pointer or a small window says mobile', () => {
    install({ '(pointer: coarse)': true });
    assert.equal(isMobileDevice(), true);
    clean();
    install({ '(max-width: 820px)': true });
    assert.equal(isMobileDevice(), true);
    clean();
    install({ '(max-height: 520px)': true });
    assert.equal(isMobileDevice(), true);
    clean();
    install({});
    assert.equal(isMobileDevice(), false);
    clean();
});

test('few cores or little memory is low power, a missing memory is not', () => {
    install({ cores: 4 });
    assert.equal(isLowPowerDevice(), true);
    clean();
    install({ cores: 8, memory: 8 });
    assert.equal(isLowPowerDevice(), false);
    clean();
    // no deviceMemory at all (safari, firefox): not slow because of it
    install({ cores: 8 });
    assert.equal(isLowPowerDevice(), false);
    clean();
    install({ cores: 2 });
    assert.equal(isLowPowerDevice(), true);
    clean();
    // zero memory is a lie the browser can't make: still low
    install({ cores: 8, memory: 0 });
    assert.equal(isLowPowerDevice(), true);
    clean();
});

test('brave makes both numbers up, so only the phone check counts', () => {
    install({ brave: {}, cores: 2, memory: 1 });
    assert.equal(isLowPowerDevice(), false, 'not a phone: brave ignores its own numbers');
    clean();
    install({ brave: {}, '(pointer: coarse)': true });
    assert.equal(isLowPowerDevice(), true);
    clean();
});

test('a tiny window and a missing navigator still answer as a desktop', () => {
    install({ cores: 16, memory: 8 });
    assert.equal(isMobileDevice(), false);
    assert.equal(isLowPowerDevice(), false);
    clean();
});
