/**
 * The detail level (Settings → Display → 3D detail). Scenes read it when they're built
 * (shadow map size, plant density); the stage applies the resolution cap and ambient occlusion
 * at once.
 */
import { kitDetail } from './kit';

export type QualityLevel = 'high' | 'medium' | 'low';

export interface Quality {
  level: QualityLevel;
  shadowSize: number;
  ao: boolean;
  /** Highest device pixel ratio rendered at. */
  pixelRatio: number;
  /** MSAA samples on the main render target. */
  samples: number;
  /** Plants and scatter on the land, 0..1. */
  plants: number;
  bloom: boolean;
  /**
   * Let the stage lower (and raise again) the 3D resolution while the GPU can't keep up (the 'auto' setting; a
   * level the player picks holds still).
   */
  adaptive: boolean;
}

// Measured on an Intel Raptor Lake iGPU (on battery) at ~1.1 MP: the scene ~18 ms, ambient occlusion +24 ms at full
// resolution, 4× MSAA +11 ms, bloom +3.5 ms, shadows ~5 ms. So: AO only on high (at half resolution, see post.ts),
// MSAA only on high, FXAA below it.
const PRESETS: Record<QualityLevel, Omit<Quality, 'adaptive'>> = {
  high: { level: 'high', shadowSize: 4096, ao: true, pixelRatio: 2, samples: 4, plants: 1, bloom: true },
  medium: { level: 'medium', shadowSize: 2048, ao: false, pixelRatio: 1.5, samples: 0, plants: 0.7, bloom: true },
  low: { level: 'low', shadowSize: 1024, ao: false, pixelRatio: 1, samples: 0, plants: 0.4, bloom: false },
};

export const quality: Quality = { ...PRESETS.high, adaptive: false };

let cachedWebglName: string | undefined;
let cachedWebglAvailable: boolean | undefined;

/**
 * The GPU's name from WebGL2's debug extension (Chromium/Electron reports the real adapter model name
 * across OSes even under `--use-angle=vulkan`, whereas WebGPU `GPUAdapterInfo.description` is redacted).
 */
export function gpuName(): string {
  if (cachedWebglName !== undefined) return cachedWebglName;
  if (typeof document === 'undefined') return '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    cachedWebglAvailable = !!gl;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    cachedWebglName = name;
    return name;
  } catch {
    cachedWebglAvailable = false;
    return '';
  }
}

/** CPU/software fallback renderers (missing GPU driver or VM): step straight to Low so the game stays playable. */
export const softwareGpu = (name: string) => /swiftshader|llvmpipe|softpipe|lavapipe|microsoft basic render/i.test(name);

/**
 * A discrete or high-tier modern GPU by its WebGL/ANGLE renderer string:
 * - NVIDIA (RTX, GTX, GeForce, Quadro)
 * - AMD Radeon RX / Pro / AI PRO / VII / modern RDNA3+ 780M/880M/890M/8050S/8060S
 * - Intel Arc A/B/C-series and Lunar Lake Arc 130V/140V
 * - Apple Silicon (M1 Pro/Max/Ultra and all M2/M3/M4+)
 */
export const strongGpu = (name: string) =>
  !softwareGpu(name) &&
  /nvidia|geforce|quadro|rtx|radeon(\(tm\))?\s*(rx|pro|ai\s*pro|vii|[789]\d0m|80[56]0s)|\barc(\(tm\))?\s+([abce]\d{3}|\d{3}v)|apple\s+m([2-9]|\d\d)|apple\s+m1\s+(pro|max|ultra)/i.test(name);

export interface GpuProbeInfo {
  /** Whether `navigator.gpu.requestAdapter()` returned an adapter. */
  webgpuAvailable: boolean;
  /** Whether the WebGPU adapter is a CPU/software fallback (e.g. SwiftShader). */
  webgpuFallback: boolean;
  /**
   * Whether a minimal 4×4 WebGPU `<canvas>` clear-red pass presented visibly to the 2D compositor.
   * `true` when verified (or when WebGPU was not probed / no DOM 2D canvas exists); `false` when a
   * hardware WebGPU adapter's canvas composites as transparent `[0, 0, 0, 0]` (e.g. Linux NVIDIA
   * headless Vulkan Dawn↔Skia `VulkanImageBacking` interop bug) or fails device/context setup.
   */
  canvasPresentOk: boolean;
  /** Unmasked WebGL2 renderer string (empty in Node/headless without WebGL). */
  webglName: string;
  /** Whether WebGL2 reports a software renderer. */
  webglSoftware: boolean;
  /**
   * True when `WebGPURenderer` should force WebGL2 (`forceWebGL: true`):
   * - WebGPU only exposed a software fallback adapter while hardware WebGL2 is available, or
   * - WebGPU canvas compositing failed (`canvasPresentOk === false`) while WebGL2 is available.
   */
  preferForceWebGL: boolean;
}

let gpuProbePromise: Promise<GpuProbeInfo> | null = null;
let cachedProbe: GpuProbeInfo | null = null;

/**
 * Fast 4×4 WebGPU `<canvas>` present probe: clears a detached WebGPU canvas to opaque red `(1, 0, 0, 1)`,
 * waits for GPU completion, and composites it onto a 4×4 2D canvas via `drawImage`.
 *
 * Detects drivers where WebGPU offscreen work succeeds while onscreen `<canvas>` compositing silently
 * returns transparent `[0, 0, 0, 0]` (e.g. Linux NVIDIA 615.x headless Vulkan Dawn↔Skia interop bug).
 */
async function probeWebGPUCanvasPresent(adapter: GPUAdapter): Promise<boolean> {
  if (typeof document === 'undefined') return true;
  let device: GPUDevice | null = null;
  let ctx: GPUCanvasContext | null = null;
  try {
    const c2d = document.createElement('canvas');
    c2d.width = 4;
    c2d.height = 4;
    const ctx2d = c2d.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) return true;

    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    ctx = c.getContext('webgpu') as unknown as GPUCanvasContext | null;
    if (!ctx) return false;

    device = await adapter.requestDevice();
    if (!device) return false;

    const format: GPUTextureFormat =
      typeof navigator.gpu?.getPreferredCanvasFormat === 'function'
        ? navigator.gpu.getPreferredCanvasFormat()
        : 'bgra8unorm';
    ctx.configure({ device, format, alphaMode: 'premultiplied' });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: ctx.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 1, g: 0, b: 0, a: 1 },
        },
      ],
    });
    pass.end();
    device.queue.submit([encoder.finish()]);
    if (typeof device.queue.onSubmittedWorkDone === 'function') {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = await Promise.race([
        device.queue.onSubmittedWorkDone().then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), 1500);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
      if (!done) return false;
    }

    ctx2d.clearRect(0, 0, 4, 4);
    ctx2d.drawImage(c, 0, 0);
    const { data } = ctx2d.getImageData(0, 0, 1, 1);
    return data[0] > 200 && data[3] > 200;
  } catch {
    return false;
  } finally {
    try {
      ctx?.unconfigure();
    } catch {
      // ignore cleanup error
    }
    try {
      device?.destroy();
    } catch {
      // ignore cleanup error
    }
  }
}

/** Reset cached GPU probe results (intended for unit tests). */
export function resetGpuProbeCache(): void {
  cachedWebglName = undefined;
  cachedWebglAvailable = undefined;
  gpuProbePromise = null;
  cachedProbe = null;
}

/**
 * Probe WebGPU adapter availability, fallback status, and onscreen `<canvas>` compositing alongside
 * the WebGL2 renderer name. Cached after the first call so `main.ts`, `Stage3D`, `portraits/studio.ts`,
 * and `landing/globe3d.ts` all share one probe.
 */
export function probeGpuInfo(): Promise<GpuProbeInfo> {
  if (gpuProbePromise) return gpuProbePromise;
  gpuProbePromise = (async (): Promise<GpuProbeInfo> => {
    const webglName = gpuName();
    const webglAvailable = cachedWebglAvailable === true;
    const webglSoftware = softwareGpu(webglName);
    let webgpuAvailable = false;
    let webgpuFallback = false;
    let canvasPresentOk = true;

    if (typeof navigator !== 'undefined' && navigator.gpu) {
      try {
        // Retry once with `featureLevel: 'compatibility'` (matching Three.js `WebGPUBackend.init()`):
        // handles both compatibility-only adapters and Linux Vulkan cold-start where Chromium's first
        // `requestAdapter()` returns `null` while the GPU process finishes recovery, yet the immediate
        // follow-up inside `WebGPUBackend.init()` succeeds.
        const adapter =
          (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })) ??
          (await navigator.gpu.requestAdapter({
            powerPreference: 'high-performance',
            featureLevel: 'compatibility',
          } as GPURequestAdapterOptions));
        if (adapter) {
          webgpuAvailable = true;
          const info = adapter.info ?? (await adapter.requestAdapterInfo?.().catch(() => undefined));
          webgpuFallback =
            adapter.isFallbackAdapter === true ||
            info?.isFallbackAdapter === true ||
            softwareGpu(info?.description ?? '') ||
            softwareGpu(info?.device ?? '');
          if (!webgpuFallback && typeof document !== 'undefined') {
            canvasPresentOk = await probeWebGPUCanvasPresent(adapter);
          }
        }
      } catch {
        webgpuAvailable = false;
      }
    }

    const preferForceWebGL =
      webgpuAvailable &&
      ((webgpuFallback && webglName !== '' && !webglSoftware) || (!canvasPresentOk && webglAvailable));
    cachedProbe = { webgpuAvailable, webgpuFallback, canvasPresentOk, webglName, webglSoftware, preferForceWebGL };
    return cachedProbe;
  })();
  return gpuProbePromise;
}

let onStrongGpu = false;
/** The app was started on the stronger graphics card (Settings → Display → Graphics card): Auto then means High. */
export function setOnStrongGpu(v: boolean) {
  onStrongGpu = v;
}

/**
 * The level for a setting: 'auto' picks High on discrete / strong modern GPUs, Low on software fallbacks, and Medium
 * otherwise (older integrated GPUs, Steam Deck handheld APU for battery life), with adaptive resolution on top.
 */
export function resolveQuality(setting: 'auto' | QualityLevel | undefined): QualityLevel {
  if (setting && setting !== 'auto') return setting;
  const name = gpuName();
  if (softwareGpu(name) || (cachedProbe?.webgpuFallback && !cachedProbe.preferForceWebGL && !name)) return 'low';
  return onStrongGpu || strongGpu(name) ? 'high' : 'medium';
}

export function setQuality(level: QualityLevel, adaptive = false) {
  Object.assign(quality, PRESETS[level], { adaptive });
  kitDetail.bevelSeg = level === 'high' ? 2 : 1;
}
