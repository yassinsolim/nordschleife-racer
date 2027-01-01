// the settings kept in localStorage: the driving line mode and where a solo
// drive starts. a blocked storage keeps the defaults, a junk value too
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
};

const { readLineMode, writeLineMode } = await import(
    '../../src/Application/Racing/Track/lineMode.ts'
);
const { readStartTrack, writeStartTrack } = await import(
    '../../src/Application/Racing/Track/startTrack.ts'
);

test('the driving line reads back what was written and junk falls back to off', () => {
    store.clear();
    assert.equal(readLineMode(), 'off');
    writeLineMode('full');
    assert.equal(readLineMode(), 'full');
    writeLineMode('braking');
    assert.equal(readLineMode(), 'braking');
    // a tampered value: the default stands
    store.set('yassinverse:nordschleife:drivingLine:v1', 'bananas');
    assert.equal(readLineMode(), 'off');
    store.set('yassinverse:nordschleife:drivingLine:v1', 'FULL');
    assert.equal(readLineMode(), 'off');
});

test('the start track reads back drift or ring, anything else is the ring', () => {
    store.clear();
    assert.equal(readStartTrack(), 'ring');
    writeStartTrack('drift');
    assert.equal(readStartTrack(), 'drift');
    writeStartTrack('ring');
    assert.equal(readStartTrack(), 'ring');
    store.set('yassinverse:startTrack:v1', 'nürburgring');
    assert.equal(readStartTrack(), 'ring');
});

test('a blocked storage keeps the game running on the defaults', () => {
    store.clear();
    const setItem = globalThis.window.localStorage.setItem;
    const getItem = globalThis.window.localStorage.getItem;
    globalThis.window.localStorage.setItem = () => {
        throw new Error('QuotaExceeded');
    };
    globalThis.window.localStorage.getItem = () => {
        throw new Error('blocked');
    };
    try {
        // neither write nor read throws
        writeLineMode('full');
        writeStartTrack('drift');
        assert.equal(readLineMode(), 'off');
        assert.equal(readStartTrack(), 'ring');
    } finally {
        globalThis.window.localStorage.setItem = setItem;
        globalThis.window.localStorage.getItem = getItem;
    }
});
