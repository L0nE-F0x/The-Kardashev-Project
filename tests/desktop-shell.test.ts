import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { cleanSaveName, freeSavePath, writeSavedFile } from '../electron/savefile.mjs';
import { isNewerVersion } from '../electron/version.mjs';
import {
  acquireStartupLock,
  buildRelaunchArgs,
  cleanAppImageEnv,
  isLinuxAppImage,
  prepareEnvForAppImageUpdate,
  relaunchApp,
  resolveAppImageExecutable,
  resolveRelaunchCwd,
  runQuitAndInstall,
} from '../electron/relaunch.mjs';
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
  it('selects x11 Ozone + Vulkan on Linux Wayland+XWayland and X11 desktops without enable-unsafe-webgpu', () => {
    // Wayland session with XWayland DISPLAY (Hyprland/Omarchy, GNOME, KDE): avoids Wayland+Vulkan transparent window
    const waylandX11 = makeCommandLine();
    applyEngineSwitches(waylandX11, {
      platform: 'linux',
      env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1', XDG_SESSION_TYPE: 'wayland' },
      isSteam: false,
    });

    expect(waylandX11.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(waylandX11.hasSwitch('ozone-platform-hint')).toBe(false);
    expect(waylandX11.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(waylandX11.getSwitchValue?.('enable-features')).toBe('Vulkan');
    expect(waylandX11.getSwitchValue?.('autoplay-policy')).toBe('no-user-gesture-required');
    expect(waylandX11.hasSwitch('ignore-gpu-blocklist')).toBe(true);
    expect(waylandX11.hasSwitch('enable-gpu-rasterization')).toBe(true);
    expect(waylandX11.hasSwitch('enable-unsafe-webgpu')).toBe(false);
    expect(waylandX11.history).not.toContain('enable-unsafe-webgpu');

    // Pure X11 desktop
    const x11Only = makeCommandLine();
    applyEngineSwitches(x11Only, { platform: 'linux', env: { DISPLAY: ':0' }, isSteam: false });
    expect(x11Only.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(x11Only.hasSwitch('ozone-platform-hint')).toBe(false);
    expect(x11Only.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(x11Only.getSwitchValue?.('enable-features')).toBe('Vulkan');
    expect(x11Only.hasSwitch('enable-unsafe-webgpu')).toBe(false);
  });

  it('uses ozone-platform-hint=auto and skips Vulkan on pure Wayland without DISPLAY', () => {
    for (const env of [
      { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' },
      { WAYLAND_DISPLAY: 'wayland-0' },
      {},
    ] as Array<Record<string, string | undefined>>) {
      const cmd = makeCommandLine();
      applyEngineSwitches(cmd, { platform: 'linux', env, isSteam: false });

      expect(cmd.hasSwitch('ozone-platform')).toBe(false);
      expect(cmd.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
      expect(cmd.hasSwitch('use-angle')).toBe(false);
      expect(cmd.hasSwitch('enable-features')).toBe(false);
      expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      expect(cmd.hasSwitch('ignore-gpu-blocklist')).toBe(true);
      expect(cmd.hasSwitch('enable-gpu-rasterization')).toBe(true);
    }
  });

  it('skips Vulkan when KP_WAYLAND=1/true or caller explicitly selects Wayland Ozone', () => {
    // Explicit KP_WAYLAND opt-in (standalone and Steam)
    for (const kpWayland of ['1', 'true']) {
      for (const isSteam of [false, true]) {
        const cmd = makeCommandLine({ 'enable-features': 'VaapiVideoDecoder' });
        applyEngineSwitches(cmd, {
          platform: 'linux',
          env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1', KP_WAYLAND: kpWayland },
          isSteam,
        });

        expect(cmd.hasSwitch('ozone-platform')).toBe(false);
        expect(cmd.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
        expect(cmd.hasSwitch('use-angle')).toBe(false);
        expect(cmd.getSwitchValue?.('enable-features')).toBe('VaapiVideoDecoder');
        expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      }
    }

    // KP_WAYLAND=0 does not opt out of x11+Vulkan
    const cmdWaylandZero = makeCommandLine();
    applyEngineSwitches(cmdWaylandZero, {
      platform: 'linux',
      env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1', KP_WAYLAND: '0' },
      isSteam: false,
    });
    expect(cmdWaylandZero.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(cmdWaylandZero.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmdWaylandZero.getSwitchValue?.('enable-features')).toBe('Vulkan');

    // Caller explicitly passed --ozone-platform=wayland
    const explicitWayland = makeCommandLine({ 'ozone-platform': 'wayland' });
    applyEngineSwitches(explicitWayland, {
      platform: 'linux',
      env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1' },
      isSteam: false,
    });
    expect(explicitWayland.getSwitchValue?.('ozone-platform')).toBe('wayland');
    expect(explicitWayland.hasSwitch('ozone-platform-hint')).toBe(false);
    expect(explicitWayland.hasSwitch('use-angle')).toBe(false);
    expect(explicitWayland.hasSwitch('enable-features')).toBe(false);

    // Caller explicitly passed --ozone-platform-hint=wayland
    const explicitHintWayland = makeCommandLine({ 'ozone-platform-hint': 'wayland' });
    applyEngineSwitches(explicitHintWayland, {
      platform: 'linux',
      env: { DISPLAY: ':0' },
      isSteam: false,
    });
    expect(explicitHintWayland.getSwitchValue?.('ozone-platform-hint')).toBe('wayland');
    expect(explicitHintWayland.hasSwitch('ozone-platform')).toBe(false);
    expect(explicitHintWayland.hasSwitch('use-angle')).toBe(false);
    expect(explicitHintWayland.hasSwitch('enable-features')).toBe(false);

    // Caller explicitly passed --ozone-platform-hint=auto on a Wayland session: must not pair Wayland with Vulkan
    const explicitHintAutoWayland = makeCommandLine({ 'ozone-platform-hint': 'auto' });
    applyEngineSwitches(explicitHintAutoWayland, {
      platform: 'linux',
      env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1' },
      isSteam: false,
    });
    expect(explicitHintAutoWayland.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
    expect(explicitHintAutoWayland.hasSwitch('use-angle')).toBe(false);
    expect(explicitHintAutoWayland.hasSwitch('enable-features')).toBe(false);
  });

  it('respects explicit --ozone-platform=headless and --ozone-platform=x11 and keeps Vulkan enabled', () => {
    for (const ozonePlatform of ['headless', 'x11']) {
      for (const env of [{}, { WAYLAND_DISPLAY: 'wayland-1' }] as Array<Record<string, string | undefined>>) {
        const cmd = makeCommandLine({ 'ozone-platform': ozonePlatform });
        applyEngineSwitches(cmd, { platform: 'linux', env, isSteam: false });

        expect(cmd.getSwitchValue?.('ozone-platform')).toBe(ozonePlatform);
        expect(cmd.hasSwitch('ozone-platform-hint')).toBe(false);
        expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');
        expect(cmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
        expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      }
    }
  });

  it('enables Vulkan alongside X11 Ozone under Steam / Steam Deck on Linux', () => {
    const cmd = makeCommandLine();
    applyEngineSwitches(cmd, {
      platform: 'linux',
      env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'gamescope-0' },
      isSteam: true,
    });

    expect(cmd.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(cmd.hasSwitch('ozone-platform-hint')).toBe(false);
    expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
    expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
  });

  it('safely merges Vulkan into pre-existing enable-features without clobbering or duplicating', () => {
    const cmd = makeCommandLine({ 'enable-features': 'UseOzonePlatform,VaapiVideoDecoder' });
    expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: { DISPLAY: ':0' } })).toBe(true);
    expect(cmd.getSwitchValue?.('enable-features')).toBe('UseOzonePlatform,VaapiVideoDecoder,Vulkan');
    expect(cmd.getSwitchValue?.('use-angle')).toBe('vulkan');

    // Calling again does not duplicate Vulkan
    expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: { DISPLAY: ':0' } })).toBe(true);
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
    expect(applyLinuxVulkanSwitches(customAngleCmd, { platform: 'linux', env: { DISPLAY: ':0' } })).toBe(true);
    expect(customAngleCmd.getSwitchValue?.('use-angle')).toBe('gl-egl');
    expect(customAngleCmd.getSwitchValue?.('enable-features')).toBe('Vulkan');
  });

  it('suppresses Linux Vulkan switches cleanly when KP_NO_VULKAN=1/true and keeps existing Ozone behavior', () => {
    // Standalone desktop with DISPLAY: uses ozone-platform-hint=auto without Vulkan
    for (const kpNoVulkan of ['1', 'true']) {
      const cmd = makeCommandLine({ 'enable-features': 'UseOzonePlatform' });
      applyEngineSwitches(cmd, {
        platform: 'linux',
        env: { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1', KP_NO_VULKAN: kpNoVulkan },
        isSteam: false,
      });

      expect(cmd.hasSwitch('ozone-platform')).toBe(false);
      expect(cmd.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
      expect(cmd.hasSwitch('use-angle')).toBe(false);
      expect(cmd.getSwitchValue?.('enable-features')).toBe('UseOzonePlatform');
      expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
      expect(cmd.hasSwitch('ignore-gpu-blocklist')).toBe(true);
    }

    // Steam with DISPLAY and !KP_WAYLAND: keeps ozone-platform=x11 for overlay, skips Vulkan
    const steamNoVulkan = makeCommandLine();
    applyEngineSwitches(steamNoVulkan, {
      platform: 'linux',
      env: { DISPLAY: ':0', KP_NO_VULKAN: '1' },
      isSteam: true,
    });
    expect(steamNoVulkan.getSwitchValue?.('ozone-platform')).toBe('x11');
    expect(steamNoVulkan.hasSwitch('ozone-platform-hint')).toBe(false);
    expect(steamNoVulkan.hasSwitch('use-angle')).toBe(false);
    expect(steamNoVulkan.hasSwitch('enable-features')).toBe(false);

    // Steam with DISPLAY and KP_WAYLAND=1 + KP_NO_VULKAN=1: uses ozone-platform-hint=auto without Vulkan
    const steamWaylandNoVulkan = makeCommandLine();
    applyEngineSwitches(steamWaylandNoVulkan, {
      platform: 'linux',
      env: { DISPLAY: ':0', KP_NO_VULKAN: '1', KP_WAYLAND: '1' },
      isSteam: true,
    });
    expect(steamWaylandNoVulkan.hasSwitch('ozone-platform')).toBe(false);
    expect(steamWaylandNoVulkan.getSwitchValue?.('ozone-platform-hint')).toBe('auto');
    expect(steamWaylandNoVulkan.hasSwitch('use-angle')).toBe(false);
    expect(steamWaylandNoVulkan.hasSwitch('enable-features')).toBe(false);

    // KP_NO_VULKAN=0 does not disable Vulkan
    const cmdEnabled = makeCommandLine();
    expect(applyLinuxVulkanSwitches(cmdEnabled, { platform: 'linux', env: { DISPLAY: ':0', KP_NO_VULKAN: '0' } })).toBe(true);
    expect(cmdEnabled.getSwitchValue?.('use-angle')).toBe('vulkan');
    expect(cmdEnabled.getSwitchValue?.('enable-features')).toBe('Vulkan');
  });

  it('respects explicit software-rendering, Vulkan-disable, and Wayland switches in applyLinuxVulkanSwitches', () => {
    for (const initial of [
      { 'disable-gpu': '' },
      { 'disable-vulkan': '' },
      { 'use-gl': 'swiftshader' },
      { 'use-angle': 'swiftshader' },
      { 'disable-features': 'Foo,Vulkan' },
      { 'ozone-platform': 'wayland' },
      { 'ozone-platform-hint': 'wayland' },
    ] as Array<Record<string, string>>) {
      const cmd = makeCommandLine(initial);
      expect(applyLinuxVulkanSwitches(cmd, { platform: 'linux', env: { DISPLAY: ':0' } })).toBe(false);
      expect(cmd.getSwitchValue?.('enable-features')).toBe('');
      expect(cmd.hasSwitch('enable-unsafe-webgpu')).toBe(false);
    }

    // Pure Wayland env without DISPLAY or explicit x11/headless override also declines Vulkan directly
    const pureWaylandCmd = makeCommandLine();
    expect(applyLinuxVulkanSwitches(pureWaylandCmd, { platform: 'linux', env: { WAYLAND_DISPLAY: 'wayland-0' } })).toBe(false);
    expect(pureWaylandCmd.hasSwitch('use-angle')).toBe(false);
    expect(pureWaylandCmd.hasSwitch('enable-features')).toBe(false);
  });

  it('does not force Linux Vulkan switches on Windows or macOS and never passes enable-unsafe-webgpu', () => {
    for (const platform of ['win32', 'darwin'] as const) {
      const cmd = makeCommandLine();
      applyEngineSwitches(cmd, { platform, env: { DISPLAY: ':0' }, isSteam: false });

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

describe('desktop updater (electron/version.mjs)', () => {
  it('offers only a newer release, never the one before (GitHub can still show it just after a publish)', () => {
    expect(isNewerVersion('1.1.0', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.0.10', '1.0.9')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('v1.2.0', '1.1.0')).toBe(true);
  });
});

describe('Linux AppImage relaunch & desktop lifecycle (electron/relaunch.mjs & electron/main.mjs)', () => {
  it('deduplicates --kp-relaunch while preserving user flags and desktop:dev arguments', () => {
    expect(buildRelaunchArgs(['/tmp/.mount_abc/kardashev-project'])).toEqual(['--kp-relaunch']);
    expect(
      buildRelaunchArgs([
        '/tmp/.mount_abc/kardashev-project',
        '--no-sandbox',
        '--kp-relaunch',
        '--ozone-platform=wayland',
        '--kp-relaunch',
      ]),
    ).toEqual(['--no-sandbox', '--ozone-platform=wayland', '--kp-relaunch']);
    expect(buildRelaunchArgs(['/usr/bin/electron', '.'])).toEqual(['.', '--kp-relaunch']);
  });

  it('strips stacked /tmp/.mount_* paths, APPIMAGE_SILENT_INSTALL, and switched GPU vars without leaving empty LD_LIBRARY_PATH', () => {
    const polluted: Record<string, string | undefined> = {
      APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
      APPDIR: '/tmp/.mount_TheKar6UUYoN',
      ARGV0: '/home/lonefox/Applications/TheKardashevProject.AppImage',
      OWD: '/home/lonefox',
      TARGET_APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
      APPIMAGE_SILENT_INSTALL: 'true',
      APPIMAGE_EXIT_AFTER_INSTALL: 'true',
      APPIMAGE_EXTRACT_AND_RUN: '1',
      PYTHONHOME: '/tmp/.mount_TheKar6UUYoN/usr',
      LD_LIBRARY_PATH: '/tmp/.mount_TheKar6UUYoN/usr/lib:/tmp/.mount_TheKarmERazz/usr/lib:',
      GSETTINGS_SCHEMA_DIR:
        '/tmp/.mount_TheKar6UUYoN/usr/share/glib-2.0/schemas:/tmp/.mount_TheKarmERazz/usr/share/glib-2.0/schemas',
      PATH: '/tmp/.mount_TheKar6UUYoN:/tmp/.mount_TheKar6UUYoN/usr/sbin:/tmp/.mount_TheKarmERazz:/usr/local/bin:/usr/bin',
      XDG_DATA_DIRS:
        '/tmp/.mount_TheKar6UUYoN/usr/share/:/tmp/.mount_TheKarmERazz/usr/share/:/usr/share/gnome:/usr/local/share/:/usr/share/:/usr/share/gnome:/usr/local/share/:/usr/share/',
      DISPLAY: ':0',
      HOME: '/home/lonefox',
      KARDASHEV_GPU_SWITCHED: '1',
      __NV_PRIME_RENDER_OFFLOAD: '1',
      __GLX_VENDOR_LIBRARY_NAME: 'nvidia',
      __VK_LAYER_NV_optimus: 'NVIDIA_only',
    };

    const cleaned = cleanAppImageEnv(polluted);

    expect(cleaned.APPIMAGE).toBeUndefined();
    expect(cleaned.APPDIR).toBeUndefined();
    expect(cleaned.ARGV0).toBeUndefined();
    expect(cleaned.OWD).toBeUndefined();
    expect(cleaned.TARGET_APPIMAGE).toBeUndefined();
    expect(cleaned.APPIMAGE_SILENT_INSTALL).toBeUndefined();
    expect(cleaned.APPIMAGE_EXIT_AFTER_INSTALL).toBeUndefined();
    expect(cleaned.PYTHONHOME).toBeUndefined();
    // Keep user opt-in for FUSE-less containers so the fresh AppImage can extract itself
    expect(cleaned.APPIMAGE_EXTRACT_AND_RUN).toBe('1');
    // Must delete LD_LIBRARY_PATH rather than setting "" (empty segments make ld.so search cwd)
    expect('LD_LIBRARY_PATH' in cleaned).toBe(false);
    expect('GSETTINGS_SCHEMA_DIR' in cleaned).toBe(false);
    expect(cleaned.PATH).toBe('/usr/local/bin:/usr/bin');
    expect(cleaned.XDG_DATA_DIRS).toBe('/usr/share/gnome:/usr/local/share/:/usr/share/');
    expect(cleaned.KARDASHEV_GPU_SWITCHED).toBeUndefined();
    expect(cleaned.__NV_PRIME_RENDER_OFFLOAD).toBeUndefined();
    expect(cleaned.__GLX_VENDOR_LIBRARY_NAME).toBeUndefined();
    expect(cleaned.__VK_LAYER_NV_optimus).toBeUndefined();
    expect(cleaned.DISPLAY).toBe(':0');

    // User-set LD_LIBRARY_PATH and DRI_PRIME (without KARDASHEV_GPU_SWITCHED) stay intact
    const userCustom = cleanAppImageEnv({
      APPIMAGE: '/opt/game.AppImage',
      APPDIR: '/tmp/appimage_extracted_abc123',
      LD_LIBRARY_PATH: '/tmp/appimage_extracted_abc123/usr/lib:/opt/steam-runtime/lib64',
      DRI_PRIME: '1',
    });
    expect(userCustom.LD_LIBRARY_PATH).toBe('/opt/steam-runtime/lib64');
    expect(userCustom.DRI_PRIME).toBe('1');
  });

  it('detects genuine packaged Linux AppImages and ignores outer-AppImage terminal env leaks (.deb, Steam, dev)', () => {
    // Genuine FUSE2 AppImage
    expect(
      isLinuxAppImage({
        platform: 'linux',
        isPackaged: true,
        env: {
          APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
          APPDIR: '/tmp/.mount_TheKar6UUYoN',
        },
        execPath: '/tmp/.mount_TheKar6UUYoN/kardashev-project',
      }),
    ).toBe(true);

    // Genuine --appimage-extract-and-run
    expect(
      isLinuxAppImage({
        platform: 'linux',
        isPackaged: true,
        env: {
          APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
          APPDIR: '/tmp/appimage_extracted_99aa11',
        },
        execPath: '/tmp/appimage_extracted_99aa11/kardashev-project',
      }),
    ).toBe(true);

    // desktop:dev launched from inside Antigravity.AppImage terminal
    expect(
      isLinuxAppImage({
        platform: 'linux',
        isPackaged: false,
        env: {
          APPIMAGE: '/home/lonefox/Applications/Antigravity.AppImage',
          APPDIR: '/tmp/.mount_Antigr123456',
        },
        execPath: '/home/lonefox/Projects/Kardashev Project/node_modules/electron/dist/electron',
      }),
    ).toBe(false);

    // Packaged .deb or unpacked Steam build launched from inside Antigravity.AppImage terminal
    for (const execPath of [
      '/opt/The Kardashev Project/kardashev-project',
      '/home/lonefox/.local/share/Steam/steamapps/common/The Kardashev Project/kardashev-project',
    ]) {
      expect(
        isLinuxAppImage({
          platform: 'linux',
          isPackaged: true,
          env: {
            APPIMAGE: '/home/lonefox/Applications/Antigravity.AppImage',
            APPDIR: '/tmp/.mount_Antigr123456',
          },
          execPath,
          argv: [execPath],
        }),
      ).toBe(false);
    }

    // Non-Linux platforms never take the Linux AppImage path
    for (const platform of ['win32', 'darwin'] as const) {
      expect(
        isLinuxAppImage({
          platform,
          isPackaged: true,
          env: { APPIMAGE: '/Applications/TheKardashevProject.AppImage' },
        }),
      ).toBe(false);
    }
  });

  it('spawns outer $APPIMAGE detached with clean env, OWD cwd, and lock release on packaged Linux AppImage', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-appimage-unit-'));
    try {
      const outerAppImage = path.join(tmpDir, 'TheKardashevProject.AppImage');
      const owdDir = path.join(tmpDir, 'launch-cwd');
      fs.mkdirSync(owdDir);
      fs.writeFileSync(outerAppImage, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

      const events: string[] = [];
      const app = {
        isPackaged: true,
        releaseSingleInstanceLock: vi.fn(() => events.push('releaseLock')),
        relaunch: vi.fn(() => events.push('app.relaunch')),
        exit: vi.fn((code?: number) => events.push(`app.exit(${code})`)),
      };
      const child = {
        pid: 42424,
        on: vi.fn(),
        unref: vi.fn(() => events.push('child.unref')),
      };
      const spawnFn = vi.fn(() => {
        events.push('spawn');
        return child;
      });

      const res = relaunchApp(app, {
        platform: 'linux',
        isPackaged: true,
        execPath: '/tmp/.mount_TheKar6UUYoN/kardashev-project',
        argv: ['/tmp/.mount_TheKar6UUYoN/kardashev-project', '--no-sandbox', '--kp-relaunch'],
        env: {
          APPIMAGE: outerAppImage,
          APPDIR: '/tmp/.mount_TheKar6UUYoN',
          OWD: owdDir,
          APPIMAGE_SILENT_INSTALL: 'true',
          LD_LIBRARY_PATH: '/tmp/.mount_TheKar6UUYoN/usr/lib',
          DISPLAY: ':0',
        },
        spawnFn,
      });

      expect(res.mode).toBe('appimage');
      expect(events).toEqual(['releaseLock', 'spawn', 'child.unref', 'app.exit(0)']);
      expect(app.relaunch).not.toHaveBeenCalled();
      expect(spawnFn).toHaveBeenCalledTimes(1);
      expect(spawnFn).toHaveBeenCalledWith(
        outerAppImage,
        ['--no-sandbox', '--kp-relaunch'],
        expect.objectContaining({
          detached: true,
          stdio: 'ignore',
          cwd: owdDir,
        }),
      );
      const passedEnv = (spawnFn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }])[2].env;
      expect(passedEnv.APPIMAGE).toBeUndefined();
      expect(passedEnv.APPDIR).toBeUndefined();
      expect(passedEnv.APPIMAGE_SILENT_INSTALL).toBeUndefined();
      expect('LD_LIBRARY_PATH' in passedEnv).toBe(false);
      expect(passedEnv.DISPLAY).toBe(':0');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('survives immediate FUSE mount teardown by launching outer $APPIMAGE in a real child process', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-unmount-race-'));
    try {
      const dyingMount = path.join(tmpDir, '.mount_TheKarDying');
      const freshMount = path.join(tmpDir, '.mount_TheKarFresh');
      const owdDir = path.join(tmpDir, 'user-home');
      const reportFile = path.join(tmpDir, 'child-report.json');
      const outerAppImage = path.join(tmpDir, 'TheKardashevProject.AppImage');

      fs.mkdirSync(dyingMount, { recursive: true });
      fs.mkdirSync(owdDir, { recursive: true });
      fs.writeFileSync(path.join(dyingMount, 'kardashev-project'), '#!/bin/sh\n', { mode: 0o755 });
      fs.writeFileSync(path.join(dyingMount, 'icudtl.dat'), 'OLD_DYING_MOUNT_ICU');

      // Outer $APPIMAGE script waits 80ms (until after parent deletes `.mount_TheKarDying`),
      // mounts its own `.mount_TheKarFresh` with `icudtl.dat`, and writes a diagnostic report.
      const script = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
setTimeout(() => {
  const fresh = ${JSON.stringify(freshMount)};
  fs.mkdirSync(fresh, { recursive: true });
  const icuPath = path.join(fresh, 'icudtl.dat');
  fs.writeFileSync(icuPath, 'FRESH_ICU_DATA_OK');
  const icu = fs.readFileSync(icuPath, 'utf8');
  fs.writeFileSync(${JSON.stringify(reportFile)}, JSON.stringify({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    icu,
    oldMountExists: fs.existsSync(${JSON.stringify(dyingMount)}),
    hasSilentInstall: 'APPIMAGE_SILENT_INSTALL' in process.env,
    hasAppDir: 'APPDIR' in process.env,
    hasLdLibraryPath: 'LD_LIBRARY_PATH' in process.env,
    path: process.env.PATH || '',
  }));
}, 80);
`;
      fs.writeFileSync(outerAppImage, script, { mode: 0o755 });

      const app = {
        isPackaged: true,
        releaseSingleInstanceLock: vi.fn(),
        relaunch: vi.fn(),
        exit: vi.fn(() => {
          // Simulate FUSE mount vanishing the instant app.exit(0) runs
          fs.rmSync(dyingMount, { recursive: true, force: true });
        }),
      };

      const res = relaunchApp(app, {
        platform: 'linux',
        isPackaged: true,
        execPath: path.join(dyingMount, 'kardashev-project'),
        argv: [path.join(dyingMount, 'kardashev-project'), '--foo=bar', '--kp-relaunch'],
        cwdFn: () => dyingMount,
        env: {
          PATH: `${dyingMount}:${process.env.PATH ?? '/usr/bin:/bin'}`,
          LD_LIBRARY_PATH: `${dyingMount}/usr/lib`,
          APPIMAGE: outerAppImage,
          APPDIR: dyingMount,
          OWD: owdDir,
          APPIMAGE_SILENT_INSTALL: 'true',
        },
      });

      expect(res.mode).toBe('appimage');
      expect(fs.existsSync(dyingMount)).toBe(false);

      const deadline = Date.now() + 5000;
      while (!fs.existsSync(reportFile) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(fs.existsSync(reportFile)).toBe(true);

      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      expect(report.icu).toBe('FRESH_ICU_DATA_OK');
      expect(report.oldMountExists).toBe(false);
      expect(report.argv).toEqual(['--foo=bar', '--kp-relaunch']);
      expect(report.cwd).toBe(owdDir);
      expect(report.hasSilentInstall).toBe(false);
      expect(report.hasAppDir).toBe(false);
      expect(report.hasLdLibraryPath).toBe(false);
      expect(report.path).not.toContain('.mount_TheKarDying');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back safely to app.relaunch across missing/unexecutable $APPIMAGE, .deb, Steam, dev, Windows, and macOS', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-fallback-test-'));
    try {
      const nonExecAppImage = path.join(tmpDir, 'NotExecutable.AppImage');
      fs.writeFileSync(nonExecAppImage, 'not executable', { mode: 0o644 });

      expect(
        resolveAppImageExecutable({
          platform: 'linux',
          isPackaged: true,
          env: { APPIMAGE: path.join(tmpDir, 'Missing.AppImage') },
        }),
      ).toBeNull();
      expect(
        resolveAppImageExecutable({
          platform: 'linux',
          isPackaged: true,
          env: { APPIMAGE: nonExecAppImage },
        }),
      ).toBeNull();
      expect(
        resolveAppImageExecutable({
          platform: 'linux',
          isPackaged: true,
          env: { APPIMAGE: 'relative/TheKardashevProject.AppImage' },
        }),
      ).toBeNull();

      // Matrix of non-AppImage / broken-AppImage cases that must all call app.relaunch + app.exit(0)
      const cases = [
        {
          label: 'Linux .deb ($APPIMAGE unset)',
          platform: 'linux' as const,
          isPackaged: true,
          argv: ['/opt/The Kardashev Project/kardashev-project'],
          env: {},
          expectedArgs: ['--kp-relaunch'],
        },
        {
          label: 'Linux missing $APPIMAGE on disk',
          platform: 'linux' as const,
          isPackaged: true,
          argv: ['/tmp/.mount_abc/kardashev-project', '--kp-relaunch'],
          env: {
            APPIMAGE: path.join(tmpDir, 'Deleted.AppImage'),
            KARDASHEV_GPU_SWITCHED: '1',
            DRI_PRIME: '1',
          },
          expectedArgs: ['--kp-relaunch'],
        },
        {
          label: 'desktop:dev (!app.isPackaged)',
          platform: 'linux' as const,
          isPackaged: false,
          argv: ['/usr/bin/electron', '.'],
          env: { APPIMAGE: '/home/lonefox/Applications/Antigravity.AppImage' },
          expectedArgs: ['.', '--kp-relaunch'],
        },
        {
          label: 'Windows packaged',
          platform: 'win32' as const,
          isPackaged: true,
          argv: ['C:\\Program Files\\The Kardashev Project\\The Kardashev Project.exe'],
          env: {},
          expectedArgs: ['--kp-relaunch'],
        },
        {
          label: 'macOS packaged',
          platform: 'darwin' as const,
          isPackaged: true,
          argv: ['/Applications/The Kardashev Project.app/Contents/MacOS/The Kardashev Project'],
          env: {},
          expectedArgs: ['--kp-relaunch'],
        },
      ];

      for (const c of cases) {
        const spawnFn = vi.fn();
        const app = {
          isPackaged: c.isPackaged,
          releaseSingleInstanceLock: vi.fn(),
          relaunch: vi.fn(),
          exit: vi.fn(),
        };
        const env: Record<string, string | undefined> = { ...c.env };
        const res = relaunchApp(app, {
          platform: c.platform,
          isPackaged: c.isPackaged,
          argv: c.argv,
          env,
          spawnFn,
          warn: () => {},
        });
        expect(res, c.label).toEqual({ mode: 'electron', args: c.expectedArgs });
        expect(spawnFn, c.label).not.toHaveBeenCalled();
        expect(app.releaseSingleInstanceLock, c.label).toHaveBeenCalledTimes(1);
        expect(app.relaunch, c.label).toHaveBeenCalledWith({ args: c.expectedArgs });
        expect(app.exit, c.label).toHaveBeenCalledWith(0);
        expect(env.KARDASHEV_GPU_SWITCHED, c.label).toBeUndefined();
      }

      // Also falls back to app.relaunch if spawn returns pid: undefined (e.g. ENOEXEC / EACCES)
      const validAppImage = path.join(tmpDir, 'Valid.AppImage');
      fs.writeFileSync(validAppImage, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const appFallback = {
        isPackaged: true,
        releaseSingleInstanceLock: vi.fn(),
        relaunch: vi.fn(),
        exit: vi.fn(),
      };
      const failedSpawn = vi.fn(() => ({ pid: undefined, on: vi.fn(), unref: vi.fn() }));
      const fallbackRes = relaunchApp(appFallback, {
        platform: 'linux',
        isPackaged: true,
        argv: ['/tmp/.mount_abc/kardashev-project'],
        env: { APPIMAGE: validAppImage },
        spawnFn: failedSpawn,
        warn: () => {},
      });
      expect(fallbackRes).toEqual({ mode: 'electron', args: ['--kp-relaunch'] });
      expect(appFallback.relaunch).toHaveBeenCalledWith({ args: ['--kp-relaunch'] });
      expect(appFallback.exit).toHaveBeenCalledWith(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('never picks a dying /tmp/.mount_* directory as spawn cwd', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-cwd-test-'));
    try {
      const mountDir = path.join(tmpDir, '.mount_Dying');
      const homeDir = path.join(tmpDir, 'home');
      fs.mkdirSync(mountDir);
      fs.mkdirSync(homeDir);

      expect(
        resolveRelaunchCwd({
          env: { APPDIR: mountDir, OWD: mountDir },
          cwdFn: () => mountDir,
          homedirFn: () => homeDir,
        }),
      ).toBe(homeDir);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('acquires single-instance lock on both fresh and --kp-relaunch starts while quitting true duplicates', () => {
    // 1. Fresh launch acquires lock and strips APPIMAGE_SILENT_INSTALL
    const env1: Record<string, string | undefined> = { APPIMAGE_SILENT_INSTALL: 'true' };
    const app1 = { requestSingleInstanceLock: vi.fn(() => true), quit: vi.fn() };
    expect(acquireStartupLock(app1, { argv: ['/app'], env: env1 })).toEqual({
      shouldContinue: true,
      hasLock: true,
      isRelaunch: false,
      allowMulti: false,
    });
    expect(app1.requestSingleInstanceLock).toHaveBeenCalledTimes(1);
    expect(app1.quit).not.toHaveBeenCalled();
    expect(env1.APPIMAGE_SILENT_INSTALL).toBeUndefined();

    // 2. Accidental duplicate launch without --kp-relaunch quits immediately
    const appDup = { requestSingleInstanceLock: vi.fn(() => false), quit: vi.fn() };
    expect(acquireStartupLock(appDup, { argv: ['/app'], env: {} })).toEqual({
      shouldContinue: false,
      hasLock: false,
      isRelaunch: false,
      allowMulti: false,
    });
    expect(appDup.quit).toHaveBeenCalledTimes(1);

    // 3. Relaunched instance (--kp-relaunch) requests and holds the lock
    const appRelaunch = { requestSingleInstanceLock: vi.fn(() => true), quit: vi.fn() };
    expect(acquireStartupLock(appRelaunch, { argv: ['/app', '--kp-relaunch'], env: {} })).toEqual({
      shouldContinue: true,
      hasLock: true,
      isRelaunch: true,
      allowMulti: false,
    });
    expect(appRelaunch.requestSingleInstanceLock).toHaveBeenCalledTimes(1);
    expect(appRelaunch.quit).not.toHaveBeenCalled();

    // 4. Relaunched instance where parent is still releasing lock stays alive instead of quitting
    const appRelaunchRace = { requestSingleInstanceLock: vi.fn(() => false), quit: vi.fn() };
    expect(acquireStartupLock(appRelaunchRace, { argv: ['/app', '--kp-relaunch'], env: {} })).toEqual({
      shouldContinue: true,
      hasLock: false,
      isRelaunch: true,
      allowMulti: false,
    });
    expect(appRelaunchRace.quit).not.toHaveBeenCalled();
  });

  it('releases single-instance lock and cleans stale mount env before quitAndInstall, restoring state on failure', () => {
    const order: string[] = [];
    const env: Record<string, string | undefined> = {
      APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
      APPDIR: '/tmp/.mount_TheKarmERazz',
      LD_LIBRARY_PATH: '/tmp/.mount_TheKarmERazz/usr/lib',
      PATH: '/tmp/.mount_TheKarmERazz:/usr/bin',
    };
    let envDuringInstall: Record<string, string | undefined> = {};

    const app = {
      isPackaged: true,
      releaseSingleInstanceLock: vi.fn(() => order.push('releaseLock')),
      requestSingleInstanceLock: vi.fn(() => {
        order.push('reacquireLock');
        return true;
      }),
    };
    const updater = Object.assign(new EventEmitter(), {
      quitAndInstall: vi.fn(() => {
        order.push('quitAndInstall');
        envDuringInstall = { ...env };
      }),
    });

    const okRes = runQuitAndInstall({
      app,
      autoUpdater: updater,
      platform: 'linux',
      isPackaged: true,
      env,
      execPath: '/tmp/.mount_TheKarmERazz/kardashev-project',
    });

    expect(okRes).toEqual({ ok: true, error: null });
    expect(order).toEqual(['releaseLock', 'quitAndInstall']);
    // AppImageUpdater.doInstall requires process.env.APPIMAGE, without stale mount paths
    expect(envDuringInstall.APPIMAGE).toBe('/home/lonefox/Applications/TheKardashevProject.AppImage');
    expect(envDuringInstall.APPDIR).toBeUndefined();
    expect('LD_LIBRARY_PATH' in envDuringInstall).toBe(false);
    expect(envDuringInstall.PATH).toBe('/usr/bin');

    // Failure path: BaseUpdater.install emits 'error' via dispatchError without throwing
    const failEnv: Record<string, string | undefined> = {
      APPIMAGE: '/home/lonefox/Applications/TheKardashevProject.AppImage',
      APPDIR: '/tmp/.mount_TheKarmERazz',
      LD_LIBRARY_PATH: '/tmp/.mount_TheKarmERazz/usr/lib',
    };
    const failUpdater = Object.assign(new EventEmitter(), {
      quitAndInstall: vi.fn(() => {
        failUpdater.emit('error', new Error('EACCES: cannot unlink AppImage'));
      }),
    });
    const failApp = {
      isPackaged: true,
      releaseSingleInstanceLock: vi.fn(),
      requestSingleInstanceLock: vi.fn(() => true),
    };

    const failRes = runQuitAndInstall({
      app: failApp,
      autoUpdater: failUpdater,
      platform: 'linux',
      isPackaged: true,
      env: failEnv,
      execPath: '/tmp/.mount_TheKarmERazz/kardashev-project',
    });

    expect(failRes.ok).toBe(false);
    expect(String((failRes.error as Error)?.message)).toContain('EACCES');
    expect(failApp.requestSingleInstanceLock).toHaveBeenCalledTimes(1);
    expect(failEnv.APPDIR).toBe('/tmp/.mount_TheKarmERazz');
    expect(failEnv.LD_LIBRARY_PATH).toBe('/tmp/.mount_TheKarmERazz/usr/lib');

    // Direct helper check for prepareEnvForAppImageUpdate
    const prepEnv: Record<string, string | undefined> = {
      APPIMAGE: '/opt/kp.AppImage',
      APPDIR: '/tmp/.mount_old',
      LD_LIBRARY_PATH: '/tmp/.mount_old/usr/lib',
    };
    prepareEnvForAppImageUpdate(prepEnv);
    expect(prepEnv.APPIMAGE).toBe('/opt/kp.AppImage');
    expect(prepEnv.APPDIR).toBeUndefined();
    expect('LD_LIBRARY_PATH' in prepEnv).toBe(false);
  });

  it('wires relaunchApp, acquireStartupLock, and runQuitAndInstall into electron/main.mjs', () => {
    const mainSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../electron/main.mjs'), 'utf8');
    expect(mainSrc).toMatch(/acquireStartupLock\s*\(/);
    expect(mainSrc).toMatch(/relaunchApp\s*\(/);
    expect(mainSrc).toMatch(/runQuitAndInstall\s*\(/);
    expect(mainSrc).not.toMatch(/app\.relaunch\s*\(/);
  });
});
