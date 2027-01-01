// the tyre's rolling radius: sizes read like 265/40 ZR18, a published
// revs-per-mile wins over the loaded-circumference estimate (0.970 of
// nominal), and junk sizes say NaN rather than pretending
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { tyreDiameter, rollingRadius } = await import(
    '../../src/Application/Racing/Vehicle/tyres.ts'
);

test('the nominal diameter of a metric size is rim plus the sidewalls', () => {
    // 265/40 R18: 18" rim = 457.2 mm, two 106 mm sidewalls = 669.2 mm
    const d = tyreDiameter('265/40 ZR18');
    assert.ok(Math.abs(d - 0.6692) < 1e-4, `${d} m`);
    // lower case, no Z, extra spaces: the same
    assert.equal(tyreDiameter('265/40 r18'), d);
    assert.equal(tyreDiameter(' 265/40  R18 '), d);
    // the crown's taller rear: 255/45 R20
    assert.ok(Math.abs(tyreDiameter('255/45 R20') - 0.7375) < 1e-4);
});

test('a size that is not a size says NaN instead of a made-up number', () => {
    assert.ok(Number.isNaN(tyreDiameter('')));
    assert.ok(Number.isNaN(tyreDiameter('some-all-terrain')));
    assert.ok(Number.isNaN(tyreDiameter('18 inch')));
    assert.ok(Number.isNaN(tyreDiameter('255/45 R')));
});

test('a published revs per mile wins over the 0.970 estimate', () => {
    // 265/40 R18: nominal 0.6692 m, the estimate 0.97 of that
    const estimate = rollingRadius('265/40 ZR18');
    assert.ok(Math.abs(estimate - 0.6692 * 0.97 / 2) < 1e-6, `${estimate}`);
    // a size measured at 815 revs/mile: 1609.344 m / 815 turns the wheel
    const fromRevs = rollingRadius('265/40 ZR18', 815);
    assert.ok(
        Math.abs(fromRevs - 1609.344 / 815 / (2 * Math.PI)) < 1e-9,
        `${fromRevs}`
    );
    // a zero, a negative or a missing measurement all fall back
    assert.equal(rollingRadius('265/40 ZR18', 0), estimate);
    assert.equal(rollingRadius('265/40 ZR18', -4), estimate);
});

test('the radius turns wheel rpm into road speed the way the drivetrain does', () => {
    // at 60 km/h on 265/40 R18 the wheel turns about this many times a minute
    const radius = rollingRadius('265/40 ZR18');
    const kmh = 60;
    const wheelRpm = (kmh / 3.6) / (2 * Math.PI * radius) * 60;
    assert.ok(wheelRpm > 400 && wheelRpm < 600, `${wheelRpm.toFixed(0)} rpm`);
});
