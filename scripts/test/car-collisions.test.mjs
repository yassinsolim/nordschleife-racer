// car to car contact: the boxes push apart in shares of their mass, the
// lighter car gives way first; a stale pose, a big height gap or a ghost on
// either side touch but never push; the impulse lands only with the lower
// session id as the authority, capped at its delta v, the other half goes
// out as a bump, and a reset makes the car a ghost until it is clear again
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

globalThis.window = { location: { search: '' } };
let nowMs = 1000;
globalThis.performance = { now: () => nowMs };

const THREE = await import('three');
const { default: CarCollisions } = await import(
    '../../src/Application/Racing/Multiplayer/CarCollisions.ts'
);
const { default: VehiclePhysics } = await import(
    '../../src/Application/Racing/Vehicle/VehiclePhysics.ts'
);
const { buildPhysicsSpec, defaultWheelGeometry } = await import(
    '../../src/Application/Racing/Vehicle/carPhysics.ts'
);
const { carOptions } = await import('../../src/Application/carOptions.ts');

// a real spec (the amg one) so the impulses land on real math
const option = carOptions.find((car) => car.id === 'amg-one');

// the first resolve of every new handler sees a reset and ghosts it for
// three seconds; a ready handler is one that resolved clear, waited the
// ghost out, and resolved clear again
const ready = (v) => {
    const c = new CarCollisions(v);
    c.resolve([]);
    nowMs += 3500;
    c.resolve([]);
    return c;
};

// a vehicle stand-in: the parts of RaceVehicle the resolver reads and
// writes, on fresh physics each time so the impulse tests don't share state
const vehicle = () => {
    const physics = new VehiclePhysics(
        buildPhysicsSpec(option, defaultWheelGeometry(option, 0.34))
    );
    physics.reset(0, 0);
    return {
        physics,
        yaw: 0,
        position: new THREE.Vector3(),
        // width, height, length: the box is read as length along z, width along x
        bodySize: new THREE.Vector3(2.0, 1.4, 4.7),
        startResets: 0,
        impact: 0,
        barrierPoint: new THREE.Vector3(),
        syncFromPhysics: () => {},
    };
};


const remote = (over = {}) => ({
    sessionId: 'zzz',
    x: 0,
    z: 0,
    y: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    yawRate: 0,
    halfLength: 2.3,
    halfWidth: 1.0,
    massKg: 1800,
    ghost: false,
    ageMs: 0,
    ...over,
});

test('overlapping boxes push apart by the mass share, head on', () => {
    const v = vehicle();
    v.position.set(0, 0, 0);
    const c = ready(v);
    c.localSessionId = 'aaa';
    c.sendBump = null;
    // head on, half a meter of overlap, the other car is lighter, closing
    // so the impulse has something to exchange
    c.resolve([remote({ x: 0, z: 4.2, massKg: 900, vz: -3 })]);
    assert.ok(v.position.z < 0, 'the local car backed off toward -z');
    assert.equal(c.contacts, 1);
    assert.ok(c.lastImpact > 0, 'an impact was measured');
});

test('a stale pose, a height gap or a ghost never push', () => {
    for (const [over, why] of [
        [{ ageMs: 1000 }, 'stale'],
        [{ y: 5 }, 'in the air'],
        [{ ghost: true }, 'their ghost'],
    ]) {
        const v = vehicle();
        v.position.set(0, 0, 0);
        const c = ready(v);
        c.localSessionId = 'aaa';
        c.resolve([remote({ x: 0, z: 4.2, ...over })]);
        assert.equal(v.position.x, 0, `${why}: no sideways push`);
        assert.equal(v.position.z, 0, `${why}: no push at all`);
    }
});

test('a ghost on this side watches but never pushes until it wears off', () => {
    const v = vehicle();
    v.position.set(0, 0, 0);
    const c = new CarCollisions(v);
    c.localSessionId = 'aaa';
    c.ghostFor(3);
    c.resolve([remote({ x: 0, z: 4.2 })]);
    assert.equal(v.position.z, 0, 'a ghost is not pushed');
    assert.equal(c.contacts, 0);
    // once the ghost time is out and the car is clear, it touches again
    nowMs += 4000;
    c.resolve([remote({ x: 0, z: 30 })]);
    assert.equal(c.ghost, false, 'clear of everyone, the ghost wore off');
});

test('a reset makes the car a ghost for a few seconds', () => {
    const v = vehicle();
    const c = new CarCollisions(v);
    c.resolve([]);
    v.startResets = 5;
    c.resolve([]);
    assert.equal(c.ghost, true, 'the reset ran');
    assert.ok(c.ghostUntil > nowMs + 2000);
});

test('the authority is the lower session id: no bump goes out from the higher', () => {
    const v = vehicle();
    v.position.set(0, 0, 0);
    const c = ready(v);
    c.localSessionId = 'zzz';
    let bump = null;
    c.sendBump = (message) => (bump = message);
    c.resolve([remote({ x: 0, z: 4.2, sessionId: 'aaa' })]);
    assert.equal(bump, null, 'the higher id resolves nothing');
    assert.equal(c.contacts, 1);
    assert.equal(c.lastImpact, 0, 'no impulse either');
});

test('the authoritative side sends the other half and cools down the pair', () => {
    const v = vehicle();
    v.position.set(0, 0, 0);
    const c = ready(v);
    c.localSessionId = 'aaa';
    const bumps = [];
    c.sendBump = (message) => bumps.push(message);
    // a closing speed so the impulse has something to do
    c.resolve([remote({ x: 0, z: 4.2, vx: 0, vz: -3 })]);
    assert.equal(bumps.length, 1, 'one half went out');
    assert.equal(bumps[0].target, 'zzz');
    assert.ok(bumps[0].ix !== 0 || bumps[0].iz !== 0, 'the impulse is not empty');
    // again immediately: the pair is on cooldown
    c.resolve([remote({ x: 0, z: 4.2, vz: -3 })]);
    assert.equal(bumps.length, 1, 'no second impulse while the pair cools');
    nowMs += 200;
    c.resolve([remote({ x: 0, z: 4.2, vz: -3 })]);
    assert.equal(bumps.length, 2, 'the cooldown wears off');
});

test('a bump from far away is ignored, a big one is capped at the delta v', () => {
    const v = vehicle();
    v.position.set(0, 0, 0);
    const c = new CarCollisions(v);
    c.applyBump({ ix: 0, iz: 0, px: 50, pz: 50 });
    assert.equal(v.physics.vx, 0, 'too far to be about this car');
    // the impulse is capped so one bump can't throw the car
    const before = v.physics.vx;
    c.applyBump({ ix: 999999, iz: 0, px: 0.1, pz: 0 });
    assert.ok(Math.abs(v.physics.vx - before) <= 14.001, 'capped at 14 m/s');
});
