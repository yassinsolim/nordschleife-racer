// the ghost of your own best lap: recording runs from the lap's first instant,
// a lap that doesn't reach the last sample's time is left alone, only a valid
// lap with enough samples becomes the best, a faster one replaces it (and is
// saved), a lap taken off the board takes the ghost down, an outside replay
// plays instead of it, and the played pose follows the lap's clock with the
// closing copy of the start pose left out
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

globalThis.__testApplication = {
    resources: { items: { gltfModel: {} } },
    scene: null,
    time: {},
};
const store = new Map();
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
};

const { default: GhostReplay } = await import(
    '../../src/Application/Racing/Ghost/GhostReplay.ts'
);
const { LOCAL_GHOST_KEY } = await import('../../src/Application/Racing/Leaderboard/season.ts');

// a straight run up x, a sample every 60 ms plus the closing copy of the
// first pose a finished recording ends on
const lap = (lapTimeMs, speedMps = 50) => {
    const samples = [];
    for (let t = 0; t <= lapTimeMs - 60; t += 60) {
        samples.push({ t, x: (speedMps * t) / 1000, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    }
    samples.push({ ...samples[0], t: lapTimeMs });
    return samples;
};
const replay = (lapTimeMs) => ({ lapTimeMs, carId: 'amg-one', samples: lap(lapTimeMs) });

const recorder = () => new GhostReplay(new THREE.Group(), null, null, null);

// drive the recorder the way the manager does: arm, capture frames while the
// lap runs, finish it
const drive = (ghost, lapTimeMs, { valid = true, everyMs = 60 } = {}) => {
    ghost.startLap(0);
    for (let now = 0; now < lapTimeMs; now += everyMs) {
        ghost.capture(now, {
            position: new THREE.Vector3((50 * now) / 1000, 0, 0),
            quaternion: new THREE.Quaternion(),
            carId: 'amg-one',
        });
    }
    // the last frame is back at the line: the lap closes on its start
    ghost.capture(lapTimeMs, {
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        carId: 'amg-one',
    });
    ghost.completeLap(valid, lapTimeMs);
};

test('a clean lap with enough samples becomes the best and is saved', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    assert.equal(ghost.bestLapTimeMs, 480_000);
    assert.ok(ghost.playbackSamples.length >= 2);
    const saved = JSON.parse(store.get(LOCAL_GHOST_KEY));
    assert.equal(saved.bestLapTimeMs, 480_000);
    assert.equal(saved.carId, 'amg-one');
    // the stored lap ends on a copy of its first pose
    assert.equal(saved.samples[saved.samples.length - 1].t, 480_000);
    assert.equal(saved.samples[saved.samples.length - 1].x, saved.samples[0].x);
    assert.equal(saved.samples[0].t, 0, 'the clock starts on the line');
});

test('a dirty lap is thrown away, a slower clean lap keeps the old best', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    const best = ghost.playbackSamples;
    drive(ghost, 470_000, { valid: false });
    assert.equal(ghost.lastCompletedLapReplay, null);
    assert.equal(ghost.bestLapTimeMs, 480_000);
    assert.deepEqual(ghost.playbackSamples, best);
    drive(ghost, 490_000);
    assert.equal(ghost.bestLapTimeMs, 480_000, 'the old best stands');
    assert.deepEqual(ghost.playbackSamples, best);
});

test('a faster clean lap replaces the best, also after a reload', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    drive(ghost, 470_000);
    assert.equal(ghost.bestLapTimeMs, 470_000);
    assert.equal(JSON.parse(store.get(LOCAL_GHOST_KEY)).bestLapTimeMs, 470_000);
    // a fresh one loads the saved best instead of recording
    const again = recorder();
    again.active = true;
    again.setActive(true);
    again.load();
    assert.equal(again.bestLapTimeMs, 470_000);
    assert.ok(again.getActivePlaybackDurationMs() > 0);
    assert.ok(again.root.visible);
});

test('a best taken off the board takes the ghost and its storage with it', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    assert.ok(store.has(LOCAL_GHOST_KEY));
    ghost.forgetBest(481_000);
    assert.ok(store.has(LOCAL_GHOST_KEY), 'another lap is not the best');
    ghost.forgetBest(480_000);
    assert.equal(store.has(LOCAL_GHOST_KEY), false);
    assert.equal(ghost.bestLapTimeMs, 0);
    assert.equal(ghost.getActivePlaybackSamples().length, 0);
    assert.equal(ghost.root.visible, false);
});

test('a replay from outside takes over the stage and its clock', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    ghost.setExternalReplay(replay(400_000));
    assert.equal(ghost.getActivePlaybackDurationMs(), 400_000);
    assert.ok(ghost.root.visible);
    ghost.update(0.5, 100_000);
    const onLap = ghost.ghostMesh.position.x;
    assert.ok(onLap > 100, `the ghost at ${onLap} m, its own lap's pace`);
    ghost.setExternalReplay(null);
    assert.equal(ghost.getActivePlaybackDurationMs(), 480_000, 'the best comes back');
    assert.equal(ghost.playbackTimeMs, 0);
});

test('an external replay stands even when the ghost is not active', () => {
    const ghost = recorder();
    ghost.setExternalReplay(replay(400_000));
    assert.equal(ghost.getActivePlaybackSamples().length, lap(400_000).length);
    assert.equal(ghost.getActivePlaybackDurationMs(), 400_000);
    // but it's not drawn: the ghost is off
    assert.equal(ghost.root.visible, false);
});

test('the played pose follows the lap clock, between samples and never past the end', () => {
    const ghost = recorder();
    ghost.setExternalReplay(replay(10_000));
    ghost.active = true;
    ghost.setActive(true);
    // half a second in, a sample every 60 ms: between the eighth and ninth
    ghost.update(0, 500);
    const x = ghost.ghostMesh.position.x;
    assert.ok(x > 24 && x < 30, `half a second in at ${x} m`);
    // past the end: the clock wraps to the start
    ghost.update(0, 10_100);
    assert.ok(ghost.ghostMesh.position.x < 30, `wrapped to ${ghost.ghostMesh.position.x} m`);
    // a sample needs a pose with every part a number
    ghost.playbackSamples[2].qx = NaN;
    ghost.update(0, 10_050);
    assert.ok(ghost.ghostMesh.position.x < 30);
});

test('a recorded pose that lands a frame apart never goes in twice', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    ghost.startLap(0);
    for (let frame = 0; frame < 10; frame++) {
        ghost.capture(frame * 16, {
            position: new THREE.Vector3(frame * 0.8, 0, 0),
            quaternion: new THREE.Quaternion(),
            carId: 'amg-one',
        });
    }
    // a frame is 16 ms: the interval is measured from the last sample, so
    // t = 0, 64 and 128 got in and the frames between never landed
    assert.deepEqual(
        ghost.recordingSamples.map((sample) => sample.t),
        [0, 64, 128]
    );
    ghost.capture(60, {
        position: new THREE.Vector3(48, 0, 0),
        quaternion: new THREE.Quaternion(),
        carId: 'amg-one',
    });
    assert.equal(ghost.recordingSamples.length, 3, '60 lands inside the 64 ms window');
});

test('a completed recording too short to race is kept for the lap card only', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    ghost.startLap(0);
    ghost.capture(0, { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), carId: 'amg-one' });
    ghost.capture(60, { position: new THREE.Vector3(3, 0, 0), quaternion: new THREE.Quaternion(), carId: 'amg-one' });
    ghost.completeLap(true, 480_000);
    assert.equal(ghost.lastCompletedLapReplay, null, 'too few samples');
    assert.equal(store.has(LOCAL_GHOST_KEY), false);
    assert.deepEqual(ghost.playbackSamples, []);
});

test('the lap card replay matches the finished lap and stays for a retry', () => {
    store.clear();
    const ghost = recorder();
    ghost.active = true;
    ghost.setActive(true);
    drive(ghost, 480_000);
    const card = ghost.getLastCompletedLapReplay(480_000);
    assert.ok(card);
    assert.equal(card.lapTimeMs, 480_000);
    assert.equal(card.samples.length, ghost.playbackSamples.length);
    assert.deepEqual(card.samples[0], ghost.playbackSamples[0]);
    // a different lap's time asks for nothing
    assert.equal(ghost.getLastCompletedLapReplay(470_000), null);
    // the card replay stays for another read: a submit retry gets the same one
    assert.equal(ghost.getLastCompletedLapReplay(480_000)?.lapTimeMs, 480_000);
    // and it's a copy, not the live one
    card.samples[0].x = 12345;
    assert.notEqual(ghost.getLastCompletedLapReplay().samples[0].x, 12345);
});
