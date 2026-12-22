import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as THREE from 'three';
import RaceManager from '../src/Application/Racing/RaceManager.ts';
import RaceVehicle from '../src/Application/Racing/Vehicle/RaceVehicle.ts';
import Car from '../src/Application/World/Car.ts';
import { carOptions, carOptionsById } from '../src/Application/carOptions.ts';
import bus from './host/EventBus.mjs';
import { buildCarScene, setupHost } from './support.mjs';

const FRAME_MS = 1000 / 60;
let app;

const run = (manager, seconds) => {
    for (let frame = 0; frame < Math.round(seconds * 60); frame++) {
        app.time.elapsed += FRAME_MS;
        manager.update();
    }
};

const startRace = () => {
    const manager = new RaceManager();
    bus.dispatch('raceMode:start');
    return manager;
};

/** Replaces the physics with a car on rails; each lap takes the next given time. */
const driveOnRails = (manager, lapSeconds) => {
    const curve = manager.track.getCurve();
    const { vehicle } = manager;
    let distance = 0.004;
    vehicle.update = (dt) => {
        distance += dt / lapSeconds[Math.floor(distance)];
        const progress = distance % 1;
        vehicle.position.copy(curve.getPointAt(progress));
        vehicle.forward.copy(curve.getTangentAt(progress));
        vehicle.speedMps = 60;
    };
};

beforeEach(() => {
    app = setupHost();
    globalThis.fetch = async () => ({ ok: false });
});

test('pausing keeps the speed and stops the lap clock', () => {
    const manager = startRace();
    manager.vehicle.speedMps = 40;
    run(manager, 0.5);
    const { speedMps } = manager.vehicle;
    const { currentLapTimeMs } = manager;
    bus.dispatch('race:setPaused', { paused: true });
    run(manager, 10);
    bus.dispatch('race:setPaused', { paused: false });
    assert.ok(
        Math.abs(manager.vehicle.speedMps - speedMps) < 0.01,
        `speed went from ${speedMps} to ${manager.vehicle.speedMps}`
    );
    run(manager, 1 / 60);
    const added = manager.currentLapTimeMs - currentLapTimeMs;
    assert.ok(added < 50, `the pause added ${added} ms`);
});

test('resetting the car restarts the lap', () => {
    const manager = startRace();
    run(manager, 3);
    bus.dispatch('race:resetVehicle');
    run(manager, 1 / 60);
    assert.ok(manager.currentLapTimeMs < 50, `lap time was ${manager.currentLapTimeMs}`);
});

test('a fall that sends the car back to the start restarts the lap', () => {
    const manager = startRace();
    run(manager, 3);
    manager.vehicle.recoveryClock = 10;
    manager.vehicle.lastRecoveryAt = 9;
    manager.vehicle.fallRecoveryFailures = 100;
    manager.vehicle.restoreFromSafeCheckpoint('fall');
    run(manager, 1 / 60);
    assert.ok(manager.currentLapTimeMs < 50, `lap time was ${manager.currentLapTimeMs}`);
});

test('the car stops reporting speed as soon as it is reset', () => {
    const { vehicle } = startRace();
    vehicle.speedMps = 50;
    vehicle.update(1 / 60);
    vehicle.resetToStart();
    assert.equal(vehicle.getTelemetry().speedKph, 0);
});

test('every lap gets its own replay, not only the first', () => {
    const manager = startRace();
    driveOnRails(manager, [40, 35, 60]);
    const laps = [];
    bus.on('race:lapCompleted', ({ lapTimeMs }) => {
        laps.push({ lapTimeMs, replay: manager.ghostReplay.getLastCompletedLapReplay() });
    });
    run(manager, 77);
    assert.equal(laps.length, 2);
    for (const { lapTimeMs, replay } of laps) {
        assert.ok(replay, 'the lap has no replay');
        assert.ok(replay.samples[0].t < 100);
        const lengthMs = replay.samples.at(-1).t;
        assert.ok(
            Math.abs(lengthMs - lapTimeMs) < 200,
            `a ${lapTimeMs} ms lap has a ${lengthMs} ms replay`
        );
    }
});

test('a frame is split into whole physics steps', () => {
    const manager = startRace();
    for (const deltaMs of [1000 / 60, 1000 / 30, 50, 41.7, 100]) {
        const steps = [];
        manager.vehicle.update = (dt) => steps.push(dt);
        app.time.delta = deltaMs;
        manager.update();
        assert.ok(
            Math.min(...steps) > 1e-6,
            `${deltaMs} ms ended with a ${Math.min(...steps)} s step`
        );
    }
});

test('a peer that goes silent stops spinning its wheels', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const manager = startRace();
    const model = buildCarScene(['wheel']);
    model.userData.raceWheelMeta = [{ objectName: 'wheel', spinSign: 1 }];
    manager.vehicle.getPreparedModel = () => model;
    const { multiplayer } = manager;
    multiplayer.mode = 'lobby';
    multiplayer.connected = true;
    multiplayer.handleRemoteTelemetry({
        session_id: 'peer',
        car_id: carOptions[0].id,
        speed_kph: 200,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        sent_at: new Date().toISOString(),
    });
    run(manager, 0.1);
    const visual = manager.remoteVehicles.get('peer');
    const spinning = visual.wheelSpinAngle;
    assert.ok(spinning > 0);
    t.mock.timers.tick(3000);
    run(manager, 1);
    assert.equal(visual.wheelSpinAngle, spinning);
});

test('the chase camera starts behind the car', () => {
    const manager = startRace();
    run(manager, 1 / 60);
    const distance = app.camera.instance.position.distanceTo(manager.vehicle.position);
    assert.ok(distance < 30, `camera was ${distance} m away`);
});

test('a lobby car that loads during a race stays hidden until it ends', () => {
    const lobbyCar = new Car();
    const lobbyLoad = app.resources.pendingLoads.at(-1);
    startRace();
    lobbyCar.swapCar(buildCarScene([]));
    app.scene.updateMatrixWorld(true);
    let clicks = 0;
    app.camera.enableFreeCam = () => clicks++;
    app.camera.instance.position.set(0, 0.8, 20);
    app.camera.instance.rotation.set(0, 0, 0);
    app.camera.instance.updateMatrixWorld(true);
    const click = () =>
        window.dispatchEvent(
            Object.assign(new Event('mousedown'), { button: 0, clientX: 50, clientY: 50 })
        );
    const isShown = () => {
        let visible = true;
        for (let node = lobbyCar.model; node; node = node.parent) visible &&= node.visible;
        return visible;
    };
    assert.ok(lobbyLoad);
    assert.equal(isShown(), false);
    click();
    assert.equal(clicks, 0);
    bus.dispatch('raceMode:exit');
    assert.equal(isShown(), true);
    click();
    assert.equal(clicks, 1);
});

test("preparing a peer's car does not depend on the player's own car", () => {
    const { vehicle } = startRace();
    const names = ['3DWheel_Front_L', '3DWheel_Front_R', '3DWheel_Rear_L', '3DWheel_Rear_R'];
    const summary = (carId, currentCarId) => {
        vehicle.currentCarId = currentCarId;
        vehicle.setCarTuning(currentCarId);
        const { raceWheelRadius, raceRideHeight, raceWheelMeta } = vehicle.prepareModel(
            buildCarScene(names),
            carId
        ).userData;
        assert.equal(vehicle.currentCarId, currentCarId);
        assert.equal(vehicle.currentTuning, carOptionsById[currentCarId].race);
        return JSON.stringify({ raceWheelRadius, raceRideHeight, raceWheelMeta });
    };
    const peerCar = 'amg-c63s-coupe';
    assert.equal(summary(peerCar, 'bmw-e92-m3'), summary(peerCar, peerCar));
});

test('a standalone vehicle reaches the same speed at any frame rate', () => {
    const { track } = new RaceManager();
    const speedAfter = (fps) => {
        const vehicle = new RaceVehicle(new THREE.Group(), track);
        vehicle.setActive(true);
        vehicle.input.keyState.KeyW = true;
        for (let frame = 0; frame < fps * 2; frame++) vehicle.update(1 / fps);
        return vehicle.speedMps;
    };
    const reference = speedAfter(60);
    for (const fps of [30, 144, 240]) {
        const speed = speedAfter(fps);
        assert.ok(
            Math.abs(speed - reference) < reference * 0.02,
            `${fps} fps reached ${speed} m/s, 60 fps ${reference} m/s`
        );
    }
});
