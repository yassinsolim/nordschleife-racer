import * as THREE from 'three';
import { carOptionsById, defaultCarId } from '../../carOptions';
import Application from '../../Application';
import { cloneCarModel } from '../Vehicle/cloneCarModel';
import { isGhostSample } from './ghostSamples';

const STORAGE_KEY = 'yassinverse:nordschleife:ghost:v1';
const SAMPLE_INTERVAL_MS = 45;
const GHOST_OPACITY = 0.38;

export type GhostSample = {
    t: number;
    x: number;
    y: number;
    z: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
};

export type GhostLapReplay = {
    lapTimeMs: number;
    carId: string;
    samples: GhostSample[];
};

type GhostStoragePayload = {
    bestLapTimeMs: number;
    samples: GhostSample[];
    carId: string;
};

type GhostTelemetry = {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    carId: string;
};

type PreparedGhostModelProvider = (carId: string) => THREE.Group | null;

const isPlayable = (samples: unknown): samples is GhostSample[] =>
    Array.isArray(samples) &&
    samples.length > 1 &&
    samples.every(
        (sample, index) =>
            isGhostSample(sample) && (index === 0 || sample.t >= samples[index - 1].t)
    );

export default class GhostReplay {
    root: THREE.Group;
    ghostMesh: THREE.Object3D;
    ghostMaterialOverrides: THREE.Material[];
    resources: Application['resources'];
    getPreparedModel: PreparedGhostModelProvider | null;
    fallbackGeometry: THREE.BoxGeometry;
    fallbackMaterial: THREE.MeshBasicMaterial;
    playbackSamples: GhostSample[];
    recordingSamples: GhostSample[];
    recording: boolean;
    active: boolean;
    lapStartMs: number;
    /** Time since the lap started; wrapped to the replay length when sampled. */
    playbackTimeMs: number;
    playbackDurationMs: number;
    bestLapTimeMs: number;
    /** Car of the saved best lap. */
    carId: string;
    /** Car being driven in the lap that is recording. */
    recordingCarId: string;
    lastSampleAtMs: number;
    externalReplay: GhostLapReplay | null;
    lastCompletedLapReplay: GhostLapReplay | null;
    startQuaternion: THREE.Quaternion;
    endQuaternion: THREE.Quaternion;

    constructor(
        parent: THREE.Object3D,
        getPreparedModel: PreparedGhostModelProvider | null = null
    ) {
        const app = new Application();
        this.resources = app.resources;
        this.getPreparedModel = getPreparedModel;

        this.root = new THREE.Group();
        this.root.name = 'race-ghost-root';
        this.root.visible = false;

        this.fallbackGeometry = new THREE.BoxGeometry(2.1, 1.2, 4.4);
        this.fallbackMaterial = new THREE.MeshBasicMaterial({
            color: 0x6fe7ff,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
        });
        this.ghostMesh = this.buildFallbackGhostMesh();
        this.ghostMaterialOverrides = [];
        this.root.add(this.ghostMesh);
        parent.add(this.root);

        this.playbackSamples = [];
        this.recordingSamples = [];
        this.recording = false;
        this.active = false;
        this.lapStartMs = 0;
        this.playbackTimeMs = 0;
        this.playbackDurationMs = 0;
        this.bestLapTimeMs = 0;
        this.carId = 'unknown';
        this.recordingCarId = 'unknown';
        this.lastSampleAtMs = -Infinity;
        this.externalReplay = null;
        this.lastCompletedLapReplay = null;
        this.startQuaternion = new THREE.Quaternion();
        this.endQuaternion = new THREE.Quaternion();

        this.load();
    }

    setActive(active: boolean) {
        this.active = active;
        this.root.visible = active && this.getActivePlaybackSamples().length > 1;
        if (active && !this.externalReplay && this.playbackSamples.length > 1) {
            this.setGhostCar(this.carId);
        }
    }

    startLap(nowMs: number) {
        this.recording = true;
        this.recordingSamples = [];
        this.lapStartMs = nowMs;
        this.lastSampleAtMs = -Infinity;
        this.playbackTimeMs = 0;
    }

    cancelLap() {
        this.recording = false;
        this.recordingSamples = [];
    }

    capture(nowMs: number, telemetry: GhostTelemetry) {
        if (!this.recording) return;
        if (nowMs - this.lastSampleAtMs < SAMPLE_INTERVAL_MS) return;

        this.lastSampleAtMs = nowMs;
        const t = nowMs - this.lapStartMs;
        const sample: GhostSample = {
            t,
            x: telemetry.position.x,
            y: telemetry.position.y,
            z: telemetry.position.z,
            qx: telemetry.quaternion.x,
            qy: telemetry.quaternion.y,
            qz: telemetry.quaternion.z,
            qw: telemetry.quaternion.w,
        };
        this.recordingSamples.push(sample);
        this.recordingCarId = telemetry.carId;
    }

    completeLap(valid: boolean, lapTimeMs: number) {
        if (!this.recording) return;
        this.recording = false;

        if (valid && this.recordingSamples.length >= 8) {
            this.lastCompletedLapReplay = {
                lapTimeMs,
                carId: this.recordingCarId,
                samples: this.recordingSamples.map((sample) => ({ ...sample })),
            };
        } else {
            this.lastCompletedLapReplay = null;
        }

        if (!valid || this.recordingSamples.length < 8) {
            this.recordingSamples = [];
            return;
        }

        const isBest = !this.bestLapTimeMs || lapTimeMs < this.bestLapTimeMs;
        if (!isBest) {
            this.recordingSamples = [];
            return;
        }

        this.bestLapTimeMs = lapTimeMs;
        this.carId = this.recordingCarId;
        this.playbackSamples = [...this.recordingSamples];
        this.playbackDurationMs =
            this.playbackSamples[this.playbackSamples.length - 1]?.t || lapTimeMs;
        this.recordingSamples = [];
        if (!this.externalReplay) {
            this.root.visible = this.active;
            this.setGhostCar(this.carId);
        }
        this.save();
    }

    save() {
        if (typeof window === 'undefined') return;
        const payload: GhostStoragePayload = {
            bestLapTimeMs: this.bestLapTimeMs,
            samples: this.playbackSamples,
            carId: this.carId,
        };
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        } catch (error) {
            return;
        }
    }

    load() {
        if (typeof window === 'undefined') return;
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw) as GhostStoragePayload;
            if (!isPlayable(parsed?.samples)) return;
            this.bestLapTimeMs = Number(parsed.bestLapTimeMs) || 0;
            this.playbackSamples = parsed.samples;
            this.playbackDurationMs =
                this.playbackSamples[this.playbackSamples.length - 1]?.t || 0;
            this.carId = parsed.carId || 'unknown';
            if (!this.externalReplay) {
                this.setGhostCar(this.carId);
            }
        } catch (error) {
            return;
        }
    }

    setExternalReplay(replay: GhostLapReplay | null) {
        if (!replay || replay.samples.length < 2) {
            this.externalReplay = null;
            if (this.playbackSamples.length > 1) {
                this.setGhostCar(this.carId);
            }
            this.root.visible = this.active && this.getActivePlaybackSamples().length > 1;
            return;
        }

        this.externalReplay = {
            lapTimeMs: replay.lapTimeMs,
            carId: replay.carId,
            samples: replay.samples.map((sample) => ({ ...sample })),
        };
        this.setGhostCar(this.externalReplay.carId || this.carId);
        this.root.visible = this.active;
    }

    getLastCompletedLapReplay(expectedLapTimeMs?: number) {
        if (!this.lastCompletedLapReplay) return null;
        if (
            Number.isFinite(expectedLapTimeMs) &&
            expectedLapTimeMs &&
            Math.floor(this.lastCompletedLapReplay.lapTimeMs) !==
                Math.floor(expectedLapTimeMs)
        ) {
            return null;
        }
        return {
            lapTimeMs: this.lastCompletedLapReplay.lapTimeMs,
            carId: this.lastCompletedLapReplay.carId,
            samples: this.lastCompletedLapReplay.samples.map((sample) => ({
                ...sample,
            })),
        };
    }

    getActivePlaybackSamples() {
        return this.externalReplay?.samples || this.playbackSamples;
    }

    getActivePlaybackDurationMs() {
        const samples = this.getActivePlaybackSamples();
        return samples[samples.length - 1]?.t || 0;
    }

    update(deltaSeconds: number) {
        // Runs without a replay too, so one that loads mid-lap is in sync.
        this.playbackTimeMs += deltaSeconds * 1000;

        const samples = this.getActivePlaybackSamples();
        const durationMs = this.getActivePlaybackDurationMs();
        if (!this.active || samples.length < 2) return;
        if (!durationMs) return;

        const sample = this.sampleAt(this.playbackTimeMs % durationMs, samples);
        if (!sample) return;

        this.ghostMesh.position.set(sample.x, sample.y, sample.z);
        this.ghostMesh.quaternion.set(sample.qx, sample.qy, sample.qz, sample.qw);
    }

    buildFallbackGhostMesh() {
        const mesh = new THREE.Mesh(this.fallbackGeometry, this.fallbackMaterial);
        mesh.name = 'race-ghost-car';
        return mesh;
    }

    disposeGhostOverrides(overrides?: THREE.Material[]) {
        const target = overrides || this.ghostMaterialOverrides;
        target.forEach((material) => material.dispose());
        if (!overrides) {
            this.ghostMaterialOverrides = [];
        }
    }

    makeGhostMaterial(material: THREE.Material) {
        const cloned = material.clone();
        if ('transparent' in cloned) cloned.transparent = true;
        if ('opacity' in cloned) cloned.opacity = GHOST_OPACITY;
        if ('depthWrite' in cloned) cloned.depthWrite = false;
        if ('colorWrite' in cloned) cloned.colorWrite = true;
        if ('fog' in cloned) cloned.fog = false;
        cloned.needsUpdate = true;
        this.ghostMaterialOverrides.push(cloned);
        return cloned;
    }

    setGhostCar(carId: string) {
        if (!this.active && !this.externalReplay) {
            return;
        }
        const previousOverrides = this.ghostMaterialOverrides;
        this.ghostMaterialOverrides = [];

        const option = carOptionsById[carId] || carOptionsById[defaultCarId];
        const preparedModel = this.getPreparedModel?.(option?.id || carId) || null;
        const gltf = !preparedModel && option
            ? this.resources.items.gltfModel[option.resourceName]
            : null;
        const scene = preparedModel || gltf?.scene;

        let nextGhost: THREE.Object3D = this.buildFallbackGhostMesh();
        if (scene) {
            const clone = cloneCarModel(scene);
            clone.name = 'race-ghost-car';

            if (!preparedModel) {
                const box = new THREE.Box3().setFromObject(clone);
                const size = new THREE.Vector3();
                box.getSize(size);
                const rawLength = Math.max(size.x, size.y, size.z);
                if (rawLength > 0 && option?.lengthMeters) {
                    clone.scale.setScalar(option.lengthMeters / rawLength);
                }
            }

            clone.traverse((child) => {
                if (!(child instanceof THREE.Mesh)) return;
                child.castShadow = false;
                child.receiveShadow = false;
                if (Array.isArray(child.material)) {
                    child.material = child.material.map((mat) =>
                        this.makeGhostMaterial(mat)
                    );
                } else if (child.material) {
                    child.material = this.makeGhostMaterial(child.material);
                }
            });
            nextGhost = clone;
        }

        const previousGhost = this.ghostMesh;
        this.root.add(nextGhost);
        nextGhost.position.copy(previousGhost.position);
        nextGhost.quaternion.copy(previousGhost.quaternion);
        this.ghostMesh = nextGhost;
        this.root.remove(previousGhost);
        this.disposeGhostOverrides(previousOverrides);
    }

    sampleAt(timeMs: number, samples: GhostSample[]) {
        if (samples.length < 2) return null;

        // First sample at or after timeMs, never the very first one.
        let low = 1;
        let high = samples.length - 1;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (samples[middle].t >= timeMs) high = middle;
            else low = middle + 1;
        }

        const a = samples[low - 1];
        const b = samples[low];
        if (a.t === b.t) return a;

        const alpha = THREE.MathUtils.clamp((timeMs - a.t) / (b.t - a.t), 0, 1);
        const q = this.startQuaternion
            .set(a.qx, a.qy, a.qz, a.qw)
            .slerp(this.endQuaternion.set(b.qx, b.qy, b.qz, b.qw), alpha);

        return {
            x: THREE.MathUtils.lerp(a.x, b.x, alpha),
            y: THREE.MathUtils.lerp(a.y, b.y, alpha),
            z: THREE.MathUtils.lerp(a.z, b.z, alpha),
            qx: q.x,
            qy: q.y,
            qz: q.z,
            qw: q.w,
        };
    }

    getBestLapTimeMs() {
        return this.externalReplay?.lapTimeMs || this.bestLapTimeMs;
    }
}
