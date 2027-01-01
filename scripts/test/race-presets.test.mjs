// the race graphics presets: auto maps a weak gpu (or a machine that says
// its effects lag) to performance, a capable one to balanced; forcing
// ?raceTier= pins the tier either way; a software renderer is named as such
// even without the debug renderer string; and the preset chosen is what
// settingsFor builds on
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

globalThis.window = {
    location: { search: '' },
    matchMedia: () => ({ matches: false }),
    navigator: { hardwareConcurrency: 16, deviceMemory: 16 },
};

const quality = await import(
    '../../src/Application/Racing/Visuals/qualityPresets.ts'
);

const fakeGl = (renderer, vendor = 'whatever') => ({
    getParameter: (p) => (p === 37445 ? vendor : p === 37446 ? renderer : 'x'),
    getExtension: (name) => (name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 37446, UNMASKED_VENDOR_WEBGL: 37445 } : null),
    RENDERER: 37446,
    VENDOR: 37445,
});

test('resolvePreset: auto picks by tier and lag, the others are absolute', () => {
    const { resolvePreset } = quality;
    assert.equal(resolvePreset('quality', 'high', false), 'quality');
    assert.equal(resolvePreset('quality', 'low', true), 'quality');
    assert.equal(resolvePreset('performance', 'high', false), 'performance');
    assert.equal(resolvePreset('auto', 'high', false), 'balanced');
    assert.equal(resolvePreset('auto', 'low', false), 'performance');
    assert.equal(resolvePreset('auto', 'high', true), 'performance');
});

test('detectGpu: a known discrete card is high, forced by the query either way', () => {
    const gl = fakeGl('NVIDIA GeForce RTX 4090', 'NVIDIA');
    const found = quality.detectGpu(gl);
    assert.equal(found.tier, 'high');
    assert.equal(found.kind, 'discrete');
    assert.equal(found.forced, false);
    assert.equal(found.renderer, 'NVIDIA GeForce RTX 4090');
});

test('a software renderer starts at performance, and isSoftwareGl names it', () => {
    const gl = fakeGl('SwiftShader', 'Google');
    assert.equal(quality.detectGpuTier(gl), 'low');
    assert.equal(quality.isSoftwareGl(gl), true);
    assert.equal(quality.isSoftwareGl(fakeGl('ANGLE (NVIDIA GeForce RTX 4090)')), false);
});

test('settingsFor: a low tier downgrades non-quality presets to the weak limits', () => {
    const { PRESETS, settingsFor } = quality;
    const weakBalanced = settingsFor('balanced', 'low');
    assert.equal(weakBalanced.maxPixelRatio, 0.65);
    assert.equal(weakBalanced.nearTreeRange, 0);
    assert.equal(weakBalanced.drawDistance, 1000);
    assert.equal(weakBalanced.sky, false, 'the fog color sky');
    assert.equal(weakBalanced.post, true, 'post chain stays, only the extras go');
    // performance is already weak, the cap still pulls the pixel ratio down
    assert.equal(settingsFor('performance', 'low').maxPixelRatio, 0.65);
    // weak gpu, quality preset: kept whole
    assert.deepEqual(settingsFor('quality', 'low'), PRESETS.quality);
});

test('detectGpu honors ?raceTier=low over the renderer string', async () => {
    const { detectGpu } = await import(
        '../../src/Application/Racing/Visuals/qualityPresets.ts'
    );
    // the module was loaded with an empty query, a second import sees the
    // same instance: swap the window instead
    globalThis.window = {
        location: { search: '?raceTier=low' },
        matchMedia: () => ({ matches: false }),
        navigator: { hardwareConcurrency: 16, deviceMemory: 16 },
    };
    const found = detectGpu(fakeGl('NVIDIA GeForce RTX 4090'));
    assert.equal(found.tier, 'low');
    assert.equal(found.forced, true);
    assert.match(found.reason, /forced/);
});
