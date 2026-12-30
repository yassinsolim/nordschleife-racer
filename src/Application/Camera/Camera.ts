import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import Application from '../Application';
import Sizes from '../Utils/Sizes';
import UIEventBus from '../UI/EventBus';
import { FLOOR_Y, UNITS_PER_METRE } from '../World/layout';

const FOV = 32;
const NEAR = 0.1 * UNITS_PER_METRE;
const FAR = 80 * UNITS_PER_METRE;
const TARGET = new THREE.Vector3(0, FLOOR_Y + 0.55 * UNITS_PER_METRE, 0);
// a front three quarter view (the cars point down -x)
const DIRECTION = new THREE.Vector3(-0.78, 0.24, 0.66).normalize();
// the width that has to fit across the screen at that angle
const FIT_WIDTH = 5.6 * UNITS_PER_METRE;
const MIN_FIT_DISTANCE = 7.6 * UNITS_PER_METRE;
const MIN_DISTANCE = 3.2 * UNITS_PER_METRE;
const MAX_DISTANCE = 26 * UNITS_PER_METRE;
const STICK_TURN = 2.2;

// the showroom's orbit camera. race mode drives the same camera while it's
// active and the showroom's view comes back after it
export default class Camera {
    application: Application;
    sizes: Sizes;
    instance: THREE.PerspectiveCamera;
    controls: OrbitControls | null = null;
    raceModeActive = false;
    // the visitor turned the view, so a resize leaves it alone
    private touched = false;
    private pose = new THREE.Vector3();
    private offset = new THREE.Vector3();
    private spherical = new THREE.Spherical();

    constructor() {
        this.application = new Application();
        this.sizes = this.application.sizes;
        this.instance = new THREE.PerspectiveCamera(FOV, this.aspect(), NEAR, FAR);
        this.frame();
        this.application.scene.add(this.instance);

        UIEventBus.on('raceMode:changed', (state: { active?: boolean } | undefined) => {
            const active = Boolean(state?.active);
            if (active === this.raceModeActive) return;
            this.raceModeActive = active;
            if (this.controls) this.controls.enabled = !active;
            if (!active) this.restore();
        });
    }

    aspect() {
        return this.sizes.width / Math.max(1, this.sizes.height);
    }

    // back far enough for the whole car, on a phone held upright too
    frame() {
        const halfWidth = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * this.aspect();
        const distance = THREE.MathUtils.clamp(
            FIT_WIDTH / 2 / halfWidth,
            MIN_FIT_DISTANCE,
            MAX_DISTANCE
        );
        this.instance.position.copy(TARGET).addScaledVector(DIRECTION, distance);
        this.instance.lookAt(TARGET);
        this.pose.copy(this.instance.position);
    }

    // needs the renderer's canvas, so after the renderer is built
    createControls() {
        const controls = new OrbitControls(
            this.instance,
            this.application.renderer.instance.domElement
        );
        controls.target.copy(TARGET);
        controls.enableDamping = true;
        controls.enablePan = false;
        controls.minDistance = MIN_DISTANCE;
        controls.maxDistance = MAX_DISTANCE;
        controls.minPolarAngle = 0.25;
        controls.maxPolarAngle = Math.PI / 2 - 0.02;
        controls.addEventListener('start', () => (this.touched = true));
        controls.update();
        this.controls = controls;
    }

    // the gamepad's stick, in stick units times seconds
    orbit(dx: number, dy: number) {
        if (this.raceModeActive || !this.controls) return;
        this.touched = true;
        this.offset.copy(this.instance.position).sub(TARGET);
        this.spherical.setFromVector3(this.offset);
        this.spherical.theta -= dx * STICK_TURN;
        this.spherical.phi = THREE.MathUtils.clamp(
            this.spherical.phi + dy * STICK_TURN * 0.6,
            this.controls.minPolarAngle,
            this.controls.maxPolarAngle
        );
        this.offset.setFromSpherical(this.spherical);
        this.instance.position.copy(TARGET).add(this.offset);
    }

    restore() {
        this.instance.up.set(0, 1, 0);
        this.instance.fov = FOV;
        this.instance.near = NEAR;
        this.instance.far = FAR;
        this.instance.aspect = this.aspect();
        if (this.touched) this.instance.position.copy(this.pose);
        else this.frame();
        this.instance.updateProjectionMatrix();
        this.controls?.update();
    }

    resize() {
        this.instance.aspect = this.aspect();
        if (!this.raceModeActive && !this.touched) this.frame();
        this.instance.updateProjectionMatrix();
    }

    update() {
        if (this.raceModeActive || !this.controls) return;
        this.controls.update();
        this.pose.copy(this.instance.position);
    }
}
