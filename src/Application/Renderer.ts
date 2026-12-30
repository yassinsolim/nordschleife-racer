import * as THREE from 'three';
import Application from './Application';
import Sizes from './Utils/Sizes';
import Camera from './Camera/Camera';
import UIEventBus from './UI/EventBus';
import Time from './Utils/Time';
import AdaptiveResolution from './Utils/AdaptiveResolution';
import { isLowPowerDevice, isMobileDevice } from './Utils/Device';
import FrameStats from './Utils/FrameStats';
import { calibrate, classifyGpu, machineHints, readRenderer } from './Utils/gpuClass';

type RenderMode = 'auto' | 'quality' | 'performance';

const MIN_PIXEL_RATIO = 0.5;
// once auto has to render below one pixel per css pixel, the extras (heavy
// drift smoke) switch off too
const EFFECTS_MIN_PIXEL_RATIO = 1;
// performance mode renders no more pixels than 720p, the browser scales it up
export const PERFORMANCE_PIXELS = 1280 * 720;
const HOME_CALIBRATION_MS = 6000;

export default class Renderer {
    application: Application;
    sizes: Sizes;
    scene: THREE.Scene;
    time: Time;
    camera: Camera;
    instance: THREE.WebGLRenderer;
    raiseExposure: boolean;
    renderMode: RenderMode;
    adaptive: AdaptiveResolution;
    frameStats: FrameStats;
    lastFrameAt: number;
    effectsLow: boolean;
    raceActive: boolean;
    lowPowerDevice: boolean;
    mobileDevice: boolean;
    contextLost: boolean;
    contextLostOverlay: HTMLDivElement | null;
    debugEnabled: boolean;
    sceneRender: ((deltaSeconds: number) => void) | null;
    sceneResize: (() => void) | null;
    // the race preset caps auto resolution, quality mode ignores it
    sceneMaxPixelRatio: number;
    // explicit user resolution scale override from Graphics settings (null = Auto/preset)
    manualResolutionScale: number | null = null;
    private resolutionHolds = 0;
    // what the race decided, for the graphics info panel
    raceGraphics: {
        tier: string;
        reason: string;
        forced: boolean;
        preset: string;
        autoStep: number;
    } | null;

    constructor() {
        this.application = new Application();
        this.time = this.application.time;
        this.sizes = this.application.sizes;
        this.scene = this.application.scene;
        this.camera = this.application.camera;
        this.mobileDevice = isMobileDevice();
        this.lowPowerDevice = isLowPowerDevice();
        this.renderMode = 'auto';
        this.adaptive = new AdaptiveResolution(
            MIN_PIXEL_RATIO,
            this.sizes.pixelRatio,
            this.lowPowerDevice ? 1 : 1.5
        );
        this.lastFrameAt = 0;
        this.effectsLow = false;
        this.raceActive = false;
        this.contextLost = false;
        this.contextLostOverlay = null;
        this.sceneRender = null;
        this.sceneResize = null;
        this.sceneMaxPixelRatio = Infinity;
        this.raceGraphics = null;
        this.debugEnabled = new URLSearchParams(window.location.search).has(
            'debugGame'
        );

        this.setInstance();
        this.frameStats = new FrameStats(this.instance.getContext());
        // the homepage's first seconds tell auto how fast this machine is,
        // before the race world is built
        UIEventBus.on('loadingScreenDone', () =>
            this.frameStats.watchHome(HOME_CALIBRATION_MS)
        );
        this.setupQualityListeners();
        UIEventBus.on('graphics:requestInfo', () =>
            UIEventBus.dispatch('graphics:info', this.graphicsInfo())
        );
    }

    // everything that says why this machine renders the way it does, for the
    // graphics info panel and its copy button
    graphicsInfo() {
        const gl = this.instance.getContext();
        const { renderer, vendor } = readRenderer(gl);
        const nav = navigator as Navigator & { deviceMemory?: number };
        const home = this.frameStats.home;
        const detected = calibrate(
            classifyGpu({
                renderer,
                vendor,
                ...machineHints(),
                mobile: this.mobileDevice,
            }),
            { homeP50: home.percentile(0.5), homeFrames: home.count }
        );
        const stats = this.frameStats.summary(120);
        const round = (value: number | null) =>
            value === null ? null : Math.round(value * 10) / 10;
        return {
            renderer,
            vendor,
            kind: detected.kind,
            detectedTier: detected.tier,
            reason: detected.reason,
            homeP50: home.count ? round(home.percentile(0.5)) : null,
            race: this.raceGraphics,
            mode: this.renderMode,
            renderScale: Math.round(this.getPixelRatio() * 1000) / 1000,
            buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
            viewport: `${this.sizes.width}x${this.sizes.height}`,
            devicePixelRatio: window.devicePixelRatio,
            cores: nav.hardwareConcurrency || null,
            memoryGb: nav.deviceMemory ?? null,
            frameP50: round(stats.frameP50),
            frameP95: round(stats.frameP95),
            frameP99: round(stats.frameP99),
            cpuP50: round(stats.cpuP50),
            gpuP50: round(stats.gpuP50),
            gpuTimer: this.frameStats.hasGpuTimer,
            bound: stats.bound,
            drawCalls: this.instance.info.render.calls,
            userAgent: navigator.userAgent,
        };
    }

    setInstance() {
        this.instance = new THREE.WebGLRenderer({
            antialias: !this.lowPowerDevice && !this.mobileDevice,
            alpha: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false,
        });
        this.instance.outputColorSpace = THREE.SRGBColorSpace;
        this.instance.setSize(this.sizes.width, this.sizes.height);
        this.instance.setPixelRatio(this.getPixelRatio());
        this.instance.setClearColor(0x000000, 0.0);
        // only race mode has shadow casting lights. on from the start so
        // entering a race doesn't flip it and recompile every material
        this.instance.shadowMap.enabled = true;
        this.instance.shadowMap.type = THREE.PCFShadowMap;

        // Style
        this.instance.domElement.style.position = 'absolute';
        this.instance.domElement.style.zIndex = '1';
        this.instance.domElement.style.top = '0px';

        document.querySelector('#webgl')?.appendChild(this.instance.domElement);
        this.setupContextLossHandlers(this.instance.domElement);

        this.applyEffects();
    }

    setupQualityListeners() {
        UIEventBus.on(
            'race:qualityChange',
            (state: { mode?: RenderMode } | undefined) => {
                const mode =
                    state?.mode === 'quality' || state?.mode === 'performance'
                        ? state.mode
                        : 'auto';
                if (this.renderMode === mode) {
                    UIEventBus.dispatch('render:resolution', {
                        mode,
                        ratio: this.getPixelRatio(),
                    });
                    return;
                }
                this.renderMode = mode;
                this.adaptive.reset();
                this.applyPixelRatio();
            }
        );
        UIEventBus.on(
            'race:resolutionScale',
            (state: { scale?: number | null } | undefined) => {
                const raw = state?.scale;
                this.manualResolutionScale =
                    typeof raw === 'number' && Number.isFinite(raw)
                        ? Math.min(2, Math.max(0.5, raw))
                        : null;
                this.adaptive.reset();
                this.applyPixelRatio();
            }
        );
        // switching scenes spikes frame times, which isn't the steady load
        // the resolution should follow
        UIEventBus.on('carChange', () => this.adaptive.reset());
        UIEventBus.on(
            'raceMode:changed',
            (state: { active?: boolean } | undefined) => {
                const active = Boolean(state?.active);
                if (active === this.raceActive) return;
                this.raceActive = active;
                this.adaptive.reset();
            }
        );
    }

    getPixelRatio() {
        if (this.manualResolutionScale !== null) {
            return Math.max(
                MIN_PIXEL_RATIO,
                Math.min(2, this.sizes.pixelRatio * this.manualResolutionScale)
            );
        }
        if (this.renderMode === 'quality') return this.sizes.pixelRatio;
        if (this.renderMode === 'performance') {
            const budget = Math.sqrt(
                PERFORMANCE_PIXELS /
                    Math.max(1, this.sizes.width * this.sizes.height)
            );
            return Math.max(
                MIN_PIXEL_RATIO,
                Math.min(
                    this.sizes.pixelRatio,
                    1,
                    budget,
                    this.sceneRender ? this.sceneMaxPixelRatio : Infinity
                )
            );
        }
        return this.adaptive.ratio;
    }

    applyPixelRatio() {
        const ratio = this.getPixelRatio();
        // resizing the canvas clears it, even to the same size, and between
        // frames that shows as a blank frame
        if (ratio !== this.instance.getPixelRatio()) {
            this.instance.setPixelRatio(ratio);
        }
        this.sceneResize?.();
        this.applyEffects();
        UIEventBus.dispatch('render:resolution', {
            mode: this.renderMode,
            ratio,
        });
    }

    applyEffects() {
        const low =
            this.renderMode === 'performance' ||
            (this.renderMode === 'auto' &&
                this.adaptive.ratio < EFFECTS_MIN_PIXEL_RATIO - 1e-6);
        if (low === this.effectsLow) return;
        this.effectsLow = low;
        UIEventBus.dispatch('render:effects', { low });
    }

    // race mode draws the scene through its own post chain
    setSceneRenderer(
        render: ((deltaSeconds: number) => void) | null,
        resize: (() => void) | null,
        maxPixelRatio = Infinity
    ) {
        this.sceneRender = render;
        this.sceneResize = resize;
        this.sceneMaxPixelRatio = maxPixelRatio;
        this.adaptive.setBounds(MIN_PIXEL_RATIO, this.getMaxPixelRatio());
        // back in the showroom, start from full resolution again like on load
        if (!render) this.adaptive.ratio = this.adaptive.max;
        this.adaptive.reset();
        this.applyPixelRatio();
    }

    setSceneMaxPixelRatio(maxPixelRatio: number) {
        if (maxPixelRatio === this.sceneMaxPixelRatio) return;
        this.sceneMaxPixelRatio = maxPixelRatio;
        this.adaptive.setBounds(MIN_PIXEL_RATIO, this.getMaxPixelRatio());
        this.applyPixelRatio();
    }

    setupContextLossHandlers(canvas: HTMLCanvasElement) {
        canvas.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            this.contextLost = true;
            this.showContextLostOverlay();
            UIEventBus.dispatch('graphics:contextLost', {});
        });

        canvas.addEventListener('webglcontextrestored', () => {
            this.contextLost = false;
            this.hideContextLostOverlay();
            this.resize();
            UIEventBus.dispatch('graphics:contextRestored', {});
        });
    }

    showContextLostOverlay() {
        if (this.contextLostOverlay) return;
        const overlay = document.createElement('div');
        overlay.className = 'graphics-context-lost';
        overlay.textContent = 'Graphics context lost. Reload game.';
        overlay.setAttribute('role', 'alert');
        document.body.appendChild(overlay);
        this.contextLostOverlay = overlay;
    }

    hideContextLostOverlay() {
        this.contextLostOverlay?.remove();
        this.contextLostOverlay = null;
    }

    // time frames here instead of time.delta, which is clamped at 50ms
    updateResolution() {
        const now = performance.now();
        const interval = this.lastFrameAt ? now - this.lastFrameAt : 0;
        this.lastFrameAt = now;
        if (this.renderMode !== 'auto' || this.manualResolutionScale !== null || !interval) return;
        if (this.resolutionHolds) {
            this.adaptive.discard(now);
            return;
        }
        const ratio = this.adaptive.frame(interval, now);
        if (ratio === null) return;
        this.applyPixelRatio();
        if (this.debugEnabled) {
            console.info('[game-debug] resolution', {
                ratio,
                fps: Math.round(this.adaptive.fps * 10) / 10,
            });
        }
    }

    // work spread over frames on purpose (the race world building on hover)
    // slows them, which isn't load the resolution should drop for. a drop
    // resizes the canvas, and that alone stalls a frame on the gpu
    holdResolution<T>(work: Promise<T>): Promise<T> {
        this.resolutionHolds++;
        const release = () => {
            this.resolutionHolds--;
            this.adaptive.discard(performance.now());
        };
        return work.then(
            (value) => {
                release();
                return value;
            },
            (error) => {
                release();
                throw error;
            }
        );
    }

    getMaxPixelRatio() {
        return this.sceneRender
            ? Math.min(this.sizes.pixelRatio, this.sceneMaxPixelRatio)
            : this.sizes.pixelRatio;
    }

    resize() {
        this.adaptive.setBounds(MIN_PIXEL_RATIO, this.getMaxPixelRatio());
        this.adaptive.reset();
        this.instance.setSize(this.sizes.width, this.sizes.height);
        this.applyPixelRatio();
    }

    update() {
        if (this.contextLost) return;
        this.updateResolution();
        this.application.camera.instance.updateProjectionMatrix();

        this.frameStats.beginGpu();
        if (this.sceneRender) {
            this.sceneRender(this.time.delta / 1000);
        } else {
            this.instance.render(this.scene, this.camera.instance);
        }
        this.frameStats.endGpu();

        if (this.debugEnabled && this.time.elapsed % 1000 < this.time.delta) {
            const fps = Math.round(1000 / Math.max(1, this.time.delta));
            console.info('[game-debug] renderer', {
                fps,
                frameMs: Math.round(this.time.delta * 10) / 10,
                drawCalls: this.instance.info.render.calls,
                geometries: this.instance.info.memory.geometries,
                textures: this.instance.info.memory.textures,
                pixelRatio: this.instance.getPixelRatio(),
                renderMode: this.renderMode,
                measuredFps: Math.round(this.adaptive.fps * 10) / 10,
            });
        }
    }
}
