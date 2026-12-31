// which ghost races you: none, your best, a rival or the record, the picked
// board lap by its card, and how a pick or a mode is kept in the season's
// storage. sanitizes what comes back out before it's raced against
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

const {
    GHOST_MODES,
    sanitizeGhostPick,
    readGhostPick,
    writeGhostPick,
    readGhostMode,
    writeGhostMode,
} = await import('../../src/Application/Racing/Ghost/ghostMode.ts');
const { SEASON_TAG } = await import('../../src/Application/Racing/Leaderboard/season.ts');

const PICK_KEY = `yassinverse:nordschleife:ghostLap${SEASON_TAG}`;
const MODE_KEY = 'yassinverse:nordschleife:ghostMode:v1';

test('the menu always offers the four, the picked lap joins them', () => {
    assert.deepEqual(GHOST_MODES, ['off', 'best', 'rival', 'record']);
});

test('a pick is cleaned: unknown cars, junk and silly laps are refused', () => {
    assert.equal(sanitizeGhostPick({ id: 'row-1', name: 'Late Braker', lapTimeMs: 480_000, carId: 'amg-one' }).name, 'Late Braker');
    // C0 control characters go, graphic ones like the bidi override stay:
    // only the profile badge strips those
    assert.equal(sanitizeGhostPick({ id: 'row-1', name: 'Bot\u0007Name', lapTimeMs: 480_000, carId: 'amg-one' }).name, 'BotName');
    assert.equal(sanitizeGhostPick({ id: 'row-1', lapTimeMs: 480_000, carId: 'no-such-car' }), null);
    assert.equal(sanitizeGhostPick({ id: '', lapTimeMs: 480_000, carId: 'amg-one' }), null);
    assert.equal(sanitizeGhostPick({ id: 'row-1', lapTimeMs: 900, carId: 'amg-one' }), null);
    assert.equal(sanitizeGhostPick({ id: 'row-1', lapTimeMs: 7_200_001, carId: 'amg-one' }), null);
    assert.equal(sanitizeGhostPick({ id: 'row-1', lapTimeMs: 'not-a-time', carId: 'amg-one' }), null);
    assert.equal(sanitizeGhostPick('nonsense'), null);
    // control characters and long names fall back to a clean one
    assert.equal(sanitizeGhostPick({ id: 'row-1', name: '\u0000\u0001', lapTimeMs: 480_000, carId: 'amg-one' }).name, 'Driver');
    assert.equal(sanitizeGhostPick({ id: 'row-1', name: 'x'.repeat(30), lapTimeMs: 480_000, carId: 'amg-one' }).name.length, 16);
    // fractional lap times are floored
    assert.equal(sanitizeGhostPick({ id: 'row-1', lapTimeMs: 480_000.9, carId: 'amg-one' }).lapTimeMs, 480_000);
});

test('the picked lap is kept per season and comes back clean', () => {
    store.clear();
    assert.equal(readGhostPick(), null, 'nothing picked yet');
    writeGhostPick({ id: 'row-1', name: 'Late Braker', lapTimeMs: 480_000, carId: 'amg-one' });
    assert.equal(store.get(PICK_KEY), JSON.stringify({ id: 'row-1', name: 'Late Braker', lapTimeMs: 480_000, carId: 'amg-one' }));
    const pick = readGhostPick();
    assert.equal(pick.carId, 'amg-one');
    assert.equal(pick.lapTimeMs, 480_000);

    // last season's pick doesn't come back
    store.set(PICK_KEY.replace('@v8', '@v7'), JSON.stringify({ id: 'old', name: 'Old', lapTimeMs: 480_000, carId: 'amg-one' }));
    store.clear();
    assert.equal(readGhostPick(), null);

    // what storage holds is sanitized on the way out
    store.set(PICK_KEY, JSON.stringify({ id: 'row-1', lapTimeMs: 480_000, carId: 'amg-one', extra: true }));
    const again = readGhostPick();
    assert.deepEqual(again, { id: 'row-1', name: 'Driver', lapTimeMs: 480_000, carId: 'amg-one' });
    store.set(PICK_KEY, '{broken');
    assert.equal(readGhostPick(), null);
    store.set(PICK_KEY, JSON.stringify({ id: 'row-1', lapTimeMs: 480_000, carId: 'not-a-car' }));
    assert.equal(readGhostPick(), null);
    store.set(PICK_KEY, JSON.stringify(480_000));
    assert.equal(readGhostPick(), null);
});

test('a mode is kept, an unknown one falls back to the query or off', () => {
    store.clear();
    assert.equal(readGhostMode(), 'off', 'no query, nothing stored');
    writeGhostMode('rival');
    assert.equal(store.get(MODE_KEY), 'rival');
    assert.equal(readGhostMode(), 'rival');

    // a broken stored mode falls back before the query is read
    store.set(MODE_KEY, 'ghost');
    assert.equal(readGhostMode(), 'off');
    store.set(MODE_KEY, 'lap');
    assert.equal(readGhostMode(), 'off', 'a picked lap needs a pick');
    // the ?ghostReplay query turns the record on even with nothing picked
    window.location.search = '?ghostReplay';
    try {
        assert.equal(readGhostMode(), 'record');
        writeGhostPick({ id: 'row-1', name: 'Late Braker', lapTimeMs: 480_000, carId: 'amg-one' });
        store.set(MODE_KEY, 'lap');
        assert.equal(readGhostMode(), 'lap', 'with a pick the mode stands');
        store.set(MODE_KEY, 'rubbish');
        assert.equal(readGhostMode(), 'record', 'the query wins again');
    } finally {
        window.location.search = '';
    }
});
