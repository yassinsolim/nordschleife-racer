import type * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export default class Resources {
    loaders: { gltfLoader: GLTFLoader };
    items: {
        gltfModel: Record<string, GLTF | undefined>;
        cubeTexture: Record<string, THREE.CubeTexture | undefined>;
        json: Record<string, { points?: number[][] } | undefined>;
    };
}
