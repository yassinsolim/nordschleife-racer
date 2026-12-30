import * as THREE from 'three';
import Application from '../Application';
import { FLOOR_Y, UNITS_PER_METRE } from './layout';

const BACKGROUND = '#14161a';
const FLOOR_RADIUS_METRES = 13;
const FLOOR_TEXTURE_SIZE = 1024;

// a dark studio floor under the car. unlit and one draw call: the light pool
// and the ring are painted, and its edge fades into the background
export default class Showroom {
    floor: THREE.Mesh;

    constructor() {
        const { scene } = new Application();
        scene.background = new THREE.Color(BACKGROUND);

        this.floor = new THREE.Mesh(
            new THREE.CircleGeometry(FLOOR_RADIUS_METRES * UNITS_PER_METRE, 64),
            new THREE.MeshBasicMaterial({
                map: this.paintFloor(),
                transparent: true,
                depthWrite: false,
            })
        );
        this.floor.name = 'showroom-floor';
        this.floor.rotation.x = -Math.PI / 2;
        this.floor.position.y = FLOOR_Y;
        // under the car's contact shadow, which is transparent too
        this.floor.renderOrder = -1;
        scene.add(this.floor);
    }

    paintFloor() {
        const canvas = document.createElement('canvas');
        canvas.width = FLOOR_TEXTURE_SIZE;
        canvas.height = FLOOR_TEXTURE_SIZE;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            const half = FLOOR_TEXTURE_SIZE / 2;
            const pool = ctx.createRadialGradient(half, half, 0, half, half, half);
            pool.addColorStop(0, 'rgba(104, 110, 120, 1)');
            pool.addColorStop(0.28, 'rgba(70, 75, 84, 1)');
            pool.addColorStop(0.62, 'rgba(34, 37, 43, 0.9)');
            pool.addColorStop(1, 'rgba(20, 22, 26, 0)');
            ctx.fillStyle = pool;
            ctx.fillRect(0, 0, FLOOR_TEXTURE_SIZE, FLOOR_TEXTURE_SIZE);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(half, half, half * (3.4 / FLOOR_RADIUS_METRES), 0, Math.PI * 2);
            ctx.stroke();
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        return texture;
    }
}
