import * as THREE from 'three';

const MIN_LAP_TIME_MS = 30_000;
const START_TRIGGER_COOLDOWN_MS = 1_500;
const PROGRESS_VALID_THRESHOLD = 0.92;
const START_LINE_PROGRESS_WINDOW = 0.03;
const LOCAL_SEARCH_RANGE = 160;

type LapUpdate = {
    progress: number;
    lapRunning: boolean;
    lapTimeMs: number;
    completedLapTimeMs?: number;
    validLap?: boolean;
};

export default class LapTimer {
    curve: THREE.CatmullRomCurve3;
    samplePoints: THREE.Vector3[];
    startPoint: THREE.Vector3;
    startNormal: THREE.Vector3;
    lapRunning: boolean;
    lapStartMs: number;
    /** Furthest net distance driven forward this lap, as a fraction of the track. */
    maxProgress: number;
    netProgress: number;
    previousProgress: number;
    previousDistance: number;
    previousClosestIndex: number;
    lastCrossTimestampMs: number;

    constructor(curve: THREE.CatmullRomCurve3, sampleCount = 2200) {
        this.curve = curve;
        this.samplePoints = [];
        for (let i = 0; i <= sampleCount; i++) {
            this.samplePoints.push(this.curve.getPointAt(i / sampleCount));
        }

        this.startPoint = this.curve.getPointAt(0);
        this.startNormal = this.curve.getTangentAt(0).normalize();

        this.lapRunning = false;
        this.lapStartMs = 0;
        this.maxProgress = 0;
        this.netProgress = 0;
        this.previousProgress = 0;
        this.previousDistance = 0;
        this.previousClosestIndex = 0;
        this.lastCrossTimestampMs = -Infinity;
    }

    reset() {
        this.lapRunning = false;
        this.lapStartMs = 0;
        this.maxProgress = 0;
        this.netProgress = 0;
        this.previousProgress = 0;
        this.previousDistance = 0;
        this.previousClosestIndex = 0;
        this.lastCrossTimestampMs = -Infinity;
    }

    startLap(nowMs: number, position: THREE.Vector3) {
        this.previousClosestIndex = this.findClosestSampleIndex(position);
        const progress = this.getProgressAt(this.previousClosestIndex);
        const signedDistance = position
            .clone()
            .sub(this.startPoint)
            .dot(this.startNormal);

        this.lapRunning = true;
        this.lapStartMs = nowMs;
        this.restartProgress(progress);
        this.previousDistance = signedDistance;
        this.lastCrossTimestampMs = nowMs;

        return {
            progress,
            lapRunning: this.lapRunning,
            lapTimeMs: 0,
        };
    }

    restartProgress(progress: number) {
        this.maxProgress = 0;
        this.netProgress = 0;
        this.previousProgress = progress;
    }

    /** The first and last samples are the same point on the closed curve. */
    getProgressAt(sampleIndex: number) {
        const segments = Math.max(1, this.samplePoints.length - 1);
        return (sampleIndex % segments) / segments;
    }

    /** Counts reversing against the lap, and ignores jumps no car can drive. */
    advanceProgress(progress: number) {
        let step = progress - this.previousProgress;
        if (step > 0.5) step -= 1;
        else if (step < -0.5) step += 1;
        this.previousProgress = progress;

        if (Math.abs(step) > LOCAL_SEARCH_RANGE / this.samplePoints.length) return;
        this.netProgress += step;
        this.maxProgress = Math.max(this.maxProgress, this.netProgress);
    }

    findClosestSampleIndex(position: THREE.Vector3) {
        let bestDistanceSq = Number.POSITIVE_INFINITY;
        let bestIndex = 0;
        for (let i = 0; i < this.samplePoints.length; i++) {
            const distanceSq = position.distanceToSquared(this.samplePoints[i]);
            if (distanceSq < bestDistanceSq) {
                bestDistanceSq = distanceSq;
                bestIndex = i;
            }
        }
        return bestIndex;
    }

    getClosestSampleIndex(position: THREE.Vector3) {
        let bestDistanceSq = Number.POSITIVE_INFINITY;
        let bestIndex = this.previousClosestIndex;
        const count = this.samplePoints.length;

        // Search near prior sample first to avoid full scans every frame.
        for (let offset = -LOCAL_SEARCH_RANGE; offset <= LOCAL_SEARCH_RANGE; offset++) {
            const candidateIndex =
                (this.previousClosestIndex + offset + count) % count;
            const distanceSq = position.distanceToSquared(
                this.samplePoints[candidateIndex]
            );
            if (distanceSq < bestDistanceSq) {
                bestDistanceSq = distanceSq;
                bestIndex = candidateIndex;
            }
        }

        // Recover if we teleported too far away.
        if (bestDistanceSq > 1200 * 1200) {
            bestIndex = this.findClosestSampleIndex(position);
        }

        this.previousClosestIndex = bestIndex;
        return bestIndex;
    }

    update(
        nowMs: number,
        position: THREE.Vector3,
        speedMps: number,
        forward: THREE.Vector3
    ): LapUpdate {
        const closestIndex = this.getClosestSampleIndex(position);
        const progress = this.getProgressAt(closestIndex);

        if (this.lapRunning) {
            this.advanceProgress(progress);
        }

        const signedDistance = position
            .clone()
            .sub(this.startPoint)
            .dot(this.startNormal);
        const nearStartLine =
            progress <= START_LINE_PROGRESS_WINDOW ||
            progress >= 1 - START_LINE_PROGRESS_WINDOW;
        const crossedForward =
            nearStartLine &&
            this.previousDistance < 0 &&
            signedDistance >= 0 &&
            speedMps > 5 &&
            forward.dot(this.startNormal) > 0.25;

        this.previousDistance = signedDistance;

        if (
            crossedForward &&
            nowMs - this.lastCrossTimestampMs > START_TRIGGER_COOLDOWN_MS
        ) {
            this.lastCrossTimestampMs = nowMs;

            if (!this.lapRunning) {
                this.lapRunning = true;
                this.lapStartMs = nowMs;
                this.restartProgress(progress);
                return {
                    progress,
                    lapRunning: true,
                    lapTimeMs: 0,
                };
            }

            const lapTimeMs = nowMs - this.lapStartMs;
            const isValidLap =
                lapTimeMs >= MIN_LAP_TIME_MS &&
                this.maxProgress >= PROGRESS_VALID_THRESHOLD;

            this.lapStartMs = nowMs;
            this.restartProgress(progress);

            return {
                progress,
                lapRunning: true,
                lapTimeMs: 0,
                completedLapTimeMs: lapTimeMs,
                validLap: isValidLap,
            };
        }

        return {
            progress,
            lapRunning: this.lapRunning,
            lapTimeMs: this.lapRunning ? nowMs - this.lapStartMs : 0,
        };
    }
}
