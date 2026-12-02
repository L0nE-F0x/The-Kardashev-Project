/**
 * Settings → Display → Graphics card: run the game on the stronger GPU of a machine that has two,
 * plus Chromium/Electron graphics & Linux Vulkan/WebGPU command-line switch setup.
 *
 * Chromium picks its GPU and graphics backend when its GPU process starts, so the choice lives in
 * `<userData>/gpu.json` and switches/env vars are applied before `app.whenReady()`. A new discrete-GPU
 * choice is on trial (`trying`) until the player confirms the picture (`gpuKeep`): if a start finds the
 * last trial unconfirmed, it reverts to automatic by itself so a broken driver setup never traps the
 * player on a black window.
 */
import fs from 'node:fs';
import path from 'node:path';

const MARK = 'KARDASHEV_GPU_SWITCHED';
const LINUX_GPU_VARS = ['DRI_PRIME', '__NV_PRIME_RENDER_OFFLOAD', '__GLX_VENDOR_LIBRARY_NAME', '__VK_LAYER_NV_optimus'];
/**
 * Software/virtual PCI & Vulkan vendor IDs:
 * - 0x0000 / 0xffff: unspecified / virtual adapters
 * - 0x1414: Microsoft Basic Render Driver (WARP)
 * - 0x1ae0: Google SwiftShader (Vulkan)
 * - 0x10005: Mesa VK_VENDOR_ID_MESA (llvmpipe / lavapipe)
 */
const SOFTWARE_VENDORS = new Set([0x0000, 0x1414, 0x1ae0, 0xffff, 0x10005]);

/** Split a Chromium comma-separated feature list (`enable-features` / `disable-features`). */
function splitFeatures(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
}

/** True when a Chromium feature token matches `name` (exact or with `:param` / `<Trial` suffix). */
function matchesFeature(token, name) {
  return token === name || token.startsWith(`${name}:`) || token.startsWith(`${name}<`);
}

/**
 * Safely merge `feature` into a Chromium comma-separated switch (e.g. `enable-features`)
 * without clobbering existing features or duplicating an already-present entry.
 */
export function mergeFeatureSwitch(commandLine, switchName, feature) {
  const existing = splitFeatures(commandLine.getSwitchValue?.(switchName));
  if (existing.some((f) => matchesFeature(f, feature))) return;
  const merged = [...existing, feature].join(',');
  commandLine.removeSwitch?.(switchName);
  commandLine.appendSwitch(switchName, merged);
}

/** True when an environment toggle is explicitly enabled (`1` or `true`). */
function envFlag(value) {
  return value === '1' || value === 'true';
}

/** True when `env` indicates a Wayland desktop session. */
function isWaylandSession(env) {
  return Boolean(env.WAYLAND_DISPLAY?.trim()) || String(env.XDG_SESSION_TYPE ?? '').trim().toLowerCase() === 'wayland';
}

/**
 * True when the current Linux switches/environment would select Wayland Ozone.
 * Chromium's Wayland Ozone backend (`wayland_surface_factory.cc`) is incompatible with Vulkan
 * (`--use-angle=vulkan` + `enable-features=Vulkan`) and produces a transparent invisible window.
 */
function wouldUseWaylandOzone(commandLine, env) {
  const ozonePlatform = String(commandLine.getSwitchValue?.('ozone-platform') ?? '').trim().toLowerCase();
  if (ozonePlatform) return ozonePlatform === 'wayland';

  const ozoneHint = String(commandLine.getSwitchValue?.('ozone-platform-hint') ?? '').trim().toLowerCase();
  if (ozoneHint) {
    if (ozoneHint === 'wayland') return true;
    if (ozoneHint === 'auto') return !env.DISPLAY?.trim() || isWaylandSession(env);
    return false;
  }

  return isWaylandSession(env) && !env.DISPLAY?.trim();
}

/**
 * True when Vulkan/WebGPU is wanted on Linux (before automatic Ozone platform selection).
 * Excludes non-Linux, `KP_NO_VULKAN=1/true`, `KP_WAYLAND=1/true`, explicit software/Vulkan-disable
 * switches, and explicit Wayland Ozone switches.
 */
function wantsLinuxVulkan(commandLine, { platform = process.platform, env = process.env } = {}) {
  if (platform !== 'linux') return false;
  if (envFlag(env.KP_NO_VULKAN) || envFlag(env.KP_WAYLAND)) return false;

  // Respect explicit software-rendering, safe-mode, or Vulkan-disable flags.
  if (commandLine.hasSwitch('disable-gpu') || commandLine.hasSwitch('disable-vulkan')) return false;
  const useGl = String(commandLine.getSwitchValue?.('use-gl') ?? '').trim().toLowerCase();
  const useAngle = String(commandLine.getSwitchValue?.('use-angle') ?? '').trim().toLowerCase();
  if (useGl === 'swiftshader' || useAngle === 'swiftshader') return false;
  const disabledFeatures = splitFeatures(commandLine.getSwitchValue?.('disable-features'));
  if (disabledFeatures.some((f) => matchesFeature(f, 'Vulkan'))) return false;

  const ozonePlatform = String(commandLine.getSwitchValue?.('ozone-platform') ?? '').trim().toLowerCase();
  if (ozonePlatform === 'wayland') return false;
  const ozoneHint = String(commandLine.getSwitchValue?.('ozone-platform-hint') ?? '').trim().toLowerCase();
  if (!ozonePlatform && ozoneHint === 'wayland') return false;

  return true;
}

/**
 * Enable Vulkan on Linux desktops and Steam Deck (RADV / NVIDIA) so Electron 45 / Chromium 156
 * exposes hardware WebGPU without `--enable-unsafe-webgpu` (which would trap fallback on CPU SwiftShader).
 *
 * - Windows & macOS already get hardware WebGPU (D3D12 / Metal) + WebGL2 fallback out of the box.
 * - Never combines Vulkan with Wayland Ozone (Chromium's `wayland_surface_factory.cc` rejects Vulkan
 *   on Wayland and produces a transparent window): skips Vulkan when `--ozone-platform=wayland`,
 *   `KP_WAYLAND=1/true`, or `ozone-platform-hint=auto` would select Wayland.
 * - Opt out on Linux via `KP_NO_VULKAN=1/true`, `KP_WAYLAND=1/true`, or explicit software/safe-mode switches.
 * - Preserves any pre-existing `use-angle` value and merges `Vulkan` into `enable-features`.
 */
export function applyLinuxVulkanSwitches(commandLine, { platform = process.platform, env = process.env } = {}) {
  if (!wantsLinuxVulkan(commandLine, { platform, env })) return false;
  if (wouldUseWaylandOzone(commandLine, env)) return false;

  if (!commandLine.hasSwitch('use-angle')) {
    commandLine.appendSwitch('use-angle', 'vulkan');
  }
  mergeFeatureSwitch(commandLine, 'enable-features', 'Vulkan');
  return true;
}

/**
 * Apply Chromium/Electron engine switches before `app.whenReady()` spawns the GPU and audio processes.
 * Never passes `enable-unsafe-webgpu` in production: if hardware Vulkan is unavailable, `navigator.gpu`
 * must decline cleanly so the renderer falls back to hardware WebGL2 instead of CPU SwiftShader WebGPU.
 */
export function applyEngineSwitches(commandLine, { platform = process.platform, env = process.env, isSteam = false } = {}) {
  // Desktop games should play title music on launch without waiting for a browser-tab click gesture.
  commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  // Never fall back to software SwiftShader because of conservative browser driver blocklists.
  commandLine.appendSwitch('ignore-gpu-blocklist');
  commandLine.appendSwitch('enable-gpu-rasterization');

  if (platform === 'linux') {
    const hasExplicitOzone = commandLine.hasSwitch('ozone-platform') || commandLine.hasSwitch('ozone-platform-hint');
    const hasDisplay = Boolean(env.DISPLAY?.trim());
    const wantWayland = envFlag(env.KP_WAYLAND);
    const vulkanWanted = wantsLinuxVulkan(commandLine, { platform, env });

    if (!hasExplicitOzone) {
      if (vulkanWanted && hasDisplay) {
        // Chromium's Wayland Ozone backend is incompatible with Vulkan (`wayland_surface_factory.cc`),
        // producing a transparent invisible window. Route through X11/XWayland when `DISPLAY` is available
        // so both X11 and Wayland desktops (Hyprland, GNOME, KDE, Steam Deck) get hardware Vulkan WebGPU
        // (and Steam's Shift+Tab overlay hooks cleanly too).
        commandLine.appendSwitch('ozone-platform', 'x11');
      } else if (!vulkanWanted && isSteam && hasDisplay && !wantWayland) {
        // Under Steam / Steam Deck Gamescope with Vulkan disabled, X11/XWayland still lets Steam's overlay hook cleanly.
        commandLine.appendSwitch('ozone-platform', 'x11');
      } else {
        // Pure Wayland without XWayland (`!DISPLAY`), explicit `KP_WAYLAND`, or `KP_NO_VULKAN` on standalone desktop:
        // let Ozone auto-select and skip Vulkan below so Wayland never gets combined with Vulkan.
        commandLine.appendSwitch('ozone-platform-hint', 'auto');
      }
    }

    applyLinuxVulkanSwitches(commandLine, { platform, env });
  }
}

/**
 * Apply or clear Linux hybrid-GPU environment variables so OpenGL, EGL, and Vulkan/WebGPU
 * (Dawn + ANGLE-Vulkan) all target the discrete GPU when selected:
 * - NVIDIA Optimus: `__NV_PRIME_RENDER_OFFLOAD=1` activates `VK_LAYER_NV_optimus` and GLVND PRIME
 *   offload, `__VK_LAYER_NV_optimus=NVIDIA_only` pins Vulkan/WebGPU enumeration to NVIDIA, and
 *   `__GLX_VENDOR_LIBRARY_NAME=nvidia` covers X11 GLX fallback.
 * - AMD / Intel Mesa hybrid: `DRI_PRIME=1` is honored by both Mesa OpenGL/EGL and
 *   `VK_LAYER_MESA_device_select` for Vulkan/WebGPU.
 *
 * When reverting to `auto`, only clears variables that we previously set (`KARDASHEV_GPU_SWITCHED`),
 * leaving any user-configured environment untouched.
 */
export function applyLinuxGpuEnv(apply, { env = process.env, hasNvidia } = {}) {
  if (apply) {
    const nvidia = hasNvidia ?? fs.existsSync('/proc/driver/nvidia/version');
    if (nvidia) {
      env.__NV_PRIME_RENDER_OFFLOAD = '1';
      env.__GLX_VENDOR_LIBRARY_NAME = 'nvidia';
      env.__VK_LAYER_NV_optimus = 'NVIDIA_only';
      if (env[MARK]) delete env.DRI_PRIME;
    } else {
      env.DRI_PRIME = '1';
      if (env[MARK]) {
        delete env.__NV_PRIME_RENDER_OFFLOAD;
        delete env.__GLX_VENDOR_LIBRARY_NAME;
        delete env.__VK_LAYER_NV_optimus;
      }
    }
    env[MARK] = '1';
  } else if (env[MARK]) {
    for (const key of LINUX_GPU_VARS) delete env[key];
    delete env[MARK];
  }
}

/** Pure state transition at launch: returns whether to apply discrete-GPU switches and any state update to persist. */
export function gpuStep(saved) {
  const prefer = saved?.prefer === 'strong' ? 'strong' : 'auto';
  const state = typeof saved?.state === 'string' ? saved.state : 'ok';
  if (prefer !== 'strong') return { apply: false, next: null };
  switch (state) {
    case 'trying':
      return { apply: false, next: { prefer: 'auto', state: 'failed' } };
    case 'new':
      return { apply: true, next: { prefer: 'strong', state: 'trying' } };
    case 'ok':
      return { apply: true, next: null };
    default:
      return { apply: false, next: null };
  }
}

/** Count real hardware GPUs from Linux `/dev/dri` and/or Chromium's `app.getGPUInfo('basic')`. */
export function countRealGpus(gpuInfo, platform = process.platform) {
  let driCount = null;
  if (platform === 'linux') {
    try {
      driCount = fs.readdirSync('/dev/dri').filter((f) => f.startsWith('renderD')).length;
    } catch {
      driCount = null;
    }
  }
  const devices = Array.isArray(gpuInfo?.gpuDevice)
    ? gpuInfo.gpuDevice.filter((d) => d && typeof d.vendorId === 'number' && !SOFTWARE_VENDORS.has(d.vendorId))
    : null;
  if (devices && devices.length > 0) {
    // Deduplicate by vendorId:deviceId in case virtual sub-devices appear
    const unique = new Set(devices.map((d) => `${d.vendorId}:${d.deviceId ?? 0}`));
    return driCount !== null ? Math.max(driCount, unique.size) : unique.size;
  }
  return driCount;
}

export function createGpuManager(userDataDir) {
  const file = path.join(userDataDir, 'gpu.json');
  let active = false;

  const load = () => {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        prefer: raw?.prefer === 'strong' ? 'strong' : 'auto',
        state: ['ok', 'new', 'trying', 'failed'].includes(raw?.state) ? raw.state : 'ok',
      };
    } catch {
      return { prefer: 'auto', state: 'ok' };
    }
  };

  const store = (next) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next));
  };

  const applyAtStart = (app, { platform = process.platform, env = process.env, hasNvidia } = {}) => {
    const { apply, next } = gpuStep(load());
    if (next) {
      try {
        store(next);
      } catch {
        // If we cannot persist the trial marker, refuse to start a trial that could repeat forever.
        return;
      }
    }
    if (apply) {
      app.commandLine.appendSwitch('force_high_performance_gpu');
      if (platform === 'linux') {
        applyLinuxGpuEnv(true, { env, hasNvidia });
      }
      active = true;
    } else {
      applyLinuxGpuEnv(false, { env });
    }
  };

  const getStatus = async (app) => {
    const saved = load();
    let info = null;
    try {
      info = await app.getGPUInfo('basic');
    } catch {
      info = null;
    }
    const os =
      process.platform === 'linux' ? 'linux' : process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'other';
    return {
      os,
      gpus: countRealGpus(info, process.platform),
      prefer: saved.prefer,
      state: saved.state,
      active,
    };
  };

  const setPreference = (prefer) => {
    const strong = prefer === 'strong';
    store({ prefer: strong ? 'strong' : 'auto', state: strong ? 'new' : 'ok' });
  };

  const keep = () => {
    const saved = load();
    if (saved.prefer === 'strong') store({ prefer: 'strong', state: 'ok' });
  };

  return { applyAtStart, getStatus, setPreference, keep };
}
