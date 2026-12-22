import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as THREE from 'three';
import DrivingInput from '../src/Application/Racing/Input/DrivingInput.ts';
import LapTimer from '../src/Application/Racing/Lap/LapTimer.ts';
import { carOptionsById } from '../src/Application/carOptions.ts';
import { setupHost } from './support.mjs';

// The far side of this ring is 1140 m from the start line.
const RADIUS = 570;
const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: 64 }, (_, index) => {
        const angle = (index / 64) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS);
    }),
    true
);

const at = (progress) => curve.getPointAt(((progress % 1) + 1) % 1);
const tangent = (progress) => curve.getTangentAt(((progress % 1) + 1) % 1);

/** Drives from one progress to another and returns the updates that ended a lap. */
const drive = (timer, clock, from, to, seconds) => {
    const steps = Math.max(1, Math.round(seconds * 20));
    const completed = [];
    for (let step = 1; step <= steps; step++) {
        const progress = from + ((to - from) * step) / steps;
        clock.ms += (seconds * 1000) / steps;
        const result = timer.update(
            clock.ms,
            at(progress),
            to > from ? 40 : -10,
            tangent(progress)
        );
        if (result.completedLapTimeMs !== undefined) completed.push(result);
    }
    return completed;
};

beforeEach(() => setupHost());

test('a full lap is valid, and so is the one after it', () => {
    const timer = new LapTimer(curve);
    const clock = { ms: 0 };
    timer.startLap(0, at(0.005));
    const first = drive(timer, clock, 0.005, 1.005, 60);
    const second = drive(timer, clock, 1.005, 2.005, 50);
    assert.deepEqual([...first, ...second].map((lap) => lap.validLap), [true, true]);
    assert.ok(Math.abs(second[0].completedLapTimeMs - 50_000) < 200);
});

test('reversing over the start line and driving back is not a lap', () => {
    const timer = new LapTimer(curve);
    const clock = { ms: 0 };
    timer.startLap(0, at(0.005));
    drive(timer, clock, 0.005, -0.02, 35);
    const completed = drive(timer, clock, -0.02, 0.01, 5);
    assert.deepEqual(completed.map((lap) => lap.validLap), [false]);
});

test('crossing the start plane elsewhere on the track does not end the lap', () => {
    // The track heads through z = 0 at the start line and again 400 m beside it.
    const track = new THREE.CatmullRomCurve3(
        [
            [0, 0], [0, 300], [100, 400], [200, 300], [200, -300], [300, -400],
            [400, -300], [400, 300], [500, 400], [600, 300], [600, -500],
            [300, -700], [0, -500], [0, -300],
        ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
        true
    );
    const timer = new LapTimer(track);
    timer.startLap(0, track.getPointAt(0.005));
    const completed = [];
    for (let step = 1; step <= 1200; step++) {
        const progress = (0.005 + step / 1200) % 1;
        const result = timer.update(
            step * 50,
            track.getPointAt(progress),
            40,
            track.getTangentAt(progress)
        );
        if (result.completedLapTimeMs !== undefined) completed.push(result);
    }
    assert.deepEqual(completed.map((lap) => lap.validLap), [true]);
});

test('starting a lap from the far side of the track finds the start line', () => {
    const timer = new LapTimer(curve);
    timer.startLap(0, at(0));
    drive(timer, { ms: 0 }, 0, 0.5, 30);
    const { progress } = timer.startLap(30_000, at(0.005));
    assert.ok(progress < 0.02, `progress was ${progress}`);
});

test('input smoothing does not depend on the frame rate', () => {
    const throttleAfter = (fps) => {
        const input = new DrivingInput();
        input.setEnabled(true);
        input.keyState.KeyW = true;
        for (let frame = 0; frame < fps / 10; frame++) input.update(1 / fps);
        return input.getState().throttle;
    };
    const reference = throttleAfter(60);
    for (const fps of [30, 120, 240, 500]) {
        const throttle = throttleAfter(fps);
        assert.ok(
            Math.abs(throttle - reference) < 0.01,
            `${fps} fps gave ${throttle}, 60 fps gave ${reference}`
        );
    }
});

test('object prototype keys are not car IDs', () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
        assert.equal(carOptionsById[key], undefined);
    }
});
