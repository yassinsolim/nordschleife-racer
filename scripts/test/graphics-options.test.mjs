// the advanced graphics switches: they can only take things away from the
// preset the render mode picked, what's switched off survives a round trip
// through storage, junk in storage switches nothing off, and every preset
// option is a real one so nothing can sneak past the caps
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
    },
    location: { search: '' },
};

const { GRAPHICS_OPTIONS, readGraphicsOff, writeGraphicsOff, withGraphicsOff } =
    await import('../../src/Application/Racing/Visuals/graphicsOptions.ts');
const { PRESETS, settingsFor } = await import(
    '../../src/Application/Racing/Visuals/qualityPresets.ts'
);

test('switching features off strips them from every preset', () => {
    const off = new Set(['post', 'shadows', 'trees', 'distance', 'sky']);
    for (const preset of Object.keys(PRESETS)) {
        const settings = withGraphicsOff(PRESETS[preset], off);
        assert.equal(settings.post, false, `${preset} post`);
        assert.equal(settings.shadows, false, `${preset} shadows`);
        assert.equal(settings.sky, false, `${preset} sky`);
        assert.equal(settings.nearTreeRange, 0, `${preset} near trees`);
        assert.equal(settings.drawDistance, 1600, `${preset} draw distance capped`);
    }
    // untouched feature keeps the preset's own value
    assert.equal(withGraphicsOff(PRESETS.balanced, off).bloom, true);
    assert.equal(withGraphicsOff(PRESETS.performance, off).bloom, false);
});

test('a single switch has its own effect and nothing else', () => {
    assert.equal(withGraphicsOff(PRESETS.quality, new Set(['streaks'])).streakTaps, 1);
    assert.equal(withGraphicsOff(PRESETS.quality, new Set(['aberration'])).aberration, 0);
    assert.equal(withGraphicsOff(PRESETS.quality, new Set(['grain'])).grain, 0);
    assert.equal(withGraphicsOff(PRESETS.quality, new Set(['antialias'])).msaa, 0);
    assert.equal(withGraphicsOff(PRESETS.quality, new Set(['shadows'])).treeShadowRange, 0);
    // switching shadows off takes the shadow-casting trees with it, near
    // range untouched
    const shadows = withGraphicsOff(PRESETS.quality, new Set(['shadows']));
    assert.equal(shadows.nearTreeRange, PRESETS.quality.nearTreeRange);
    // nothing off: exactly the preset
    assert.deepEqual(withGraphicsOff(PRESETS.quality, new Set()), PRESETS.quality);
});

test('the switch list survives a round trip through storage', () => {
    store.clear();
    writeGraphicsOff(['bloom', 'skids']);
    assert.deepEqual(readGraphicsOff(), ['bloom', 'skids']);
    // order in storage doesn't matter, the read follows GRAPHICS_OPTIONS
    writeGraphicsOff(['skids', 'bloom']);
    assert.deepEqual(readGraphicsOff(), ['bloom', 'skids']);
});

test('junk in storage switches nothing off', () => {
    store.clear();
    store.set('yassinverse:graphicsOff:v1', 'not json');
    assert.deepEqual(readGraphicsOff(), []);
    store.set('yassinverse:graphicsOff:v1', JSON.stringify(['post', 'made-up-option']));
    // unknown names can't disable anything: the read keeps only real options
    assert.deepEqual(readGraphicsOff(), ['post']);
    store.set('yassinverse:graphicsOff:v1', JSON.stringify({ nested: true }));
    assert.deepEqual(readGraphicsOff(), []);
    store.clear();
});

test('the presets themselves are coherent on every tier', () => {
    // performance gives a weaker gpu than it started with, quality gives a
    // weak gpu its full resolution back (settingsFor keeps quality alone)
    const weak = settingsFor('performance', 'low');
    assert.ok(weak.maxPixelRatio <= PRESETS.performance.maxPixelRatio);
    assert.ok(weak.drawDistance <= PRESETS.performance.drawDistance);
    const kept = settingsFor('quality', 'low');
    assert.deepEqual(kept, PRESETS.quality);
    assert.equal(settingsFor('balanced', 'high'), PRESETS.balanced);
});
