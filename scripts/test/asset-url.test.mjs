// assetUrl and assetSize: what the build hashed gets its ?v= and nothing
// else does — blobs, data urls, other origins and urls that already have a
// query come back untouched, and without the build's tables (tests, dev)
// nothing is versioned and nothing reports a size
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {
    location: { origin: 'http://localhost:5173', search: '' },
};

const { assetUrl, assetSize, versionLoaderUrls } = await import(
    '../../src/Application/Utils/assetUrl.ts'
);
const THREE = await import('three');

test('blobs, data urls and queries come back unchanged', () => {
    assert.equal(assetUrl(''), '');
    assert.equal(assetUrl('blob:http://localhost/abc'), 'blob:http://localhost/abc');
    assert.equal(assetUrl('data:model/gltf+binary;base64,AAA'), 'data:model/gltf+binary;base64,AAA');
    assert.equal(assetUrl('models/car.glb?token=x'), 'models/car.glb?token=x');
    assert.equal(assetUrl('https://cdn.example.com/car.glb'), 'https://cdn.example.com/car.glb');
});

test('same-origin urls keep their path, other origins are left alone', () => {
    assert.equal(assetUrl('http://localhost:5173/models/car.glb'), 'http://localhost:5173/models/car.glb');
    assert.equal(assetUrl('http://other.host/models/car.glb'), 'http://other.host/models/car.glb');
});

test('without the build tables nothing is versioned or sized', () => {
    assert.equal(assetUrl('models/car.glb'), 'models/car.glb');
    assert.equal(assetUrl('./models/car.glb'), './models/car.glb');
    assert.equal(assetSize('models/car.glb'), 0);
    assert.equal(assetSize('/models/car.glb'), 0);
});

test('the loaders get the same url function', () => {
    const original = THREE.DefaultLoadingManager.setURLModifier;
    let seen;
    THREE.DefaultLoadingManager.setURLModifier = (fn) => (seen = fn);
    try {
        versionLoaderUrls();
    } finally {
        THREE.DefaultLoadingManager.setURLModifier = original;
    }
    assert.equal(seen, assetUrl);
});
