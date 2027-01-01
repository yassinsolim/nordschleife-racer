// the drift park's own board on this device: runs are kept in
// localStorage, corrupted or foreign json is dropped, entries sort best
// score first with the quicker lap on a tie, the list is capped, and
// storage failures lose nothing already counted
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
        setItemFails: false,
    },
    location: { search: '' },
};
// LocalDriftBoard.write guards setItem with try/catch: flip a flag by
// wrapping it
const originalSet = globalThis.window.localStorage.setItem;
globalThis.window.localStorage.setItem = (key, value) => {
    if (globalThis.window.localStorage.setItemFails) throw new Error('full');
    originalSet(key, value);
};

const { default: LocalDriftBoard, byScore } = await import(
    '../../src/Application/Racing/Leaderboard/LocalDriftBoard.ts'
);

const entry = (over = {}) => ({
    name: 'Mohamed',
    score: 1000,
    lapTimeMs: 60000,
    carId: 'm4',
    ...over,
});

test('a fresh device starts with an empty board and a run lands on it', () => {
    store.clear();
    const board = new LocalDriftBoard();
    assert.deepEqual(board.entries, []);
    const added = board.add(entry({ score: 4321 }));
    assert.equal(added.source, 'local');
    assert.match(added.id, /^local-\d+-/);
    assert.equal(board.getTop().length, 1);
    // and it survived the round trip through storage
    const again = new LocalDriftBoard();
    assert.equal(again.getTop()[0].score, 4321);
});

test('junk in storage reads as nothing instead of throwing', () => {
    store.clear();
    store.set('yassinverse:driftpark:scores:v1', 'not json at all');
    assert.deepEqual(new LocalDriftBoard().entries, []);
    store.set('yassinverse:driftpark:scores:v1', JSON.stringify([null, 42, 'x', {}]));
    assert.deepEqual(new LocalDriftBoard().entries, []);
});

test('runs come back best score first and the quicker lap wins a tie', () => {
    store.clear();
    const board = new LocalDriftBoard();
    board.add(entry({ name: 'slow', score: 100, lapTimeMs: 90000 }));
    board.add(entry({ name: 'tie-quick', score: 300, lapTimeMs: 50000 }));
    board.add(entry({ name: 'top', score: 900 }));
    board.add(entry({ name: 'tie-slow', score: 300, lapTimeMs: 70000 }));
    assert.deepEqual(
        board.getTop(10).map((e) => e.name),
        ['top', 'tie-quick', 'tie-slow', 'slow']
    );
    assert.equal(byScore(entry({ score: 10, lapTimeMs: 5 }), entry({ score: 20, lapTimeMs: 1 })), 10);
});

test('the board keeps the best 64 runs, nothing more', () => {
    store.clear();
    const board = new LocalDriftBoard();
    for (let i = 0; i < 70; i++) board.add(entry({ score: 1000 + i }));
    assert.equal(board.entries.length, 64);
    assert.equal(board.entries[0].score, 1069);
    assert.equal(board.entries[63].score, 1006);
});

test('a full storage device still keeps its run in memory', () => {
    store.clear();
    const board = new LocalDriftBoard();
    globalThis.window.localStorage.setItemFails = true;
    const added = board.add(entry({ score: 77 }));
    globalThis.window.localStorage.setItemFails = false;
    assert.equal(added.score, 77);
    assert.equal(board.getTop(1)[0].score, 77);
    // and the next board still starts clean rather than throwing
    assert.deepEqual(new LocalDriftBoard().entries, []);
});
