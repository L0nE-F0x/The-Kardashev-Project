import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { probeGpuInfo, resetGpuProbeCache } from '../src/render3d/quality';
import { defaultLook, Post } from '../src/render3d/post';

interface MockEnvOpts {
  webglName?: string | null; // null => no webgl2 context; '' => webgl2 without debug extension
  webgpuAdapter?: 'none' | 'hardware' | 'fallback';
  presentRgba?: [number, number, number, number];
  has2dContext?: boolean;
  hasWebgpuContext?: boolean;
  requestDeviceThrows?: boolean;
}

function installMockEnv(opts: MockEnvOpts) {
  const spies = {
    requestAdapter: vi.fn(),
    requestDevice: vi.fn(),
    deviceDestroy: vi.fn(),
    ctxUnconfigure: vi.fn(),
    drawImage: vi.fn(),
  };

  const rgba = opts.presentRgba ?? [255, 0, 0, 255];
  const has2d = opts.has2dContext ?? true;
  const hasWebgpuCtx = opts.hasWebgpuContext ?? true;

  const mockDevice = {
    createCommandEncoder: () => ({
      beginRenderPass: () => ({ end: () => {} }),
      finish: () => ({}),
    }),
    queue: {
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn().mockResolvedValue(undefined),
    },
    destroy: spies.deviceDestroy,
  };

  spies.requestDevice.mockImplementation(async () => {
    if (opts.requestDeviceThrows) throw new Error('device creation failed');
    return mockDevice;
  });

  const adapter =
    opts.webgpuAdapter === 'none'
      ? null
      : {
          isFallbackAdapter: opts.webgpuAdapter === 'fallback',
          info: {
            isFallbackAdapter: opts.webgpuAdapter === 'fallback',
            description: opts.webgpuAdapter === 'fallback' ? 'SwiftShader' : 'Mock GPU',
            device: '',
          },
          requestDevice: spies.requestDevice,
        };

  spies.requestAdapter.mockResolvedValue(adapter);

  const mockDocument = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return {};
      return {
        width: 0,
        height: 0,
        getContext: (kind: string) => {
          if (kind === 'webgl2') {
            if (opts.webglName === null) return null;
            return {
              getExtension: (ext: string) => {
                if (ext === 'WEBGL_debug_renderer_info') {
                  return opts.webglName ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null;
                }
                if (ext === 'WEBGL_lose_context') return { loseContext: () => {} };
                return null;
              },
              getParameter: () => opts.webglName ?? '',
            };
          }
          if (kind === '2d') {
            if (!has2d) return null;
            return {
              clearRect: vi.fn(),
              drawImage: spies.drawImage,
              getImageData: () => ({ data: new Uint8ClampedArray(rgba) }),
            };
          }
          if (kind === 'webgpu') {
            if (!hasWebgpuCtx) return null;
            return {
              configure: vi.fn(),
              unconfigure: spies.ctxUnconfigure,
              getCurrentTexture: () => ({ createView: () => ({}) }),
            };
          }
          return null;
        },
      };
    },
  };

  vi.stubGlobal('document', mockDocument);
  vi.stubGlobal('navigator', {
    gpu: {
      requestAdapter: spies.requestAdapter,
      getPreferredCanvasFormat: () => 'bgra8unorm',
    },
  });

  return spies;
}

describe('probeGpuInfo canvas present safety net', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetGpuProbeCache();
  });

  it('resolves cleanly in Node without DOM or navigator.gpu', async () => {
    resetGpuProbeCache();
    expect(typeof document).toBe('undefined');
    const info = await probeGpuInfo();
    expect(info).toEqual({
      webgpuAvailable: false,
      webgpuFallback: false,
      canvasPresentOk: true,
      webglName: '',
      webglSoftware: false,
      preferForceWebGL: false,
    });
  });

  it('keeps WebGPU enabled when hardware adapter passes the 4x4 present probe (e.g. AMD RADV)', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (AMD, Radeon 610M (RADV RAPHAEL_MENDOCINO), OpenGL 4.6)',
      webgpuAdapter: 'hardware',
      presentRgba: [255, 0, 0, 255],
    });
    const info = await probeGpuInfo();
    expect(info.webgpuAvailable).toBe(true);
    expect(info.webgpuFallback).toBe(false);
    expect(info.canvasPresentOk).toBe(true);
    expect(info.preferForceWebGL).toBe(false);
    expect(spies.requestDevice).toHaveBeenCalledTimes(1);
    expect(spies.drawImage).toHaveBeenCalledTimes(1);
    expect(spies.ctxUnconfigure).toHaveBeenCalledTimes(1);
    expect(spies.deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it('forces WebGL2 when hardware WebGPU canvas compositing returns [0,0,0,0] (Linux NVIDIA Vulkan bug)', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA GeForce RTX 5070 Ti))',
      webgpuAdapter: 'hardware',
      presentRgba: [0, 0, 0, 0],
    });
    const info = await probeGpuInfo();
    expect(info.webgpuAvailable).toBe(true);
    expect(info.webgpuFallback).toBe(false);
    expect(info.canvasPresentOk).toBe(false);
    expect(info.preferForceWebGL).toBe(true);
    expect(spies.ctxUnconfigure).toHaveBeenCalledTimes(1);
    expect(spies.deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it('forces WebGL2 on blank present even when WEBGL_debug_renderer_info is masked', async () => {
    installMockEnv({
      webglName: '',
      webgpuAdapter: 'hardware',
      presentRgba: [0, 0, 0, 0],
    });
    const info = await probeGpuInfo();
    expect(info.canvasPresentOk).toBe(false);
    expect(info.preferForceWebGL).toBe(true);
  });

  it('does not force WebGL2 on blank present if WebGL2 itself is unavailable', async () => {
    installMockEnv({
      webglName: null,
      webgpuAdapter: 'hardware',
      presentRgba: [0, 0, 0, 0],
    });
    const info = await probeGpuInfo();
    expect(info.canvasPresentOk).toBe(false);
    expect(info.preferForceWebGL).toBe(false);
  });

  it('falls back to WebGL2 gracefully when probe requestDevice throws', async () => {
    installMockEnv({
      webglName: 'ANGLE (NVIDIA, GeForce RTX 5070 Ti)',
      webgpuAdapter: 'hardware',
      requestDeviceThrows: true,
    });
    const info = await probeGpuInfo();
    expect(info.canvasPresentOk).toBe(false);
    expect(info.preferForceWebGL).toBe(true);
  });

  it('skips the canvas present probe for software fallback adapters and forces hardware WebGL2', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (NVIDIA, GeForce RTX 5070 Ti)',
      webgpuAdapter: 'fallback',
    });
    const info = await probeGpuInfo();
    expect(info.webgpuFallback).toBe(true);
    expect(info.canvasPresentOk).toBe(true);
    expect(info.preferForceWebGL).toBe(true);
    expect(spies.requestDevice).not.toHaveBeenCalled();
  });

  it('does not falsely trigger fallback in DOM stubs without 2D canvas support', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (AMD, Radeon 610M)',
      webgpuAdapter: 'hardware',
      has2dContext: false,
      hasWebgpuContext: false,
    });
    const info = await probeGpuInfo();
    expect(info.canvasPresentOk).toBe(true);
    expect(info.preferForceWebGL).toBe(false);
    expect(spies.requestDevice).not.toHaveBeenCalled();
  });

  it('retries requestAdapter with compatibility featureLevel when first call returns null (Linux Vulkan cold-start)', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (NVIDIA, Vulkan 1.4.351 (NVIDIA GeForce RTX 5070 Ti))',
      webgpuAdapter: 'hardware',
      presentRgba: [0, 0, 0, 0],
    });
    const firstAdapter = await spies.requestAdapter.mock.results[0]?.value ?? (await spies.requestAdapter());
    spies.requestAdapter.mockReset();
    spies.requestAdapter.mockResolvedValueOnce(null).mockResolvedValueOnce(firstAdapter);

    const info = await probeGpuInfo();
    expect(spies.requestAdapter).toHaveBeenCalledTimes(2);
    expect(spies.requestAdapter).toHaveBeenNthCalledWith(1, { powerPreference: 'high-performance' });
    expect(spies.requestAdapter).toHaveBeenNthCalledWith(2, {
      powerPreference: 'high-performance',
      featureLevel: 'compatibility',
    });
    expect(info.webgpuAvailable).toBe(true);
    expect(info.canvasPresentOk).toBe(false);
    expect(info.preferForceWebGL).toBe(true);
    expect(spies.deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it('caches the probe result across repeated calls', async () => {
    const spies = installMockEnv({
      webglName: 'ANGLE (AMD, Radeon 610M)',
      webgpuAdapter: 'hardware',
      presentRgba: [255, 0, 0, 255],
    });
    const [a, b] = await Promise.all([probeGpuInfo(), probeGpuInfo()]);
    expect(a).toBe(b);
    expect(spies.requestAdapter).toHaveBeenCalledTimes(1);
    expect(spies.requestDevice).toHaveBeenCalledTimes(1);
  });
});

describe('Post.render() same-frame nodeFrame.frameId handling', () => {
  it('advances nodeFrame.frameId on repeated same-frame renders without double-incrementing across rAF ticks', () => {
    const nodeFrame = { frameId: 0 };
    const info = { frame: 0 };
    const renderer = {
      toneMapping: THREE.NoToneMapping,
      outputColorSpace: THREE.SRGBColorSpace,
      info,
      _nodes: { nodeFrame },
      getDrawingBufferSize: (target: THREE.Vector2) => target.set(1280, 720),
    } as unknown as THREE.WebGPURenderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    const post = new Post(renderer, scene, camera, false, 4);

    const seenFrameIds: number[] = [];
    const pipeline = (post as unknown as { pipeline: { render: () => void } }).pipeline;
    let animationStarted = false;
    pipeline.render = () => {
      // Mimic Three.js Renderer.render() -> this._animation.start() synchronously bumping 0 -> 1 on first call.
      if (!animationStarted) {
        animationStarted = true;
        nodeFrame.frameId++;
        info.frame = nodeFrame.frameId;
      }
      seenFrameIds.push(nodeFrame.frameId);
    };

    const look = defaultLook();
    // Frame 1 (rAF #1): starts at 0, first render bumps to 1 internally.
    post.render(0.016, look, 0, 0);
    // Same-frame capture() right after Frame 1: must bump 1 -> 2.
    post.render(0, look, 0, 0);
    // Next frame right after capture() before Three's Animation rAF runs: must bump 2 -> 3.
    post.render(0.016, look, 0, 0);
    // External Three.js Animation rAF tick advances 3 -> 4.
    nodeFrame.frameId++;
    info.frame = nodeFrame.frameId;
    // Normal rAF render sees fresh frameId 4 and does NOT double-increment.
    post.render(0.016, look, 0, 0);

    expect(seenFrameIds).toEqual([1, 2, 3, 4]);
    expect(info.frame).toBe(4);
    post.dispose();
  });
});
