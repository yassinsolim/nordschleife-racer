import * as THREE from 'three';

let instance = null;

/** Host-site singleton stub: `resetApplication()` gives each test a new one. */
export default class Application {
    constructor() {
        return instance;
    }
}

export const resetApplication = (trackData = null) => {
    const pendingLoads = [];
    const json = { points: trackData, samples: 600, width: 36, closed: true };
    instance = {
        scene: new THREE.Scene(),
        resources: {
            // Loads stay pending until a test completes them.
            pendingLoads,
            loaders: {
                gltfLoader: {
                    load: (path, onLoad) => pendingLoads.push({ path, onLoad }),
                },
            },
            items: {
                gltfModel: {},
                cubeTexture: {},
                json: trackData
                    ? { nordschleifeVisualData: json, nordschleifeColliderData: json }
                    : {},
            },
        },
        camera: {
            instance: new THREE.PerspectiveCamera(),
            enableFreeCam() {},
        },
        renderer: {
            instance: {
                domElement: Object.assign(new EventTarget(), {
                    getBoundingClientRect: () => ({
                        left: 0,
                        top: 0,
                        width: 100,
                        height: 100,
                    }),
                }),
                capabilities: { getMaxAnisotropy: () => 1 },
            },
        },
        sizes: { width: 1280, height: 720 },
        time: { elapsed: 0, delta: 1000 / 60 },
    };
    return instance;
};
