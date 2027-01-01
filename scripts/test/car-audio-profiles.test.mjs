// every car's engine mixing: a profile per car with real idle and limiter
// rpm, the borrowed bank only where there's no recording, and the garage's
// engine and exhaust choices layered on top of the bank's own mix
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './ts-hooks.mjs';

const { CAR_AUDIO_PROFILES, DEFAULT_CAR_AUDIO_PROFILE, getCarAudioProfile, bankOf, engineProfile } =
    await import('../../src/Application/Racing/Audio/carAudioProfiles.ts');
const { carOptionsById, defaultCarId } = await import('../../src/Application/carOptions.ts');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('every car has a profile with a sane mix, in range and ordered', () => {
    for (const [carId, profile] of Object.entries(CAR_AUDIO_PROFILES)) {
        assert.ok(carOptionsById[carId], `${carId} is a shipped car`);
        assert.ok(profile.idleRpm > 0, `${carId} idles`);
        assert.ok(profile.limiterRpm > profile.idleRpm * 2, `${carId} revs past idle`);
        assert.ok(profile.gain > 0 && profile.gain <= 1.5, `${carId} level sane`);
        // full load is the louder state at every rpm
        assert.ok(profile.onDb[0] >= profile.offDb[0], `${carId} on louder at idle`);
        assert.ok(profile.onDb[1] >= profile.offDb[1], `${carId} on louder up top`);
        assert.ok(profile.pops ? profile.pops.gain > 0 : true, `${carId} pops sane`);
        assert.ok(profile.shiftCrackle >= 0 && profile.shiftCrackle < 2, `${carId} crackle sane`);
        assert.ok(profile.limiterHz > 0 && profile.limiterHz < 60, `${carId} limiter`);
        if (profile.turbo) {
            assert.ok(profile.turbo.spool[0] < profile.turbo.spool[1], `${carId} spool ordered`);
            assert.ok(profile.turbo.whistleHz[0] < profile.turbo.whistleHz[1], `${carId} whistle ordered`);
        }
    }
});

test('the profile borrows a recorded bank, only where needed', () => {
    const banks = fs
        .readdirSync(path.join(root, 'static/sounds/race'))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.replace(/\.json$/, ''));
    for (const [carId, profile] of Object.entries(CAR_AUDIO_PROFILES)) {
        const bank = bankOf(carId);
        assert.ok(banks.includes(bank), `${carId} plays from a recorded bank (${bank})`);
        // only the senna and the sf90 borrow (the senna from the p1's
        // m838te family, the sf90 from the 918's flat-plane v8)
        if (profile.bank)
            assert.ok(
                carId === 'mclaren-senna' || carId === 'ferrari-sf90-stradale',
                `${carId} borrows without a note`
            );
    }
    // an unknown car falls back to the default profile; its bank key is the
    // car itself, which the bank loader reports as missing rather than
    // silently playing another car's engine
    assert.equal(getCarAudioProfile('not-a-car'), DEFAULT_CAR_AUDIO_PROFILE);
    assert.equal(bankOf('not-a-car'), 'not-a-car');
});

test('a swap or a turbo change reads as its own engine for the audio', () => {
    const base = carOptionsById[defaultCarId].race;
    const sounds = (over) =>
        engineProfile({
            sound: 'bmw-e92-m3',
            idleRpm: 900,
            redlineRpm: 8400,
            turbo: 'stock',
            supercharger: false,
            exhaust: 'stock',
            ...over,
        });
    // the bank's own engine has no turbo: stock answers null, na stays null,
    // quad adds a subtle one that whistles clearly
    assert.equal(sounds({}).turbo, null);
    assert.equal(sounds({ turbo: 'none' }).turbo, null);
    const quad = sounds({ turbo: 'quad' }).turbo;
    assert.ok(quad);
    // the profile rides the tune's redline, not the bank's
    assert.equal(sounds({ redlineRpm: 7000 }).limiterRpm, 7000);
    // supercharging adds its whine even with no turbo
    assert.ok(sounds({ supercharger: true }).superWhine);
    // a car whose bank does have a turbo: twin keeps it, none takes it out
    const m177 = (over) =>
        engineProfile({
            sound: 'amg-c63s-coupe',
            idleRpm: 999,
            redlineRpm: 7000,
            turbo: 'stock',
            supercharger: false,
            exhaust: 'stock',
            ...over,
        });
    assert.ok(m177({}).turbo, 'twin keeps the bank turbo');
    assert.equal(m177({ turbo: 'none' }).turbo, null);
});

test('a straight exhaust is louder everywhere and pops far more', () => {
    const stock = engineProfile({
        sound: 'amg-c63-507',
        idleRpm: 1181,
        redlineRpm: 7200,
        turbo: 'stock',
        supercharger: false,
        exhaust: 'stock',
    });
    const straight = engineProfile({
        sound: 'amg-c63-507',
        idleRpm: 1181,
        redlineRpm: 7200,
        turbo: 'stock',
        supercharger: false,
        exhaust: 'straight',
    });
    assert.ok(straight.onDb[1] > stock.onDb[1], 'full load up top');
    assert.ok(straight.offDb[0] > stock.offDb[0], 'overrun');
    assert.ok(straight.pops.rate > stock.pops.rate * 3, `pops ${straight.pops.rate}`);
    assert.ok(straight.shiftCrackle > stock.shiftCrackle + 0.5);
    assert.ok(straight.tone && straight.tone.drive > 0.5, 'the pulses clip');
});
