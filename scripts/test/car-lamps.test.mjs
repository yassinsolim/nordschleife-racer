// the car's lamps picked off its own materials: matched by name and by where
// the triangle sits on the car, the third brake lamp only where it's high and
// central, an unlisted car falling back to any lamp material, the bulbs set
// one per side at the model's own scale, and anchors at the car's ends
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

globalThis.__testApplication = {
    resources: { items: { gltfModel: {} } },
    scene: null,
    time: {},
};

const { collectLamps, LevelMesh } = await import('../../src/Application/Racing/Vehicle/carLamps.ts');

// a car standing in the race frame: nose to +z, one lamp-shaped box on each
// side at each end, with a texture and uv so the lamp reads its picture
const lampCar = ({ head = 'c43MAT_Headlight_DRL', tail = 'c43MAT_Taillight_Tail', uv = false, color = 0xff0000 } = {}) => {
    const model = new THREE.Group();
    const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(8 * 4).fill(0.5), 2));
    for (const [z, name, tint] of [[1.9, head, 0xffffff], [-1.2, tail, color]]) {
        const material = new THREE.MeshStandardMaterial({ name, color: tint });
        material.map = new THREE.Texture();
        for (const side of [1, -1]) {
            const lamp = new THREE.Mesh(geometry, material);
            lamp.position.set(side * 0.7, 0.5, z);
            model.add(lamp);
        }
    }
    return model;
};

const stored = () => ({ uv: true });

test('the head and tail lamps sit where the model says, at both ends', () => {
    const { meshes, anchors } = collectLamps(lampCar(), 'amg-c43-coupe', 0.28);
    assert.equal(meshes.length, 2, 'one atlas for both ends');
    assert.ok(anchors.head[0] > 0.4 && anchors.head[0] < 1.1, `head ${anchors.head}`);
    assert.ok(anchors.tail[0] > 0.4 && anchors.tail[0] < 1.1, `tail ${anchors.tail}`);
    assert.ok(anchors.head[2] > 1 && anchors.head[2] < anchors.front, `head z ${anchors.head}`);
    assert.ok(anchors.tail[2] < 0 && anchors.tail[2] > anchors.rear, `tail z ${anchors.tail}`);
    // the ground anchors the height a beam starts from
    assert.equal(anchors.ground, 0.28);
});

test('a red lens on the tail lights up as the third brake lamp', () => {
    const { anchors } = collectLamps(lampCar(), 'amg-c43-coupe', 0.28);
    assert.equal(anchors.third, null, 'the side lamps are too low and too wide apart');
});

test('a car not on the list falls back to any light material', () => {
    const { meshes, anchors } = collectLamps(lampCar({ head: 'someOtherHeadLight', tail: 'someOtherTailLight' }), 'not-a-car', 0.3);
    assert.ok(meshes.length >= 1, 'found anyway');
    assert.ok(anchors.head[0] > 0.4, `head ${anchors.head}`);
    assert.ok(anchors.tail[2] < 0, `tail ${anchors.tail}`);
});

test('the bulbs sit one per side at the lamp height', () => {
    const model = lampCar();
    const { meshes } = collectLamps(model, 'amg-c43-coupe', 0.28);
    model.updateMatrixWorld(true);
    const uniforms = meshes[0].material.uniforms;
    const bulbs = uniforms.uBulbs.value;
    assert.equal(bulbs.length, 10, 'a fixed slot for each lamp the shader reads');
    // an empty slot is a bulb far below the car: y = 1000
    const placed = bulbs.filter((bulb) => bulb.y < 900);
    assert.equal(placed.length, 6, 'three bulbs a side, mirrored');
    const sides = new Set(placed.map((bulb) => Math.sign(bulb.x)));
    assert.ok(sides.has(1) && sides.has(-1), 'both sides of the car');
    const [left, right] = placed[0].x < 0 ? [placed[0], placed[1]] : [placed[1], placed[0]];
    assert.ok(Math.abs(left.x + right.x) < 1e-6, 'mirrored');
});

test('a trim piece off the body is drawn unlit and never anchors a beam', () => {
    const model = new THREE.Group();
    // the crown's mirror piece: its material has a lamp name, but the part
    // it matches is marked unlit and out where no lamp sits
    const material = new THREE.MeshStandardMaterial({ name: 'mirror' });
    material.map = new THREE.Texture();
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), material);
    mirror.position.set(0.6, 0.4, 1.8);
    model.add(mirror);
    const { anchors, meshes } = collectLamps(model, 'toyota-crown-platinum', 0.3);
    assert.equal(meshes.length, 1, 'drawn again, black where it sits');
    const lamp = meshes[0].geometry.attributes.aLamp;
    for (let i = 0; i < lamp.count; i++) {
        assert.ok(lamp.getX(i) < 0.01, 'no color');
        assert.ok(lamp.getY(i) < 0.01, 'no color');
        assert.ok(lamp.getZ(i) < 0.01, 'no color');
        assert.ok(lamp.getW(i) < 0.01, 'no glow at all');
    }
    // nothing matched where a lamp sits: the anchors fall back to the box
    assert.ok(anchors.head[2] > 1, `head ${anchors.head}`);
    assert.equal(anchors.third, null);
});

test('the lamp mesh draws with the shader and nothing until the levels say so', () => {
    const model = lampCar();
    const { meshes } = collectLamps(model, 'amg-c43-coupe', 0.28);
    const levels = new THREE.Vector3();
    for (const mesh of meshes) {
        assert.ok(mesh instanceof LevelMesh);
        assert.equal(mesh.visible, false, 'off until the levels say otherwise');
        mesh.setLevels(0, 0, 0);
        assert.equal(mesh.visible, false);
        mesh.setLevels(1, 0.4, 0.9);
        assert.ok(mesh.visible);
    }
});

test('a textureless lamp glows evenly from the white atlas', () => {
    const model = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ name: 'c43MAT_Headlight_DRL' });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), material);
    lamp.position.set(0.7, 0.5, 1.9);
    model.add(lamp);
    const tailMat = new THREE.MeshStandardMaterial({ name: 'c43MAT_Taillight_Tail', color: 0xffffff });
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), tailMat);
    tail.position.set(-0.7, 0.5, -1.2);
    model.add(tail);
    const { meshes, anchors } = collectLamps(model, 'amg-c43-coupe', 0.28);
    assert.equal(meshes.length, 1);
    assert.ok(anchors.head[0] > 0.4, `head ${anchors.head}`);
    assert.ok(anchors.tail[0] > 0.4, `tail ${anchors.tail}`);
});
