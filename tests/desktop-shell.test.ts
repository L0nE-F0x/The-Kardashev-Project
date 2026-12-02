import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanSaveName, freeSavePath, writeSavedFile } from '../electron/savefile.mjs';
import {
  applyEngineSwitches,
  applyLinuxGpuEnv,
  applyLinuxVulkanSwitches,
  countRealGpus,
  createGpuManager,
  gpuStep,
  mergeFeatureSwitch,
  type CommandLineLike,
} from '../electron/gpu.mjs';
import { resolveQuality, setOnStrongGpu, softwareGpu, strongGpu } from '../src/render3d/quality';

describe('desktop savefile helper (electron/savefile.mjs)', () => {
  it('keeps file names inside the folder and strips path separators', () => {
    expect(cleanSaveName('../../etc/passwd')).toBe('-..-etc-passwd');
    expect(cleanSaveName('little-sun-day120.kardashev.json')).toBe('little-sun-day120.kardashev.json');
    expect(cleanSaveName('  .. ')).toBe('kardashev');
    expect(cleanSaveName('a/b\\c:d')).not.toMatch(/[/\\:]/);
  });

  it('never overwrites an existing file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-savefile-test-'));
    try {
      const a = freeSavePath(dir, 'shot.png');
      fs.writeFileSync(a, '1');
      const b = freeSavePath(dir, 'shot.png');
      expect(path.basename(b)).toBe('shot (2).png');
      fs.writeFileSync(b, '2');
      expect(path.basename(freeSavePath(dir, 'shot.png'))).toBe('shot (3).png');

      const out1 = writeSavedFile({ baseDir: dir, name: 'photo.png', bytes: new Uint8Array([1, 2, 3]) });
      const out2 = writeSavedFile({ baseDir: dir, name: 'photo.png', bytes: new Uint8Array([4, 5, 6]) });
      expect(path.basename(out1)).toBe('photo.png');
      expect(path.basename(out2)).toBe('photo (2).png');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('desktop dual-GPU trial state machine (electron/gpu.mjs)', () => {
  it('never applies discrete switches when preference is auto', () => {
    expect(gpuStep({ prefer: 'auto', state: 'ok' })).toEqual({ apply: false, next: null });
    expect(gpuStep({ prefer: 'auto', state: 'failed' })).toEqual({ apply: false, next: null });
  });

  it('puts a newly chosen stronger GPU on trial first', () => {
    expect(gpuStep({ prefer: 'strong', state: 'new' })).toEqual({
      apply: true,
      next: { prefer: 'strong', state: 'trying' },
    });
  });

  it('reverts an unconfirmed trial back to automatic on next start', () => {
    expect(gpuStep({ prefer: 'strong', state: 'trying' })).toEqual({
      apply: false,
      next: { prefer: 'auto', state: 'failed' },
    });
  });

  it('applies a confirmed choice quietly', () => {
    expect(gpuStep({ prefer: 'strong', state: 'ok' })).toEqual({ apply: true, next: null });
  });

  it('counts real hardware GPUs while ignoring software fallback adapters', () => {
    expect(
      countRealGpus(
        {
          gpuDevice: [
            { vendorId: 0x10de, deviceId: 0x2507 }, // NVIDIA RTX 3050
            { vendorId: 0x1414, deviceId: 0x008c }, // Microsoft Basic Render Driver
          ],
        },
        'win32',
      ),
    ).toBe(1);

    expect(
      countRealGpus(
        {
          gpuDevice: [
            { vendorId: 0x8086, deviceId: 0xa7a0 }, // Intel Iris Xe
            { vendorId: 0x10de, deviceId: 0x28a0 }, // NVIDIA RTX 4060 Laptop
            { vendorId: 0x1414, deviceId: 0x008c }, // Microsoft Basic Render Driver
            { vendorId: 0x1ae0, deviceId: 0xc0de }, // Google SwiftShader Vulkan
            { vendorId: 0x10005, deviceId: 0x0000 }, // Mesa llvmpipe / lavapipe
          ],
        },
        'win32',
      ),
    ).toBe(2);
  });

  it('sets Vulkan/WebGPU-compatible discrete GPU env vars on Linux NVIDIA and Mesa hybrid systems', () => {
    const nvEnv: Record<string, string | undefined> = {};
    applyLinuxGpuEnv(true, { env: nvEnv, hasNvidia: true });
    expect(nvEnv.__NV_PRIME_RENDER_OFFLOAD).toBe('1');
    expect(nvEnv.__GLX_VENDOR_LIBRARY_NAME).toBe('nvidia');
    expect(nvEnv.__VK_LAYER_NV_optimus).toBe('NVIDIA_only');
    expect(nvEnv.DRI_PRIME).toBeUndefined();
    expect(nvEnv.KARDASHEV_GPU_SWITCHED).toBe('1');

    // Reverting to auto clears only variables we set
    applyLinuxGpuEnv(false, { env: nvEnv });
    expect(nvEnv.__NV_PRIME_RENDER_OFFLOAD).toBeUndefined();
    expect(nvEnv.__GLX_VENDOR_LIBRARY_NAME).toBeUndefined();
    expect(nvEnv.__VK_LAYER_NV_optimus).toBeUndefined();
    expect(nvEnv.KARDASHEV_GPU_SWITCHED).toBeUndefined();

    // Mesa hybrid (AMD / Intel): DRI_PRIME=1 is honored by Mesa GL/EGL and VK_LAYER_MESA_device_select
    const mesaEnv: Record<string, string | undefined> = {};
    applyLinuxGpuEnv(true, { env: mesaEnv, hasNvidia: false });
    expect(mesaEnv.DRI_PRIME).toBe('1');
    expect(mesaEnv.__VK_LAYER_NV_optimus).toBeUndefined();
    expect(mesaEnv.KARDASHEV_GPU_SWITCHED).toBe('1');

    // User-provided env vars without our marker are left untouched on auto
    const userEnv: Record<string, string | undefined> = { DRI_PRIME: '1' };
    applyLinuxGpuEnv(false, { env: userEnv });
    expect(userEnv.DRI_PRIME).toBe('1');
  });

  it('applies force_high_performance_gpu on trial and rolls back unconfirmed trials cleanly', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-gpu-mgr-test-'));
    try {
      const env: Record<string, string | undefined> = {};
      const mgr = createGpuManager(dir);
      mgr.setPreference('strong');

      const cmd1 = makeCommandLine();
      mgr.applyAtStart({ commandLine: cmd1 }, { platform: 'linux', env, hasNvidia: true });
      expect(cmd1.hasSwitch('force_high_performance_gpu')).toBe(true);
      expect(cmd1.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      expect(env.__VK_LAYER_NV_optimus).toBe('NVIDIA_only');

      // Second start without keep(): trial fails back to auto and clears env vars
      const cmd2 = makeCommandLine();
      const mgr2 = createGpuManager(dir);
      mgr2.applyAtStart({ commandLine: cmd2 }, { platform: 'linux', env, hasNvidia: true });
      expect(cmd2.hasSwitch('force_high_performance_gpu')).toBe(false);
      expect(env.__VK_LAYER_NV_optimus).toBeUndefined();
      expect(env.__NV_PRIME_RENDER_OFFLOAD).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

function makeCommandLine(initial: Record<string, string> = {}): CommandLineLike & {
  readonly switches: Map<string, string>;
  readonly history: string[];
} {
  const switches = new Map<string, string>(Object.entries(initial));
  const history: string[] = [];
  return {
    switches,
    history,
    hasSwitch(name: string) {
      return switches.has(name);
    },
    getSwitchValue(name: string) {
      return switches.get(name) ?? '';
    },
    appendSwitch(name: string, value = '') {
      history.push(name);
      switches.set(name, value);
    },
    removeSwitch(name: string) {
      switches.delete(name);
    },
  };
}

describe('Electron WebGPU + Linux Vulkan engine switches (electron/gpu.mjs & electron/main.mjs)', () => {
  it('enables use-angle=vulkan and Vulkan feature on Linux without enable-unsafe-webgpu', () => {
    const cmd = makeCommandLine();
    applyEngineSwitches(cmd, { platform: 'linux', env: {}, isSteam: false });

    expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
    expect(cmd.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
    expect(cmd.getSwitchValue?.('autoplay-policy')).toBe('no-user-gesture-required');
    expect(cmd.hasSwitch('ignore-gpu-blocklist')).toBe(true);
    expect(cmd.hasSwitch('enable-gpu-rasterization')).toBe(true);
    expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
    expect(cmd.history).not.toContain('enable-unsafe-webgpu');
  });

  it('enables Vulkan alongside X11 Ozone under Steam / Steam Deck on Linux', () => {
    const cmd = makeCommandLine();
    applyEngineSwitches(cmd, { platform: 'linux', env: { DISPLAY: ':0' }, isSteam: true });

    expect(cmd.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
    expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
  });

  it('safely merges Vulkan into pre-existing enable-features without clobbering or duplicating', () => {
    const cmd = makeCommandLine({ 'enable-features': 'UseOzonePlatform,VaapiVideoDecoder' });
    expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: {} })).toBe(true);
    expect(cmd.getSwitchValue?.('enable-features')).toBe('UseOzonePlatform,VaapiVideoDecoder,Vulkan');
    expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');

    // Calling again does not duplicate Vulkan
    expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: {} })).toBe(true);
    expect(cmd.getSwitchValue?.('enable-features')).toBe('UseOzonePlatform,VaapiVideoDecoder,Vulkan');

    // Parameterized Vulkan entry is recognized as already present
    const paramCmd = makeCommandLine({ 'enable-features': 'Foo,Vulkan:enable_foo/true' });
    mergeFeatureSwitch(paramCmd, 'enable-features', 'Vulkan');
    expect(paramCmd.getSwitchValue?.('enable-features')).toBe('Foo,Vulkan:enable_foo/true');

    // Distinct feature sharing prefix is not mistaken for Vulkan
    const prefixCmd = makeCommandLine({ 'enable-features': 'VulkanFromANGLE' });
    mergeFeatureSwitch(prefixCmd, 'enable-features', 'Vulkan');
    expect(prefixCmd.getSwitchValue?.('enable-features')).toBe('VulkanFromANGLE,Vulkan');

    // Preserves pre-existing use-angle value
    const customAngleCmd = makeCommandLine({ 'use-angle': 'gl-egl' });
    expect(applyLinuxVulkanSwitches(customAngleCmd, { platform: 'linux', env: {} })).toBe(true);
    expect(customAngleCmd.getSwitchValue?.('use-angle')).toBe('gl-egl');
    expect(customAngleCmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
  });

  it('suppresses Linux Vulkan switches cleanly when KP_NO_VULKAN=1', () => {
    const cmd = makeCommandLine({ 'enable-features': 'UseOzonePlatform' });
    applyEngineSwitches(cmd, { platform: 'linux', env: { KP_NO_VULKAN: '1' }, isSteam: false });

    expect(cmd.hasSwitch('use-angle')).toBe(false);
    expect(cmd.getSwitchValue?.('enable-features')).toBe('UseOzonePlatform');
    expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
    expect(cmd.hasSwitch('ignore-gpu-blocklist')).toBe(true);

    // KP_NO_VULKAN=0 does not disable Vulkan
    const cmdEnabled = makeCommandLine();
    expect(applyLinuxVulkanSwitches(cmdEnabled, { platform: 'linux', env: { KP_NO_VULKAN: '0' } })).toBe(true);
    expect(cmdEnabled.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmdEnabled.getSwitchValue?.('enable-features')).toBe('Vulkan');
  });

  it('respects explicit software-rendering and Vulkan-disable switches on Linux', () => {
    for (const initial of [
      { 'disable-gpu': '' },
      { 'disable-vulkan': '' },
      { 'use-gl': 'swiftshader' },
      { 'use-angle': 'swiftshader' },
      { 'disable-features': 'Foo,Vulkan' },
    ] as Array<Record<string, string>>) {
      const cmd = makeCommandLine(initial);
      expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: {} })).toBe(false);
      expect(cmd.getSwitchValue?.('enable-features')).toBe('');
      expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
    }
  });

  it('does not force Linux Vulkan switches on Windows or macOS and never passes enable-unsafe-webgpu', () => {
    for (const platform of ['win32', 'darwin'] as const) {
      const cmd = makeCommandLine();
      applyEngineSwitches(cmd, { platform, env: {}, isSteam: false });

      expect(cmd.hasSwitch('use-angle')).toBe(false);
      expect(cmd.hasSwitch('enable-features')).toBe(false);
      expect(cmd.hasSwitch('ozone-platform')).toBe(false);
      expect(cmd.hasSwitch('ozone-platform-hint')).toBe(false);
      expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      expect(cmd.history).not.toContain('enable-unsafe-webgpu');
      expect(cmd.getSwitchValue?.('autoplay-policy')).toBe('no-user-gesture-required');
      expect(cmd.hasSwitch('ignore-gpu-blocklist')).toBe(true);
      expect(cmd.hasSwitch('enable-gpu-rasterization')).toBe(true);
    }
  });

  it('keeps app://localhost secure: true and never passes enable-unsafe-webgpu in electron/main.mjs', () => {
    const mainSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../electron/main.mjs'), 'utf8');
    const gpuSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../electron/gpu.mjs'), 'utf8');

    expect(mainSrc).toMatch(/scheme:\s*'app'[\s\S]*?secure:\s*true/);
    expect(mainSrc).toMatch(/applyEngineSwitches\s*\(/);
    expect(mainSrc).not.toMatch(/appendSwitch\s*\(\s*['"]enable-unsafe-webgpu['"]/);
    expect(gpuSrc).not.toMatch(/appendSwitch\s*\(\s*['"]enable-unsafe-webgpu['"]/);
  });
});

describe('cross-platform GPU tier detection (src/render3d/quality.ts)', () => {
  it('detects discrete and modern high-tier GPUs across Windows, macOS, and Linux', () => {
    expect(strongGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(strongGpu('ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(strongGpu('AMD Radeon 780M (radeonsi, phoenix, LLVM 19.1.0)')).toBe(true);
    expect(strongGpu('AMD Radeon 8060S Graphics')).toBe(true);
    expect(strongGpu('ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics Direct3D11, D3D11)')).toBe(true);
    expect(strongGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)')).toBe(true);
    expect(strongGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)')).toBe(true);
  });

  it('keeps older integrated GPUs and Steam Deck handheld APU on Medium by default', () => {
    expect(strongGpu('AMD Radeon 610M (radeonsi, raphael_mendocino)')).toBe(false);
    expect(strongGpu('AMD Custom GPU 0405 (radeonsi, vangogh, ACO, DRM 3.54)')).toBe(false);
    expect(strongGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11, D3D11)')).toBe(false);
  });

  it('identifies software fallback renderers', () => {
    expect(softwareGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).toBe(true);
    expect(softwareGpu('llvmpipe (LLVM 19.1.7, 256 bits)')).toBe(true);
    expect(strongGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader)')).toBe(false);
  });

  it('honours explicit settings and strong-GPU override in resolveQuality', () => {
    setOnStrongGpu(false);
    expect(resolveQuality('low')).toBe('low');
    expect(resolveQuality('medium')).toBe('medium');
    expect(resolveQuality('high')).toBe('high');
    setOnStrongGpu(true);
    expect(resolveQuality('auto')).toBe('high');
    setOnStrongGpu(false);
  });
});
