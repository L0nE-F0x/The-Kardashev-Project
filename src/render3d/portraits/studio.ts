/**
 * The photo studio: one small WebGPURenderer of its own (with automatic WebGL2 fallback; the only context the
 * portraits add to the game's), initialized asynchronously via `initStudio()`. Once ready, a shot goes in and a
 * picture comes out as a data URL synchronously: the interface puts it straight into an `<img>` while a panel renders.
 * Where there is no DOM or no GPU (Node, tests) `shoot` returns ''.
 *
 * The light is the game's: a soft warm key from the upper left with a soft shadow, a cool rim from behind on the
 * right, sky and bounce fill. The camera is a long lens, level with the chin.
 *
 * The scene renders at twice the size into a 480×480 linear HDR `HalfFloatType` target, then a TSL develop pass
 * (2×2 box filter, Khronos PBR Neutral tone curve, sRGB transfer) writes straight onto the 240×240 non-MSAA studio
 * canvas (`antialias: false`), and `canvas.toDataURL(...)` reads the finished picture synchronously without async
 * readback or WebGPU/WebGL2 Y-flip divergence.
 */
import * as THREE from 'three/webgpu';
import { Fn, float, neutralToneMapping, screenUV, sRGBTransferOETF, texture, vec2, vec4 } from 'three/tsl';
import { softwareGpu } from '../quality';
import type { Shot } from './parts';

/** The picture's size in pixels (shown at 40–120 CSS px, so twice the largest at 1×). */
export const PORTRAIT_PX = 240;
/**
 * How the picture is packed into its URL. JPEG at high quality: a 240 px PNG takes Chrome about 9 ms to encode, the
 * JPEG under 3, and at the sizes the interface shows them the two cannot be told apart.
 */
const FORMAT = 'image/jpeg';
const QUALITY = 0.95;
/** The scene is rendered this many times larger and filtered down (the antialiasing). */
const SUPER = 2;

/** The frame at the bust's depth: this many head-radii tall, centred a little under the head's middle. */
export const FRAME = { height: 3.4, centreY: -0.2 };

interface GpuAdapterLike {
  isFallbackAdapter?: boolean;
  info?: { isFallbackAdapter?: boolean };
}
interface GpuLike {
  requestAdapter(options?: { powerPreference?: 'high-performance' | 'low-power' }): Promise<GpuAdapterLike | null>;
}

interface Studio {
  renderer: THREE.WebGPURenderer;
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The scene as lit: linear, HDR, at SUPER × the size. */
  raw: THREE.RenderTarget;
  /** Fullscreen TSL develop pass straight onto the 240×240 non-MSAA canvas. */
  develop: THREE.QuadMesh;
  onRestored: () => void;
  lost: boolean;
}

let studio: Studio | null | undefined;
let initPromise: Promise<boolean> | null = null;
let generation = 0;

function probeWebGLRenderer(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

/**
 * If WebGPU only exposes a software fallback adapter (e.g. SwiftShader Dawn) while WebGL2 runs on hardware,
 * force WebGL2 so portraits don't get trapped on software WebGPU.
 */
async function shouldForceWebGL(): Promise<boolean> {
  const gpu = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: GpuLike }).gpu : undefined;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return false;
    const fallback = adapter.isFallbackAdapter === true || adapter.info?.isFallbackAdapter === true;
    if (!fallback) return false;
    const glName = probeWebGLRenderer();
    return !!glName && !softwareGpu(glName);
  } catch {
    return false;
  }
}

/**
 * Initialize the portrait studio once (idempotent). Resolves to `true` when ready to photograph busts,
 * or `false` in Node / when neither WebGPU nor WebGL2 is available.
 */
export function initStudio(): Promise<boolean> {
  if (studio !== undefined) return Promise.resolve(studio !== null);
  if (initPromise) return initPromise;
  if (typeof document === 'undefined') {
    studio = null;
    return Promise.resolve(false);
  }

  const gen = generation;
  initPromise = (async () => {
    let renderer: THREE.WebGPURenderer | null = null;
    let raw: THREE.RenderTarget | null = null;
    let developMat: THREE.NodeMaterial | null = null;
    try {
      const forceWebGL = await shouldForceWebGL();
      if (gen !== generation) return false;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PORTRAIT_PX;
      renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        forceWebGL,
      });
      await renderer.init();
      if (gen !== generation) {
        renderer.dispose();
        return false;
      }
      renderer.setPixelRatio(1);
      renderer.setSize(PORTRAIT_PX, PORTRAIT_PX, false);
      // The develop pass performs Khronos PBR Neutral tone mapping and sRGB transfer explicitly, so keep the
      // renderer in linear working space to write straight to the non-MSAA canvas without double encoding.
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.setClearColor(0x000000, 1);

      const big = PORTRAIT_PX * SUPER;
      raw = new THREE.RenderTarget(big, big, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
      });

      const texel = 1 / big;
      const half = (SUPER - 1) / 2;
      const exposure = 1.1 / (SUPER * SUPER);
      const rawTex = raw.texture;
      const developFn = Fn(() => {
        const base = screenUV;
        const taps = [];
        for (let j = 0; j < SUPER; j++) {
          for (let i = 0; i < SUPER; i++) {
            const off = vec2((i - half) * texel, (j - half) * texel);
            taps.push(texture(rawTex, base.add(off)).rgb);
          }
        }
        const sum = taps.reduce((a, b) => a.add(b));
        const mapped = (neutralToneMapping(sum.max(0), float(exposure)) as THREE.Node<'vec3'>).clamp(0, 1);
        const srgb = sRGBTransferOETF(mapped) as THREE.Node<'vec3'>;
        return vec4(srgb, 1.0);
      });
      developMat = new THREE.NodeMaterial();
      developMat.fragmentNode = developFn();
      developMat.depthTest = false;
      developMat.depthWrite = false;
      developMat.fog = false;
      developMat.toneMapped = false;
      const develop = new THREE.QuadMesh(developMat);

      const scene = new THREE.Scene();
      const fov = 17;
      const dist = FRAME.height / 2 / Math.tan((fov * Math.PI) / 360);
      const camera = new THREE.PerspectiveCamera(fov, 1, dist - 6, dist + 14);
      camera.position.set(0, FRAME.centreY, dist);
      camera.lookAt(0, FRAME.centreY, 0);

      // sky above, a warm bounce from below
      scene.add(new THREE.HemisphereLight(0xe6edff, 0x8a6f60, 1.9));
      // the key: warm, from the upper left, the only light that casts a shadow
      const key = new THREE.DirectionalLight(0xfff0dc, 2.1);
      key.position.set(-4.2, 5.2, 6.4);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      const sc = key.shadow.camera;
      sc.left = sc.bottom = -3.2;
      sc.right = sc.top = 3.2;
      sc.near = 1;
      sc.far = 22;
      key.shadow.bias = -0.0015;
      key.shadow.normalBias = 0.035;
      key.shadow.radius = 5;
      key.shadow.intensity = 0.7;
      scene.add(key);
      // the rim: cool, from behind on the right, drawing the far edge of the head and shoulder
      const rim = new THREE.DirectionalLight(0xb4dcff, 3.2);
      rim.position.set(4.6, 2.6, -5);
      scene.add(rim);
      // a little fill from the front right so the shadow side keeps its colour
      const fill = new THREE.DirectionalLight(0xcfd8ff, 0.8);
      fill.position.set(4, 0.5, 6);
      scene.add(fill);

      const onRestored = () => {
        s.lost = false;
      };
      const s: Studio = { renderer, canvas, scene, camera, raw, develop, onRestored, lost: false };
      renderer.onDeviceLost = () => {
        s.lost = true;
      };
      canvas.addEventListener('webglcontextrestored', onRestored);
      studio = s;
      return true;
    } catch {
      developMat?.dispose();
      raw?.dispose();
      try {
        renderer?.dispose();
      } catch {
        // ignore cleanup failure if init aborted early
      }
      studio = null;
      return false;
    }
  })();

  return initPromise;
}

/**
 * Photograph a shot: a JPEG data URL, or '' when the studio is not ready or its device is lost (the caller should
 * not cache '').
 */
export function shoot(make: () => Shot): string {
  const s = studio;
  if (!s || s.lost) return '';
  const gl = (s.renderer.backend as { gl?: WebGL2RenderingContext }).gl;
  if (gl?.isContextLost()) {
    s.lost = true;
    return '';
  }
  const shot = make();
  s.scene.add(shot.root);
  try {
    const r = s.renderer;
    r.setRenderTarget(s.raw);
    r.clear();
    r.render(s.scene, s.camera);
    r.setRenderTarget(null);
    s.develop.render(r);
    return s.canvas.toDataURL(FORMAT, QUALITY);
  } catch {
    return '';
  } finally {
    s.scene.remove(shot.root);
  }
}

/** Whether the studio has finished initializing and its GPU device is live. */
export function studioReady(): boolean {
  return !!studio && !studio.lost;
}

/** Release the studio renderer and render target cleanly (allows `initStudio()` to re-open later). */
export function disposeStudio(): void {
  generation++;
  const s = studio;
  studio = undefined;
  initPromise = null;
  if (!s) return;
  s.canvas.removeEventListener('webglcontextrestored', s.onRestored);
  s.renderer.onDeviceLost = () => {};
  s.raw.dispose();
  // QuadMesh shares a module-level geometry singleton in Three.js; only dispose our material.
  (s.develop.material as THREE.Material).dispose();
  s.renderer.dispose();
}
