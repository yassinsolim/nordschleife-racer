import * as THREE from 'three';
import { resetApplication } from './host/Application.mjs';
import bus from './host/EventBus.mjs';

class MemoryStorage {
    constructor(quota = Infinity) {
        this.quota = quota;
        this.values = new Map();
    }
    getItem(key) {
        return this.values.get(key) ?? null;
    }
    setItem(key, value) {
        if (value.length > this.quota) throw new Error('QuotaExceededError');
        this.values.set(key, value);
    }
    removeItem(key) {
        this.values.delete(key);
    }
}

const canvasContext = new Proxy(
    {},
    {
        get: (target, key) =>
            key in target
                ? target[key]
                : () => ({ addColorStop() {}, data: new Uint8ClampedArray(4) }),
        set: (target, key, value) => {
            target[key] = value;
            return true;
        },
    }
);

/** Closed ring in track-data units; the engine scales it down itself. */
const ringPoints = Array.from({ length: 48 }, (_, index) => {
    const angle = (index / 48) * Math.PI * 2;
    return [Math.cos(angle) * 1200, 0, Math.sin(angle) * 1200];
});

/** Fresh browser globals, event bus and host application for one test. */
export const setupHost = ({ quota, search = '' } = {}) => {
    bus.clear();
    globalThis.HTMLElement = class {};
    globalThis.window = Object.assign(new EventTarget(), {
        location: { search },
        localStorage: new MemoryStorage(quota),
        sessionStorage: new MemoryStorage(),
        setTimeout,
        clearTimeout,
    });
    globalThis.document = Object.assign(new EventTarget(), {
        visibilityState: 'visible',
        pointerLockElement: null,
        hasFocus: () => true,
        getElementById: () => null,
        createElement: () => ({ getContext: () => canvasContext }),
    });
    return resetApplication(ringPoints);
};

export const quatForYaw = (yaw) =>
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

/** A car-shaped model: body plus one named cylinder per wheel corner. */
export const buildCarScene = (wheelNames, wheelRadius = 0.35) => {
    const scene = new THREE.Group();
    const material = () => new THREE.MeshStandardMaterial();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 4.6), material());
    body.name = 'body';
    body.position.y = 0.8;
    scene.add(body);
    wheelNames.forEach((name, index) => {
        const geometry = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.25, 24);
        geometry.rotateZ(Math.PI / 2);
        const wheel = new THREE.Mesh(geometry, material());
        wheel.name = name;
        wheel.position.set(
            index % 2 === 0 ? 0.8 : -0.8,
            wheelRadius,
            index < 2 ? 1.4 : -1.4
        );
        scene.add(wheel);
    });
    return scene;
};
