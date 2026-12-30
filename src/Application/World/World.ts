import * as THREE from 'three';
import Application from '../Application';
import Resources from '../Utils/Resources';
import Car from './Car';
import Showroom from './Showroom';
import { compileContactShadow } from './CarContactShadow';
import UIEventBus from '../UI/EventBus';
import { dressRoomCarAtStart, raceSources } from '../sources';
import { isLowPowerDevice } from '../Utils/Device';
import { reportStage } from '../Utils/loadStages';
import { readPrograms } from '../Utils/readPrograms';
import { warmPmrem } from '../Utils/warmPmrem';
import { afterFrame } from '../Racing/slicing';
import { copyCarLook } from '../Racing/Garage/carLook';
import type RaceManager from '../Racing/RaceManager';
import type * as RaceManagerModule from '../Racing/RaceManager';
import type * as SlicingModule from '../Racing/slicing';

// the showroom settles before the race downloads in the background
const RACE_PREFETCH_DELAY_MS = 3000;
// the showroom's programs get this long to compile before it's drawn anyway
const COMPILE_WAIT_MS = 4000;
// a saved look gets this long to be fitted before the car shows without it
const DRESS_WAIT_MS = 4000;
// the garage opens anyway after this long, its studio then finishes on screen
const GARAGE_WAIT_MS = 8000;
// texels uploaded per frame while warming up: a big atlas still gets a frame
// to itself, a car's small textures share one
const UPLOAD_TEXELS_PER_FRAME = 2048 * 2048;
// a face of textures/environmentMap
const ENVIRONMENT_MAP_SIZE = 512;

const texelsOf = (texture: THREE.Texture) =>
    (Array.isArray(texture.image) ? texture.image : [texture.image]).reduce(
        (sum: number, image?: { width?: number; height?: number }) =>
            sum + (image?.width || 0) * (image?.height || 0),
        0
    );

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type RaceAction = {
    event: string;
    payload: unknown;
};

export default class World {
    application: Application;
    scene: THREE.Scene;
    resources: Resources;
    showroom: Showroom;
    car: Car;
    raceManager: RaceManager | null = null;
    raceManagerLoading: Promise<RaceManager> | null = null;
    raceLoading: Promise<[typeof RaceManagerModule, typeof SlicingModule, void]> | null = null;
    pendingRaceAction: RaceAction | null = null;
    // set while the showroom's textures and programs get ready (warmUp)
    warming: Promise<void> | null = null;
    // a returning visitor's car being dressed in its saved look, which the
    // loading screen waits for
    carDressing: Promise<void> | null = null;
    // a newer dressing makes the ones still waiting for a model stop
    private dressSerial = 0;

    constructor() {
        this.application = new Application();
        this.scene = this.application.scene;
        this.resources = this.application.resources;
        // linked while the models download, not when they first draw
        compileContactShadow(this.application.renderer.instance);
        void warmPmrem(this.application.renderer.instance, ENVIRONMENT_MAP_SIZE);
        this.bindRaceManagerLoader();
        this.bindGarage();
        // the race code a returning visitor's car look needs comes down with
        // the car
        if (dressRoomCarAtStart) void this.loadRace().catch(() => undefined);
        UIEventBus.on('loadingScreenDone', () => this.prefetchRaceWhenIdle());
        this.resources.on('ready', () => {
            this.showroom = new Showroom();
            this.car = new Car();
            this.bindDressing();
            this.warming = this.warmUp();
            this.carDressing = this.dressAtStart(this.warming);
            void this.warming.then(async () => {
                this.warming = null;
                // the showroom is drawn in the next frame
                await afterFrame();
                reportStage('homepage', 'ready', 1);
            });
        });
    }

    // while the loading screen is up, the textures go to the gpu over several
    // frames (UPLOAD_TEXELS_PER_FRAME) and the programs compile in parallel
    // (compileAsync), instead of all in the first frame that's drawn.
    // Application skips drawing until then
    async warmUp() {
        const renderer = this.application.renderer.instance;
        try {
            const textures = new Set<THREE.Texture>([
                ...Object.values(this.resources.items.texture),
                ...Object.values(this.resources.items.cubeTexture),
            ]);
            this.scene.traverse((child) => {
                const mesh = child as THREE.Mesh;
                if (!mesh.isMesh || !mesh.visible) return;
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                materials.forEach((material) =>
                    Object.values(material).forEach((value) => {
                        if (value instanceof THREE.Texture) textures.add(value);
                    })
                );
            });
            let uploaded = 0;
            let frameTexels = Infinity;
            for (const texture of textures) {
                reportStage('homepage', 'upload', uploaded++ / textures.size);
                const texels = texelsOf(texture);
                if (frameTexels + texels > UPLOAD_TEXELS_PER_FRAME) {
                    await afterFrame();
                    frameTexels = 0;
                }
                frameTexels += texels;
                renderer.initTexture(texture);
            }
            reportStage('homepage', 'compile', 0);
            await Promise.race([
                renderer.compileAsync(this.scene, this.application.camera.instance),
                wait(COMPILE_WAIT_MS),
            ]);
            await readPrograms(renderer);
        } catch (error) {
            console.warn('[World] warm up', error);
        }
    }

    bindRaceManagerLoader() {
        [
            'raceMode:start',
            'race:multiplayerPlaySolo',
            'race:multiplayerCreateLobby',
            'race:multiplayerJoinLobby',
        ].forEach((event) => {
            UIEventBus.on(event, (payload: unknown) => {
                if (this.raceManager) return;
                this.pendingRaceAction = { event, payload };
                // a failure is logged and the next press tries again
                this.ensureRaceManager().catch(() => (this.pendingRaceAction = null));
            });
        });
    }

    // the garage straight from the showroom. the ui fades to black first and
    // back in on race:garageFromHome and garage:home
    bindGarage() {
        UIEventBus.on('garage:fromHome', async () => {
            let failed = true;
            try {
                const manager = await this.ensureRaceManager();
                manager.enterRaceMode();
                await Promise.race([manager.prepareGarage(), wait(GARAGE_WAIT_MS)]);
                failed = !manager.active;
            } catch (error) {
                console.error('[World] garage failed to open', error);
            }
            UIEventBus.dispatch('race:garageFromHome', { failed });
        });
        UIEventBus.on('garage:backHome', async () => {
            if (this.raceManager?.active) this.raceManager.exitRaceMode();
            await this.dressRoomCar().catch((error) => console.warn('[World] car look', error));
            UIEventBus.dispatch('garage:home', {});
        });
    }

    // the showroom car follows what the garage and the picker changed
    bindDressing() {
        const dress = () =>
            void this.dressRoomCar().catch((error) => console.warn('[World] car look', error));
        UIEventBus.on('raceMode:changed', (state: { active?: boolean } | undefined) => {
            if (!state?.active) dress();
        });
        // after RaceVehicle's own carChange handler
        UIEventBus.on('carChange', () => window.setTimeout(dress, 0));
        UIEventBus.on('car:roomModelReady', dress);
    }

    // rims, the kit and the cabin come from the race's prepared car
    async dressRoomCar() {
        const manager = this.raceManager;
        const car = this.car;
        if (!manager || manager.active || !car) return;
        const vehicle = manager.vehicle;
        const carId = vehicle.currentCarId;
        if (car.currentCarId !== carId) return;
        const serial = ++this.dressSerial;
        const [model, target] = await Promise.all([
            vehicle.ensurePreparedModel(carId),
            car.ensureCarModel(carId),
        ]);
        const wheels = vehicle.look.wheels;
        if (wheels !== 'stock' && wheels !== carId) await vehicle.ensurePreparedModel(wheels);
        if (
            serial !== this.dressSerial ||
            !model ||
            !target ||
            manager.active ||
            car.currentCarId !== carId ||
            car.model !== target ||
            target.userData.roomCarId !== carId
        ) {
            return;
        }
        vehicle.applyLookTo(model, carId, vehicle.look);
        copyCarLook(model, target, carId, vehicle.look);
    }

    // a saved look that needs the race's car is on before the car first shows
    dressAtStart(warming: Promise<void>): Promise<void> | null {
        const model = this.car.model;
        if (!dressRoomCarAtStart || !model) return null;
        model.visible = false;
        const dressing = warming
            .then(() => this.ensureRaceManager())
            .then(() => this.dressRoomCar())
            .catch((error) => console.warn('[World] car look', error));
        return Promise.race([dressing, wait(DRESS_WAIT_MS)]).then(() => {
            model.visible = true;
        });
    }

    // the race code and its track data, downloaded but nothing built yet
    loadRace() {
        if (!this.raceLoading) {
            // chrome starts its audio service with the first AudioContext,
            // which then blocks for 100 to 150 ms. listing the devices starts
            // the service in the background, so the click doesn't pay for it
            void navigator.mediaDevices?.enumerateDevices?.().catch(() => undefined);
            reportStage('race', 'download', 0);
            this.raceLoading = Promise.all([
                import('../Racing/RaceManager'),
                import('../Racing/slicing'),
                this.resources.loadExtra(raceSources),
            ]);
            this.raceLoading.then(
                () => reportStage('race', 'download', 1),
                () => (this.raceLoading = null)
            );
        }
        return this.raceLoading;
    }

    // capable desktops on a fast connection fetch the race once the showroom
    // is up, so the play button never waits on the network. phones, slow or
    // metered connections wait for the press
    prefetchRaceWhenIdle() {
        const connection = (navigator as Navigator & {
            connection?: { saveData?: boolean; effectiveType?: string };
        }).connection;
        if (connection?.saveData) return;
        if (connection?.effectiveType && connection.effectiveType !== '4g') return;
        if (isLowPowerDevice()) return;
        const load = () => void this.loadRace().catch(() => undefined);
        window.setTimeout(() => {
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(load, { timeout: 5000 });
            } else {
                load();
            }
        }, RACE_PREFETCH_DELAY_MS);
    }

    async ensureRaceManager() {
        if (this.raceManager) {
            return this.raceManager;
        }

        if (!this.raceManagerLoading) {
            // the race code and its track data come down together, then the
            // world is built a slice a frame, so the page keeps moving
            this.raceManagerLoading = this.loadRace().then(async ([{ default: RaceManagerClass }, { slice }]) => {
                reportStage('race', 'build', 0);
                const manager = new RaceManagerClass(true);
                await this.application.renderer.holdResolution(slice(manager.pending));
                this.raceManager = manager;
                reportStage('race', 'build', 1);
                return manager;
            });
            // a failed download (offline, or a deploy replaced the chunks)
            // can be tried again on the next press
            this.raceManagerLoading.catch((error) => {
                console.error('[World] race mode failed to load', error);
                this.raceManagerLoading = null;
                reportStage('race', 'failed', 1);
            });
        }

        const manager = await this.raceManagerLoading;
        const pending = this.pendingRaceAction;
        this.pendingRaceAction = null;
        if (pending) {
            window.setTimeout(() => {
                UIEventBus.dispatch(pending.event, pending.payload);
            }, 0);
        }
        return manager;
    }

    update() {
        if (this.raceManager) this.raceManager.update();
    }
}
