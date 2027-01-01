// the drivetrain the game infers for cars it only knows the speed of (ghosts,
// other players): gears from the speed with each car's real ratios, revs
// smoothed onto the engine's inertia, a throttle guess from the acceleration
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: DerivedDrivetrain } = await import(
    '../../src/Application/Racing/Audio/derivedDrivetrain.ts'
);
const { carOptionsById, defaultCarId } = await import(
    '../../src/Application/carOptions.ts'
);

const race = carOptionsById[defaultCarId].race;

test('a standstill sits on the idle in first, never under it', () => {
    const dt = new DerivedDrivetrain(defaultCarId);
    const out = dt.update(0, 1);
    assert.equal(out.gear, 1);
    assert.ok(Math.abs(out.rpm - race.idleRpm) < 20, `${out.rpm} vs idle ${race.idleRpm}`);
    assert.ok(Math.abs(out.throttle - 0.35) < 0.01, `the steady guess (${out.throttle.toFixed(3)})`);
    assert.equal(out.shifted, 0);
});

test('a pull reads as throttle, a coast as a lift', () => {
    const dt = new DerivedDrivetrain(defaultCarId);
    // accelerate: several updates of a rising speed
    let out;
    for (let v = 0; v < 20; v += 2) out = dt.update(v, 0.1);
    assert.ok(out.throttle > 0.8, `pulling hard is full throttle (${out.throttle.toFixed(2)})`);
    // a hard decel on a fresh instance: the smoothed accel keeps some of the
    // earlier rise, so wait two updates for it to swing negative
    const braking = new DerivedDrivetrain(defaultCarId);
    braking.update(30, 0.2);
    braking.update(10, 0.2);
    const slow = braking.update(1, 0.2);
    assert.ok(slow.throttle < 0.2, `braking is a lift (${slow.throttle.toFixed(2)})`);
});

test('the gears come from the speed and shift down again coming back', () => {
    const dt = new DerivedDrivetrain(defaultCarId);
    // a strong second: rpm climbs to the shift point
    let out;
    const fast = race.shiftUpRpm / (race.gearRatios[0] * race.finalDrive);
    const speed = Math.min(fast, 80 / 3.6);
    out = dt.update(speed, 0.5);
    if (out.rpm > race.shiftUpRpm) assert.ok(out.gear > 1, `upshifted to ${out.gear}`);
    // coming back down lands in first and the throttle is a lift
    for (let v = 0; v < 60; v += 1) out = dt.update(speed * (1 - v / 60), 0.2);
    assert.equal(out.gear, 1);
});

test('a gear hint is followed and the shift is reported with its direction', () => {
    const dt = new DerivedDrivetrain(defaultCarId);
    assert.equal(dt.update(10, 0.1, 3).gear, 3);
    assert.equal(dt.shifted, 1, 'climbing gears reports up');
    assert.equal(dt.update(10, 0.1, 5).gear, 5);
    // past the top gear the top gear holds
    const past = dt.update(10, 0.1, 99);
    assert.equal(past.gear, race.gearRatios.length);
    assert.equal(dt.shifted, 1);
    // a hint back down reports down
    assert.equal(dt.update(10, 0.1, 2).shifted, -1);
});

test('an unknown car plays the default gearbox rather than crashing', () => {
    const dt = new DerivedDrivetrain('not-a-car');
    assert.ok(dt.rollingRadius > 0.2);
    assert.ok(dt.config().gearRatios.length >= 4);
    const out = dt.update(40, 0.2);
    assert.ok(out.rpm > race.idleRpm * 0.9);
});

test('revs cap at the limiter and the radius turns speed into revs', () => {
    const dt = new DerivedDrivetrain(defaultCarId);
    // a road speed far past the top of first: the limiter holds it
    for (let i = 0; i < 200; i++) dt.update(120 / 3.6, 0.05);
    assert.ok(dt.rpm <= race.redlineRpm + 1e-6, `limiter at ${dt.rpm}`);
    // the rolling radius agrees with the tyre maths: at one metre a second
    // the wheels turn this many rpm, and first gear sits at or above that
    const wheelRpm = (1 / (2 * Math.PI * dt.rollingRadius)) * 60;
    const first = dt.rpmFor(1, 1);
    assert.ok(first >= wheelRpm && first < wheelRpm + race.idleRpm,
        `first gear ${first} rpm vs wheels ${wheelRpm.toFixed(0)}`);
});
