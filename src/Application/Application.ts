import * as THREE from 'three';

import Debug from './Utils/Debug';
import Sizes from './Utils/Sizes';
import Time from './Utils/Time';
import Camera from './Camera/Camera';
import Renderer from './Renderer';

//@ts-ignore
import World from './World/World';
import Resources from './Utils/Resources';

import sources from './sources';

import type Stats from 'stats.js';
import Loading from './Utils/Loading';

import UI from './UI';
import GamepadController from './Gamepad/GamepadController';


let instance: Application | null = null;

export default class Application {
    debug: Debug;
    sizes: Sizes;
    time: Time;
    scene: THREE.Scene;
    overlayScene: THREE.Scene;
    resources: Resources;
    camera: Camera;
    renderer: Renderer;
    world: World;
    loading: Loading;
    ui: UI;
    gamepad: GamepadController;
    stats: Stats | undefined;

    constructor() {
        // Singleton
        if (instance) {
            return instance;
        }

        instance = this;

        // Global access
        if (typeof window !== 'undefined') {
            const urlParams = new URLSearchParams(window.location.search);
            if (urlParams.has('raceDebug')) {
                // @ts-ignore
                window.Application = this;
            }
        }

        // Setup
        this.debug = new Debug();
        this.sizes = new Sizes();
        this.loading = new Loading();
        this.time = new Time();
        this.scene = new THREE.Scene();
        this.overlayScene = new THREE.Scene();
        this.resources = new Resources(sources);
        this.camera = new Camera();
        this.renderer = new Renderer();
        this.resources.setRenderer(this.renderer.instance);
        this.camera.createControls();
        this.world = new World();

        this.ui = new UI();
        this.gamepad = new GamepadController();

        const urlParams = new URLSearchParams(window.location.search);
        // the fps panel is a dev tool, only downloaded for its flag
        if (urlParams.has('debug')) {
            void import('stats.js').then(({ default: StatsPanel }) => {
                this.stats = new StatsPanel();
                this.stats.showPanel(0);
                document.body.appendChild(this.stats.dom);
            });
        }

        // Resize event
        this.sizes.on('resize', () => {
            this.resize();
        });

        // Time tick event
        this.time.on('tick', () => {
            this.update();
        });
    }

    resize() {
        this.camera.resize();
        this.renderer.resize();
    }

    update() {
        if (this.stats) this.stats.begin();
        this.renderer.frameStats.beginTick();
        this.gamepad.update();
        this.camera.update();
        this.world.update();
        // the showroom isn't drawn while its programs compile (the loading
        // screen covers it), or the draw would wait for all of them
        if (!this.world.warming) this.renderer.update();
        this.renderer.frameStats.endTick();
        if (this.stats) this.stats.end();
    }

    destroy() {
        this.sizes.off('resize');
        this.time.off('tick');

        // Traverse the whole scene
        this.scene.traverse((child) => {
            // Test if it's a mesh
            if (child instanceof THREE.Mesh) {
                child.geometry.dispose();

                // Loop through the material properties
                for (const key in child.material) {
                    const value = child.material[key];

                    // Test if there is a dispose function
                    if (value && typeof value.dispose === 'function') {
                        value.dispose();
                    }
                }
            }
        });

        this.renderer.instance.dispose();

        this.debug.ui?.destroy();
    }
}
