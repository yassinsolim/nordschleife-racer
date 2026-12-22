import type * as THREE from 'three';
import type Resources from './Utils/Resources';

/** Host-site singleton: `new Application()` returns the existing instance. */
export default class Application {
    scene: THREE.Scene;
    resources: Resources;
    camera: {
        instance: THREE.PerspectiveCamera;
        enableFreeCam: () => void;
    };
    renderer: {
        instance: THREE.WebGLRenderer;
        cssInstance?: { domElement: HTMLElement };
    };
    sizes: { width: number; height: number };
    /** Milliseconds: `elapsed` since start, `delta` since the previous frame. */
    time: { elapsed: number; delta: number };
}
