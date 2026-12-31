// the sector clock: splits only at the two named corners, only forward and
// only a little way past the split (a reset or a shortcut doesn't jump one),
// the third split lands with the lap, and the best splits per car are kept
// across a reload. the real season storage prefix and splits from the
// RaceManager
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

const { default: SectorTimer } = await import(
    '../../src/Application/Racing/Lap/SectorTimer.ts'
);
const { SEASON_TAG } = await import('../../src/Application/Racing/Leaderboard/season.ts');

// the splits the manager builds from the track sections
const BOUNDS = [7720 / 20765, 14228 / 20765];
const NAMES = ['T13 to Breidscheid', 'Breidscheid to Brünnchen', 'Brünnchen to the line'];

const timer = () => new SectorTimer(BOUNDS, NAMES, 'ring');

// a steady lap of lapMs ms: progress and the lap clock from where the last
// drive stopped, so calls chain like the manager's updates
// a split's clock: near its corner, the crossing frame puts it a step past
const nearSplit = (value, ms) => Math.abs(value - ms) < 3_000;

const drive = (sectors, lapMs, { to = 1, frames = 400, from = 0 } = {}) => {
    for (let i = 1; i <= frames; i++) {
        const progress = from + (to - from) * (i / frames);
        sectors.update(progress, progress * lapMs, true);
    }
};

test('splits land in order and only just past their corner', () => {
    const sectors = timer();
    drive(sectors, 480_000, { to: BOUNDS[0] - 0.01 });
    assert.equal(sectors.current.length, 0, 'nothing before the first corner');
    drive(sectors, 480_000, { to: BOUNDS[0] + 0.01 });
    assert.equal(sectors.current.length, 1);
    assert.ok(
        Math.abs(sectors.current[0] - BOUNDS[0] * 480_000) < 3_000,
        `the first split near its corner: ${sectors.current[0]}`
    );
    // the clock inside the sector keeps running
    drive(sectors, 480_000, { from: BOUNDS[0] + 0.01 });
    assert.equal(sectors.current.length, 2);
    assert.ok(
        Math.abs(sectors.current[0] - BOUNDS[0] * 480_000) < 3_000,
        'the first split stands'
    );
    assert.ok(
        Math.abs(sectors.current[1] - (BOUNDS[1] - BOUNDS[0]) * 480_000) < 3_000,
        `the second sector's time: ${sectors.current[1]}`
    );
    assert.equal(sectors.index, 2);
});

test('a reset or a shortcut does not jump a sector, a faster pass can', () => {
    const sectors = timer();
    // far past the first corner in one step: no split at all
    sectors.update(BOUNDS[0] + 0.2, 100_000, true);
    assert.deepEqual(sectors.current, []);
    assert.equal(sectors.index, 0);
    // a reset puts the car before the corner: coming back through still
    // splits, the clock runs from the crossing
    sectors.update(BOUNDS[0] / 2, 60_000, true);
    sectors.update(BOUNDS[0] + 0.005, 120_000, true);
    assert.deepEqual(sectors.current, [120_000]);
    // going backwards inside the sector holds the clock
    sectors.update(BOUNDS[0] - 0.01, 130_000, true);
    assert.equal(sectors.current.length, 1);
    sectors.update(BOUNDS[0] + 0.01, 140_000, true);
    assert.equal(sectors.current.length, 1, 'the first split stands');
    // the clock keeps running: the split stays what it was at the crossing
    sectors.update(BOUNDS[1] + 0.005, 250_000, true);
    assert.equal(sectors.current.length, 2);
});

test('the clock stopped: no splits and none kept from before', () => {
    const sectors = timer();
    drive(sectors, 480_000, { to: BOUNDS[0] + 0.01 });
    assert.equal(sectors.current.length, 1);
    sectors.update(BOUNDS[1], 480_000 * BOUNDS[1], false);
    assert.equal(sectors.current.length, 1, 'a stopped clock splits nothing');
});

test('a clean lap completes three splits, last lap and bests are kept', () => {
    store.clear();
    const sectors = timer();
    sectors.setCar('bmw-e92-m3');
    assert.deepEqual(sectors.current, [], 'a new car resets');
    drive(sectors, 480_000, { to: BOUNDS[0] + 0.01 });
    drive(sectors, 480_000, { from: BOUNDS[0] + 0.01 });
    sectors.completeLap(480_000, true);
    assert.equal(sectors.last.length, 3);
    assert.ok(nearSplit(sectors.last[0], BOUNDS[0] * 480_000));
    assert.ok(nearSplit(sectors.last[1], (BOUNDS[1] - BOUNDS[0]) * 480_000));
    assert.ok(nearSplit(sectors.last[2], 480_000 - BOUNDS[1] * 480_000), `third ${sectors.last[2]}`);
    assert.deepEqual(sectors.best, sectors.last);
    assert.equal(sectors.index, 0, 'the next lap starts fresh');
    assert.equal(sectors.current.length, 0);

    // a slower lap keeps the bests
    drive(sectors, 484_800, { to: BOUNDS[0] + 0.01 });
    drive(sectors, 484_800, { from: BOUNDS[0] + 0.01 });
    sectors.completeLap(484_800, true);
    assert.equal(sectors.best.length, 3);
    assert.ok(sectors.best.every((split, i) => nearSplit(split, sectors.last[i])), 'the first lap stays the best');
    assert.ok(sectors.best.every((split, i) => nearSplit(split, sectors.last[i])), 'the first lap stays the best');

    // bests survive a reload, keyed per car and track
    const again = timer();
    again.setCar('bmw-e92-m3');
    assert.deepEqual(again.best, sectors.best);
    assert.equal(again.best.length, 3);
    assert.equal(
        store.get(`yassinverse:raceSectors${SEASON_TAG}:ringbmw-e92-m3`),
        JSON.stringify(again.best),
    );
});

test('a dirty lap keeps its splits but never the bests', () => {
    store.clear();
    const sectors = timer();
    sectors.setCar('amg-one');
    drive(sectors, 400_000, { to: BOUNDS[0] + 0.01 });
    drive(sectors, 400_000, { from: BOUNDS[0] + 0.01 });
    sectors.completeLap(400_000, false);
    assert.equal(sectors.last.length, 3);
    assert.ok(nearSplit(sectors.last[0], BOUNDS[0] * 400_000));
    assert.ok(nearSplit(sectors.last[2], 400_000 - BOUNDS[1] * 400_000));
    assert.deepEqual(sectors.best, [], 'nothing saved');
    assert.equal(store.size, 0);
});

test('a lap that misses a corner completes no splits at all', () => {
    const sectors = timer();
    sectors.setCar('amg-one');
    // a jump straight to the second corner: no split, because only a little
    // way past its own corner counts and the first was never crossed
    sectors.update(BOUNDS[1] + 0.005, 90_000, true);
    assert.deepEqual(sectors.current, [], 'the second corner without the first');
    // then the lap runs home with only one corner crossed: completeLap keeps
    // it off the board, one split short
    drive(sectors, 400_000, { from: BOUNDS[1] + 0.005 });
    sectors.completeLap(400_000, true);
    assert.deepEqual(sectors.last, [], 'a part lap is no lap');
    assert.deepEqual(sectors.best, []);
});

test('a new car wipes the last lap and loads its own bests', () => {
    store.clear();
    const first = timer();
    first.setCar('bmw-e92-m3');
    drive(first, 480_000);
    first.completeLap(480_000, true);
    first.setCar('amg-one');
    assert.deepEqual(first.last, [], 'the last lap is the other cars');
    assert.deepEqual(first.best, []);
    drive(first, 400_000, { to: BOUNDS[0] + 0.01 });
    drive(first, 400_000, { from: BOUNDS[0] + 0.01 });
    first.completeLap(400_000, true);
    assert.equal(first.best.length, 3);
    assert.ok(nearSplit(first.best[0], BOUNDS[0] * 400_000));
    first.setCar('bmw-e92-m3');
    const saved = JSON.parse(store.get(`yassinverse:raceSectors${SEASON_TAG}:ringbmw-e92-m3`));
    assert.deepEqual(first.best, saved, 'the bests of the first car return');
    assert.equal(first.best.length, 3);
    assert.equal(first.carId, 'bmw-e92-m3');
    // setting the same car again changes nothing
    first.setCar('bmw-e92-m3');
    assert.deepEqual(first.best, saved);
    assert.deepEqual(first.last, []);
});

test('the state for the hud carries the split points and names', () => {
    store.clear();
    const sectors = timer();
    sectors.setCar('amg-one');
    drive(sectors, 400_000, { to: BOUNDS[0] + 0.01 });
    const state = sectors.getState();
    assert.equal(state.index, 1);
    assert.deepEqual(state.bounds, BOUNDS, 'the split points of the minimap');
    assert.deepEqual(state.names, NAMES);
    assert.equal(state.current.length, 1);
    assert.ok(nearSplit(state.current[0], BOUNDS[0] * 400_000), `${state.current[0]}`);
    assert.deepEqual(state.last, []);
    assert.deepEqual(state.best, []);
    // the state's arrays are copies
    state.current.push(1);
    assert.equal(sectors.current.length, 1);
    state.best.push(1);
    assert.deepEqual(sectors.best, []);
});
