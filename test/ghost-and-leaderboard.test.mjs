import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as THREE from 'three';
import GhostReplay from '../src/Application/Racing/Ghost/GhostReplay.ts';
import LeaderboardService from '../src/Application/Racing/Leaderboard/LeaderboardService.ts';
import LocalLeaderboard from '../src/Application/Racing/Leaderboard/LocalLeaderboard.ts';
import { carOptions } from '../src/Application/carOptions.ts';
import { setupHost } from './support.mjs';

const GHOST_KEY = 'yassinverse:nordschleife:ghost:v1';
const [carA, carB] = carOptions.map((option) => option.id);

const sample = (t, x = t / 10) => ({ t, x, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
const samples = (count, stepMs = 45) =>
    Array.from({ length: count }, (_, index) => sample(index * stepMs));
const replay = (count) => ({ lapTimeMs: 300_000, carId: carA, samples: samples(count) });

const storeGhost = (payload) =>
    window.localStorage.setItem(GHOST_KEY, JSON.stringify(payload));

const recordLap = (ghost, startMs, lapTimeMs, carId) => {
    ghost.startLap(startMs);
    for (let t = 0; t <= lapTimeMs; t += 50) {
        ghost.capture(startMs + t, {
            position: new THREE.Vector3(t / 10, 0, 0),
            quaternion: new THREE.Quaternion(),
            carId,
        });
    }
    ghost.completeLap(true, lapTimeMs);
};

const withModels = () => {
    const requested = [];
    const ghost = new GhostReplay(new THREE.Group(), (carId) => {
        requested.push(carId);
        return new THREE.Group();
    });
    return { ghost, requested };
};

beforeEach(() => setupHost());

test('ghost playback restarts with the lap', () => {
    storeGhost({ bestLapTimeMs: 9000, carId: carA, samples: samples(201) });
    const { ghost } = withModels();
    ghost.setActive(true);
    ghost.startLap(0);
    ghost.update(4);
    ghost.startLap(4000);
    ghost.update(1);
    assert.ok(
        Math.abs(ghost.ghostMesh.position.x - 100) < 1,
        `ghost was at ${ghost.ghostMesh.position.x} m one second into the lap`
    );
});

test('a ghost that loads during a lap joins at the current lap time', () => {
    const { ghost } = withModels();
    ghost.setActive(true);
    ghost.startLap(0);
    ghost.update(3);
    ghost.setExternalReplay({ lapTimeMs: 9000, carId: carA, samples: samples(201) });
    ghost.update(1);
    assert.ok(
        Math.abs(ghost.ghostMesh.position.x - 400) < 1,
        `ghost was at ${ghost.ghostMesh.position.x} m four seconds into the lap`
    );
});

test('a saved ghost shows the car that set it when racing starts', () => {
    storeGhost({ bestLapTimeMs: 9000, carId: carB, samples: samples(201) });
    const { ghost, requested } = withModels();
    ghost.setActive(true);
    assert.deepEqual(requested, [carB]);
});

test('driving another car does not change the saved ghost car', () => {
    storeGhost({ bestLapTimeMs: 9000, carId: carA, samples: samples(201) });
    const { ghost } = withModels();
    ghost.setActive(true);
    recordLap(ghost, 0, 20_000, carB);
    assert.equal(ghost.getLastCompletedLapReplay().carId, carB);
    ghost.save();
    assert.equal(JSON.parse(window.localStorage.getItem(GHOST_KEY)).carId, carA);
});

test('a fractional lap time still finds its replay', () => {
    const { ghost } = withModels();
    recordLap(ghost, 0, 31_234.567, carA);
    assert.ok(ghost.getLastCompletedLapReplay(31_234.567));
    assert.ok(ghost.getLastCompletedLapReplay(31_234));
    assert.equal(ghost.getLastCompletedLapReplay(40_000), null);
});

test('corrupt saved ghosts neither throw nor move the ghost to NaN', () => {
    const corrupt = [
        [null, null, null],
        [sample(0), null, sample(90)],
        [sample(0), { t: 45 }, sample(90)],
        [sample(90), sample(45), sample(0)],
        [{ ...sample(0), x: 'left' }, sample(45)],
    ];
    for (const entry of corrupt) {
        storeGhost({ bestLapTimeMs: 1, carId: carA, samples: entry });
        const { ghost } = withModels();
        ghost.setActive(true);
        for (let frame = 0; frame < 12; frame++) ghost.update(1 / 60);
        assert.ok(Number.isFinite(ghost.ghostMesh.position.lengthSq()));
    }
});

test('a ghost whose first sample is late does not extrapolate backwards', () => {
    storeGhost({
        bestLapTimeMs: 9000,
        carId: carA,
        samples: [sample(1000, 100), sample(1045, 200), sample(1090, 300)],
    });
    const { ghost } = withModels();
    ghost.setActive(true);
    ghost.update(0.01);
    assert.equal(ghost.ghostMesh.position.x, 100);
});

test('long replays keep their finish', () => {
    const service = new LeaderboardService(new LocalLeaderboard());
    const long = replay(9000);
    const safe = service.sanitizeGhostReplay(long, carA, long.lapTimeMs);
    assert.ok(safe.samples.length <= 5000);
    assert.equal(safe.samples[0].t, 0);
    assert.equal(safe.samples.at(-1).t, long.samples.at(-1).t);
});

test('corrupt replay samples are dropped instead of moved to the world edge', () => {
    const service = new LeaderboardService(new LocalLeaderboard());
    const broken = replay(20);
    broken.samples[5].x = null;
    broken.samples[6].y = 'NaN';
    broken.samples[7] = null;
    broken.samples[8].t = undefined;
    const safe = service.sanitizeGhostReplay(broken, carA, 60_000);
    assert.equal(safe.samples.length, 16);
    assert.ok(safe.samples.every((entry) => Math.abs(entry.x) < 1000));
});

test('ghost cache still saves the newest replays when storage is small', () => {
    setupHost({ quota: 1_000_000 });
    const service = new LeaderboardService(new LocalLeaderboard());
    for (let lap = 0; lap < 12; lap++) service.cacheGhostReplay(`lap-${lap}`, replay(2000));
    const reloaded = new LeaderboardService(new LocalLeaderboard());
    assert.ok(reloaded.ghostReplayCache.has('lap-11'));
});
