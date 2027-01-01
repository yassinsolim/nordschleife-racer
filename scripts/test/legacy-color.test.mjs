// colors and lights kept the way three r137 rendered them: hexes read as
// linear rather than srgb, and lights scaled by pi. transmission glass is
// swapped for blended glass, which looks the same without the second pass
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';
import * as THREE from 'three';

const { legacyColor, setLegacyHex, LEGACY_LIGHT_SCALE } = await import(
    '../../src/Application/Utils/LegacyColor.ts'
);
const { disableTransmission } = await import(
    '../../src/Application/Utils/Transmission.ts'
);

test('a legacy hex reads as linear, so tuned colors keep their look', () => {
    const srgb = new THREE.Color().setHex(0x804020);
    const linear = legacyColor(0x804020);
    // srgb-to-linear lifts the midtones: clearly not the same color
    assert.notEqual(linear.getHex(), srgb.getHex());
    const [r, g, b] = [srgb.r, srgb.g, srgb.b];
    assert.ok(
        linear.r > r && linear.g > g && linear.b > b,
        `every channel lifted (${linear.r}, ${linear.g}, ${linear.b})`
    );
    assert.equal(LEGACY_LIGHT_SCALE, Math.PI);
});

test('setLegacyHex re-colors a material the same way', () => {
    const color = new THREE.Color();
    setLegacyHex(color, 0xffffff);
    assert.equal(color.getHex(), new THREE.Color().setHex(0xffffff, THREE.LinearSRGBColorSpace).getHex());
});

test('transmission glass loses its second pass but keeps its look', () => {
    const glass = new THREE.MeshPhysicalMaterial({
        transmission: 1,
        opacity: 1,
        transparent: false,
    });
    const painted = new THREE.MeshPhysicalMaterial({ transmission: 0 });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), glass));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), painted));
    disableTransmission(group);
    assert.equal(glass.transmission, 0);
    assert.ok(glass.transparent, 'alpha blended after the swap');
    assert.ok(!glass.depthWrite, 'does not write depth, things show through');
    assert.ok(glass.version > 0, 'the on/off flip bumps the version, the shaders rebuild');
    // opaque glass darkens to the fallback, and a mid-opacity one keeps its own
    assert.ok(glass.opacity < 0.5);
    assert.equal(painted.opacity, 1);
});

test('multi-material meshes and non-meshes are handled', () => {
    const a = new THREE.MeshPhysicalMaterial({ transmission: 0.8, opacity: 1 });
    const b = new THREE.MeshPhysicalMaterial({ transmission: 0.5, opacity: 0.5 });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), [a, b]));
    group.add(new THREE.Group()); // no mesh, nothing to do
    disableTransmission(group);
    assert.equal(a.transmission, 0);
    assert.equal(b.transmission, 0);
    // under 0.95 keeps its own opacity, only the swap changes
    assert.equal(a.opacity, 0.4);
    assert.equal(b.opacity, 0.5);
});
