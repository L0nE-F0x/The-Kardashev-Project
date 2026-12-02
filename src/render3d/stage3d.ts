/**
 * The stage: one WebGPU/WebGL2 canvas behind the DOM UI, the current scene's camera and post look,
 * input handed to the scene in CSS pixels. Implements GameStage (render/stage.ts), which is all Game knows.
 */
import * as THREE from 'three/webgpu';
import type { GameScene, GameStage, PixelPointer } from '../render/stage';
import { installCampusMaterials } from './atmosphere';
import { defaultLook, Post, type Look } from './post';
import { getEra } from '../render/palette';
import { probeGpuInfo, quality } from './quality';

/** A 3D scene: a three.js scene and camera, plus what it wants from the post pipeline. */
export interface Scene3D extends GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly look: Look;
  /** Ambient occlusion pass wanted at all (built once per scene). */
  readonly wantsAO?: boolean;
}

export const isScene3D = (s: GameScene | null): s is Scene3D => !!s && 'camera' in s && 'scene' in s;

interface BackendInternals {
  hasTimestamp?: boolean;
  trackTimestamp?: boolean;
  isWebGPUBackend?: boolean;
  isWebGLBackend?: boolean;
  device?: GPUDevice;
  gl?: WebGL2RenderingContext;
}

export class Stage3D implements GameStage {
  renderer!: THREE.WebGPURenderer;
  readonly canvas: HTMLCanvasElement;
  scale = 1;
  fade = 0;
  /** True after a fatal GPU device loss event. */
  deviceLost = false;
  /** A new scene fades up from dark (1 → 0), on top of whatever fade the game asks for. */
  private arrive = 0;
  /** Frames the fade still waits for (a scene's first frames are long: its shaders compile). */
  private arriveWait = 0;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private scene: Scene3D | null = null;
  private post: Post | null = null;
  private zoom = 1;
  private width = 1;
  private height = 1;
  /** The device pixel ratio the stage was last laid out for. */
  private dpr = 1;
  private readonly blank = new THREE.Scene();
  private readonly blankCam = new THREE.PerspectiveCamera();
  /**
   * Adaptive resolution ('auto' detail): the share of the preset's pixel ratio rendered at, stepped down while frames
   * come slow and back up when there's room. The DOM UI stays crisp whatever it is.
   */
  private dyn = 1;
  private costs: number[] = [];
  private nextMeasure = 0;
  private quietUntil = 0;
  private lastStep = 0;
  private timingPending = false;
  private canTimestamp = false;
  private measureGen = 0;
  private readonly px = new Uint8Array(4);

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    host.appendChild(this.canvas);
    this.blank.background = new THREE.Color(0x0b0a12);
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    this.bindInput();
  }

  /**
   * Initialize the underlying `WebGPURenderer` (with automatic WebGL2 fallback, and forcing WebGL2
   * if WebGPU only exposes a software fallback adapter or fails the canvas present probe while
   * WebGL2 is available).
   */
  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const probe = await probeGpuInfo();
      const renderer = new THREE.WebGPURenderer({
        canvas: this.canvas,
        antialias: false,
        powerPreference: 'high-performance',
        trackTimestamp: true,
        forceWebGL: probe.preferForceWebGL,
      });
      // scenes render linear HDR into the post pipeline, which develops the picture (exposure, tone curve, grade)
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.setClearColor(0x0b0a12);
      renderer.onDeviceLost = (info) => {
        console.error('Stage3D: GPU device lost', info);
        this.deviceLost = true;
      };
      await renderer.init();
      installCampusMaterials(renderer);
      const backend = renderer.backend as unknown as BackendInternals;
      // WebGPUBackend.init() gates `trackTimestamp` on hasFeature('timestamp-query') while `hasTimestamp`
      // is hardcoded true; WebGLBackend gates `hasTimestamp` on EXT_disjoint_timer_query(_webgl2).
      this.canTimestamp = backend.trackTimestamp === true && backend.hasTimestamp === true;
      // Keep timestamp tracking off on normal frames; toggled on only for the single 0.7 s sample frame.
      backend.trackTimestamp = false;
      this.renderer = renderer;
      this.initialized = true;
      this.layout();
      if (this.scene && !this.post) {
        this.post = new Post(this.renderer, this.scene.scene, this.scene.camera, !!this.scene.wantsAO && quality.ao, quality.samples);
      }
    })();
    return this.initPromise;
  }

  /** The share of the pixel ratio the adaptive resolution renders at now (1 = the preset's own). */
  get renderScale() {
    return this.dyn;
  }

  /**
   * Adaptive resolution: every 0.7 s one frame is timed by non-blocking GPU timestamp queries (or
   * `queue.onSubmittedWorkDone` / fallback sync when timestamp queries are unavailable). Over ~22 ms
   * (under ~45 fps): a step down; when the next step up would still fit in ~15 ms, a step up (at most
   * every 12 s, so the sharpness doesn't hunt). Never under automation (QA screenshots stay sharp) or
   * just after a scene change (shader compiles).
   */
  private adapt(cost: number, now: number) {
    this.costs.push(cost);
    if (this.costs.length < 3) return;
    const med = this.costs.sort((a, b) => a - b)[1];
    this.costs = [];
    const MIN = 0.5, STEP = 0.125;
    if (med > 22 && this.dyn > MIN) {
      this.dyn = Math.max(MIN, this.dyn - (med > 45 ? STEP * 2 : STEP));
      this.lastStep = now;
      this.quietUntil = now + 800;
      this.layout();
    } else if (this.dyn < 1 && med * ((this.dyn + STEP) / this.dyn) ** 2 < 15 && now - this.lastStep > 12000) {
      this.dyn = Math.min(1, this.dyn + STEP);
      this.lastStep = now;
      this.quietUntil = now + 800;
      this.layout();
    }
  }

  private invalidateTiming() {
    this.measureGen++;
    this.timingPending = false;
  }

  /** The detail level changed: re-lay out (resolution) and rebuild the post pipeline (AO, MSAA). */
  applyQuality() {
    this.invalidateTiming();
    this.dyn = 1;
    this.quietUntil = performance.now() + 2500;
    this.costs = [];
    this.layout();
    if (this.scene && this.initialized) {
      this.post?.dispose();
      this.post = new Post(this.renderer, this.scene.scene, this.scene.camera, !!this.scene.wantsAO && quality.ao, quality.samples);
    }
  }

  setZoomBoost(z: number) {
    // sizes the interface's hairlines (--px): campuses ask for 2, the wide views for 1
    this.zoom = Math.max(1, Math.min(4, Math.round(z)));
    this.layout();
  }

  private layout() {
    const dpr = (this.dpr = window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w;
    this.height = h;
    this.scale = Math.max(Math.min(dpr, 0.6), Math.min(dpr, quality.pixelRatio) * this.dyn);
    if (this.initialized) {
      this.renderer.setPixelRatio(this.scale);
      this.renderer.setSize(w, h);
    }
    // the UI's frames are drawn in "game pixels" (--px)
    const base = Math.max(1, Math.round(Math.min(w * dpr, h * dpr) / 360));
    document.documentElement.style.setProperty('--px', `${(base * this.zoom) / dpr}px`);
    if (this.scene) {
      this.scene.camera.aspect = w / h;
      this.scene.camera.updateProjectionMatrix();
      this.scene.resize(w, h);
    }
    this.post?.resize();
  }

  setScene(scene: GameScene | null, zoomBoost?: number) {
    this.invalidateTiming();
    if (this.scene) this.scene.destroy();
    this.post?.dispose();
    this.post = null;
    this.scene = null;
    if (zoomBoost !== undefined) this.setZoomBoost(zoomBoost);
    if (scene && !isScene3D(scene)) throw new Error('Stage3D needs a 3D scene');
    this.quietUntil = performance.now() + 2500;
    this.costs = [];
    this.scene = scene;
    this.arrive = 1;
    this.arriveWait = 3;
    if (scene) {
      scene.camera.aspect = this.width / this.height;
      scene.camera.updateProjectionMatrix();
      scene.resize(this.width, this.height);
      if (this.initialized) {
        this.post = new Post(this.renderer, scene.scene, scene.camera, !!scene.wantsAO && quality.ao, quality.samples);
      }
    }
  }

  getScene(): GameScene | null {
    return this.scene;
  }

  frame(dt: number, now: number) {
    if (!this.initialized || this.deviceLost) return;
    // the window moved to a screen with another scale (or the system's scale changed): the size in CSS pixels stays
    // the same, so no resize event comes, and the 3D view went on drawing at the old resolution (blurry)
    if ((window.devicePixelRatio || 1) !== this.dpr) this.layout();
    const s = this.scene;
    if (!s || !this.post) {
      this.renderer.render(this.blank, this.blankCam);
      return;
    }
    s.update(dt, now);
    const look = s.look ?? defaultLook();
    const t = performance.now();
    const backend = this.renderer.backend as unknown as BackendInternals;
    const measure =
      quality.adaptive &&
      !navigator.webdriver &&
      !this.timingPending &&
      t >= this.nextMeasure &&
      t >= this.quietUntil &&
      document.visibilityState === 'visible';

    const useTimestamp = measure && this.canTimestamp;
    const useQueueFence = measure && !useTimestamp && backend.isWebGPUBackend === true && !!backend.device?.queue?.onSubmittedWorkDone;
    const glFallback = measure && !useTimestamp && !useQueueFence && backend.isWebGLBackend === true ? backend.gl : undefined;

    if (useTimestamp) {
      backend.trackTimestamp = true;
    } else if (glFallback && !glFallback.isContextLost()) {
      glFallback.readPixels(0, 0, 1, 1, glFallback.RGBA, glFallback.UNSIGNED_BYTE, this.px);
    }

    const t0 = performance.now();
    // the fade waits out the scene's first frames, then always moves on (a slow machine's long frames count as short
    // ones, so it takes a few more of them but never stalls)
    if (this.arriveWait > 0) this.arriveWait--;
    else if (this.arrive > 0) this.arrive = Math.max(0, this.arrive - Math.min(dt, 0.05) / 0.45);
    this.post.render(dt, quality.bloom ? look : { ...look, bloom: 0 }, Math.max(this.fade, this.arrive * this.arrive), getEra());

    if (useTimestamp) {
      this.timingPending = true;
      const gen = this.measureGen;
      // Call resolveTimestampsAsync BEFORE disabling trackTimestamp — Backend.resolveTimestampsAsync
      // checks `this.trackTimestamp` synchronously on entry before starting the async GPU readback.
      const resolvePromise = this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER);
      backend.trackTimestamp = false;
      void resolvePromise
        .then((ms) => {
          if (gen !== this.measureGen) return;
          this.timingPending = false;
          const t1 = performance.now();
          this.nextMeasure = t1 + 700;
          if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0 && ms < 5000 && t1 - t < 2000) {
            this.adapt(ms, t1);
          }
        })
        .catch(() => {
          if (gen !== this.measureGen) return;
          this.timingPending = false;
          this.nextMeasure = performance.now() + 700;
        });
    } else if (useQueueFence && backend.device) {
      this.timingPending = true;
      const gen = this.measureGen;
      void backend.device.queue
        .onSubmittedWorkDone()
        .then(() => {
          if (gen !== this.measureGen) return;
          this.timingPending = false;
          const t1 = performance.now();
          this.nextMeasure = t1 + 700;
          const cost = t1 - t0;
          if (cost > 0 && cost < 5000) this.adapt(cost, t1);
        })
        .catch(() => {
          if (gen !== this.measureGen) return;
          this.timingPending = false;
          this.nextMeasure = performance.now() + 700;
        });
    } else if (measure) {
      if (glFallback && !glFallback.isContextLost()) {
        glFallback.readPixels(0, 0, 1, 1, glFallback.RGBA, glFallback.UNSIGNED_BYTE, this.px);
      }
      const t1 = performance.now();
      this.nextMeasure = t1 + 700;
      this.adapt(t1 - t0, t1);
    }
  }

  /**
   * A PNG of the scene alone (the interface is DOM, so it isn't in the picture), drawn for the shot at up to twice
   * the screen's resolution (4K at most), then the stage goes back to its own.
   */
  capture(): string | null {
    if (!this.scene || !this.post || !this.initialized || this.deviceLost) return null;
    const was = this.renderer.getPixelRatio();
    const want = Math.min(Math.max(was, 2), 3840 / this.width, 2160 / this.height);
    try {
      if (want > was) {
        this.renderer.setPixelRatio(want);
        this.renderer.setSize(this.width, this.height);
        this.post.resize();
      }
      this.post.render(0, this.scene.look ?? defaultLook(), 0, getEra());
      return this.canvas.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      if (want > was) this.layout();
    }
  }

  private bindInput() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const toP = (e: PointerEvent): PixelPointer => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, clientX: e.clientX, clientY: e.clientY, id: e.pointerId, button: e.button, pointerType: e.pointerType };
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.scene?.pointerDown?.(toP(e));
    });
    c.addEventListener('pointermove', (e) => this.scene?.pointerMove?.(toP(e)));
    c.addEventListener('pointerup', (e) => {
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      this.scene?.pointerUp?.(toP(e));
    });
    c.addEventListener('pointercancel', (e) => {
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      this.scene?.pointerCancel?.(toP(e));
    });
    c.addEventListener('pointerleave', () => this.scene?.pointerLeave?.());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      this.scene?.wheel?.({ x: e.clientX - r.left, y: e.clientY - r.top, clientX: e.clientX, clientY: e.clientY, id: -1, button: 0, pointerType: 'mouse' }, dy);
    }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
