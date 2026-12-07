/**
 * Desktop lifecycle, single-instance lock, and Linux AppImage relaunch helpers.
 *
 * Why Linux AppImage needs its own relaunch path:
 * When running from an AppImage, `process.execPath` points inside the ephemeral FUSE squashfs mount
 * (`/tmp/.mount_<name>/kardashev-project`). Calling Electron's `app.relaunch()` without spawning the
 * outer `$APPIMAGE` executes that inner binary (or Electron's `--type=relauncher` helper from the same
 * mount) while `app.exit(0)` unmounts the FUSE filesystem, causing Chromium's `InitializeICU()` to fail
 * `mmap` on `icudtl.dat` and abort with `SIGTRAP`.
 *
 * Spawning the outer `$APPIMAGE` file detached with a sanitized environment lets the new AppImage mount
 * its own fresh FUSE filesystem from disk before Electron maps `icudtl.dat`, while stripping stale
 * `/tmp/.mount_*` paths and `APPIMAGE_SILENT_INSTALL` left behind by `AppRun` or `electron-updater`.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyLinuxGpuEnv } from './gpu.mjs';

export const RELAUNCH_FLAG = '--kp-relaunch';

/** Ephemeral mount/extract directories created by AppImage FUSE2/static runtimes. */
const EPHEMERAL_APPIMAGE_RE = /(?:^|\/)(?:\.mount_[^/:]+|appimage_extracted_[^/:]+)(?:\/|$)/;

/** Colon-delimited search paths to which `AppRun` prepends `${APPDIR}/...`. */
const COLON_PATH_ENV_KEYS = [
  'LD_LIBRARY_PATH',
  'PATH',
  'XDG_DATA_DIRS',
  'GSETTINGS_SCHEMA_DIR',
  'QT_PLUGIN_PATH',
  'PERLLIB',
  'GCONV_PATH',
  'PYTHONPATH',
];

/** Per-invocation AppImage & `electron-updater` variables that must not leak to child launches. */
const TRANSIENT_APPIMAGE_ENV_KEYS = [
  'APPDIR',
  'ARGV0',
  'OWD',
  'TARGET_APPIMAGE',
  'APPIMAGE_SILENT_INSTALL',
  'APPIMAGE_EXIT_AFTER_INSTALL',
];

function normalizePosixDir(dir) {
  if (typeof dir !== 'string') return '';
  const trimmed = dir.replace(/\/+$/, '');
  return trimmed || (dir.startsWith('/') ? '/' : '');
}

function isPathInside(candidate, parentDir) {
  if (typeof candidate !== 'string' || !candidate) return false;
  const base = normalizePosixDir(parentDir);
  if (!base || base === '/') return false;
  const normCandidate = candidate.replace(/\/+$/, '') || '/';
  return normCandidate === base || normCandidate.startsWith(`${base}/`);
}

function isEphemeralAppImagePath(candidate, appDir) {
  if (typeof candidate !== 'string' || !candidate) return false;
  return isPathInside(candidate, appDir) || EPHEMERAL_APPIMAGE_RE.test(candidate);
}

/**
 * Build relaunch CLI arguments from `argv`, preserving user flags (and `'.'` in `desktop:dev`)
 * while deduplicating `--kp-relaunch` so repeated restarts never grow `argv`.
 */
export function buildRelaunchArgs(argv = process.argv) {
  const cleanArgs = Array.isArray(argv) ? argv.slice(1).filter((arg) => arg !== RELAUNCH_FLAG) : [];
  return [...cleanArgs, RELAUNCH_FLAG];
}

/**
 * True when the current process is genuinely running as a packaged Linux AppImage.
 *
 * Guards against the outer-AppImage terminal trap (e.g. launching `desktop:dev`, `.deb`, or a Steam
 * unpacked build from inside a terminal hosted by another AppImage such as `Antigravity.AppImage`,
 * which exports its own `APPIMAGE` and `APPDIR` into child shells).
 */
export function isLinuxAppImage({
  platform = process.platform,
  isPackaged = false,
  env = process.env,
  execPath,
  argv,
} = {}) {
  if (platform !== 'linux' || !isPackaged) return false;
  const appImage = env?.APPIMAGE;
  if (typeof appImage !== 'string' || !appImage || appImage.includes('\0') || !path.posix.isAbsolute(appImage)) {
    return false;
  }

  // When both `env.APPDIR` and `execPath` are known, confirm this process actually executes from
  // that AppImage mount/extraction rather than inheriting `APPIMAGE` from a parent IDE/terminal.
  if (typeof env?.APPDIR === 'string' && env.APPDIR && typeof execPath === 'string' && execPath) {
    const execMatches = isEphemeralAppImagePath(execPath, env.APPDIR);
    const argvMatches = Array.isArray(argv) && argv.some((arg) => isEphemeralAppImagePath(arg, env.APPDIR));
    if (!execMatches && !argvMatches) return false;
  }

  return true;
}

/**
 * Return the validated executable `$APPIMAGE` path on disk when running as a packaged Linux AppImage,
 * or `null` when unavailable, missing, or unexecutable so callers can fall back safely.
 */
export function resolveAppImageExecutable({
  platform = process.platform,
  isPackaged = false,
  env = process.env,
  execPath,
  argv,
  fsImpl = fs,
} = {}) {
  if (!isLinuxAppImage({ platform, isPackaged, env, execPath, argv })) return null;
  const appImage = env.APPIMAGE;
  try {
    const stat = fsImpl.statSync(appImage);
    if (!stat.isFile()) return null;
    fsImpl.accessSync(appImage, fsImpl.constants?.X_OK ?? fs.constants.X_OK);
    return appImage;
  } catch {
    return null;
  }
}

/**
 * Produce a clean child environment for spawning an outer `$APPIMAGE`:
 * - Strips `APPIMAGE` (unless `keepAppImagePath` is set for `electron-updater`), `APPDIR`, `ARGV0`,
 *   `OWD`, `TARGET_APPIMAGE`, `APPIMAGE_SILENT_INSTALL`, and `APPIMAGE_EXIT_AFTER_INSTALL`.
 * - Removes ephemeral `/tmp/.mount_*`, `appimage_extracted_*`, and `APPDIR` entries from colon-separated
 *   search paths (`LD_LIBRARY_PATH`, `PATH`, `XDG_DATA_DIRS`, `GSETTINGS_SCHEMA_DIR`, etc.), deduplicates
 *   remaining entries, and deletes any search-path variable that becomes empty (never leaving `""`,
 *   which causes `ld.so` to search `.` when `LD_LIBRARY_PATH=""`).
 * - Clears discrete-GPU env vars previously injected by `electron/gpu.mjs` (`KARDASHEV_GPU_SWITCHED`)
 *   while preserving user-supplied GPU variables.
 */
export function cleanAppImageEnv(env = process.env, { keepAppImagePath = false } = {}) {
  const appDir = typeof env?.APPDIR === 'string' ? env.APPDIR : '';
  /** @type {Record<string, string>} */
  const clean = {};
  for (const [key, value] of Object.entries(env ?? {})) {
    if (typeof value === 'string') clean[key] = value;
  }

  if (!keepAppImagePath) delete clean.APPIMAGE;
  for (const key of TRANSIENT_APPIMAGE_ENV_KEYS) {
    delete clean[key];
  }
  if (clean.PYTHONHOME && isEphemeralAppImagePath(clean.PYTHONHOME, appDir)) {
    delete clean.PYTHONHOME;
  }

  for (const key of COLON_PATH_ENV_KEYS) {
    if (!(key in clean)) continue;
    const seen = new Set();
    const kept = [];
    for (const seg of clean[key].split(':')) {
      if (!seg) continue;
      if (isEphemeralAppImagePath(seg, appDir)) continue;
      if (seen.has(seg)) continue;
      seen.add(seg);
      kept.push(seg);
    }
    if (kept.length === 0) {
      delete clean[key];
    } else {
      clean[key] = kept.join(':');
    }
  }

  applyLinuxGpuEnv(false, { env: clean });
  return clean;
}

function replaceEnvInPlace(target, next) {
  for (const key of Object.keys(target)) {
    if (!(key in next)) delete target[key];
  }
  for (const [key, value] of Object.entries(next)) {
    target[key] = value;
  }
}

/**
 * Mutate `env` in-place before `electron-updater`'s `autoUpdater.quitAndInstall()` on Linux AppImage:
 * keeps `APPIMAGE` intact (required by `AppImageUpdater.doInstall`) while stripping stale mount paths
 * and transient variables so the newly spawned AppImage starts without stacked `/tmp/.mount_*` entries.
 */
export function prepareEnvForAppImageUpdate(env = process.env) {
  const cleaned = cleanAppImageEnv(env, { keepAppImagePath: true });
  replaceEnvInPlace(env, cleaned);
  return env;
}

/** Strip one-shot `electron-updater` AppImage installer flags once the main process has booted. */
export function sanitizeStartupEnv(env = process.env) {
  if (!env) return;
  delete env.APPIMAGE_SILENT_INSTALL;
  delete env.APPIMAGE_EXIT_AFTER_INSTALL;
}

/**
 * Pick a safe working directory for a detached AppImage relaunch that never points inside a dying
 * `/tmp/.mount_*` or `appimage_extracted_*` directory.
 */
export function resolveRelaunchCwd({
  env = process.env,
  cwdFn = () => process.cwd(),
  homedirFn = os.homedir,
  fsImpl = fs,
} = {}) {
  const appDir = typeof env?.APPDIR === 'string' ? env.APPDIR : '';
  const isSafeDir = (candidate) => {
    if (typeof candidate !== 'string' || !candidate || candidate.includes('\0') || !path.posix.isAbsolute(candidate)) {
      return false;
    }
    if (isEphemeralAppImagePath(candidate, appDir)) return false;
    try {
      return fsImpl.statSync(candidate).isDirectory();
    } catch {
      return false;
    }
  };

  if (isSafeDir(env?.OWD)) return env.OWD;

  let currentCwd = '';
  try {
    currentCwd = cwdFn();
  } catch {
    currentCwd = '';
  }
  if (isSafeDir(currentCwd)) return undefined;

  const home = (() => {
    try {
      return homedirFn();
    } catch {
      return '';
    }
  })();
  if (isSafeDir(home)) return home;
  return '/';
}

/**
 * Acquire the Electron single-instance lock on startup, including on `--kp-relaunch` runs so a
 * restarted session remains protected against duplicate launches (and suppressing window creation
 * when a non-relaunch duplicate instance quits).
 */
export function acquireStartupLock(app, { argv = process.argv, env = process.env } = {}) {
  sanitizeStartupEnv(env);
  const allowMulti = env?.KP_MULTI_INSTANCE === '1';
  const isRelaunch = Array.isArray(argv) && argv.includes(RELAUNCH_FLAG);
  const hasLock = allowMulti ? true : Boolean(app.requestSingleInstanceLock());
  if (!hasLock && !isRelaunch) {
    app.quit();
    return { shouldContinue: false, hasLock: false, isRelaunch, allowMulti };
  }
  return { shouldContinue: true, hasLock, isRelaunch, allowMulti };
}

/**
 * Restart the desktop app cleanly across Linux AppImage, Linux `.deb`/Steam, `desktop:dev`,
 * Windows, and macOS:
 * - Releases the single-instance lock synchronously first so the replacement process acquires it.
 * - On packaged Linux AppImage with a valid executable `$APPIMAGE`, spawns the outer `$APPIMAGE`
 *   detached with sanitized `env`, safe `cwd`, and deduplicated `--kp-relaunch`, then calls `app.exit(0)`.
 * - Falls back to `app.relaunch({ args })` + `app.exit(0)` everywhere else or if `$APPIMAGE` is
 *   missing/unexecutable or `spawn` fails.
 */
export function relaunchApp(
  app,
  {
    platform = process.platform,
    isPackaged = Boolean(app?.isPackaged),
    argv = process.argv,
    env = process.env,
    execPath,
    spawnFn = spawn,
    fsImpl = fs,
    cwdFn,
    homedirFn,
    warn = console.warn,
  } = {},
) {
  const args = buildRelaunchArgs(argv);
  if (env?.KP_MULTI_INSTANCE !== '1') {
    app.releaseSingleInstanceLock?.();
  }

  const appImagePath = resolveAppImageExecutable({
    platform,
    isPackaged,
    env,
    execPath,
    argv,
    fsImpl,
  });

  if (appImagePath) {
    const appImageArgv =
      Array.isArray(argv) &&
      argv.length >= 2 &&
      !isEphemeralAppImagePath(argv[0], env?.APPDIR) &&
      isEphemeralAppImagePath(argv[1], env?.APPDIR)
        ? argv.slice(1)
        : argv;
    const appImageArgs = appImageArgv === argv ? args : buildRelaunchArgs(appImageArgv);
    const cleanEnv = cleanAppImageEnv(env);
    const cwd = resolveRelaunchCwd({ env, cwdFn, homedirFn, fsImpl });
    try {
      const child = spawnFn(appImagePath, appImageArgs, {
        detached: true,
        stdio: 'ignore',
        env: cleanEnv,
        ...(cwd ? { cwd } : {}),
      });
      child?.on?.('error', () => {});
      const spawnedOk = child != null && (!('pid' in child) || (typeof child.pid === 'number' && child.pid > 0));
      if (spawnedOk) {
        child.unref?.();
        app.exit(0);
        return { mode: 'appimage', execPath: appImagePath, args: appImageArgs, env: cleanEnv, cwd };
      }
      warn(`[relaunch] Failed to spawn AppImage "${appImagePath}" (no child PID); falling back to app.relaunch.`);
    } catch (err) {
      warn(`[relaunch] Failed to spawn AppImage "${appImagePath}"; falling back to app.relaunch:`, err);
    }
  }

  if (env) {
    applyLinuxGpuEnv(false, { env });
  }
  app.relaunch({ args });
  app.exit(0);
  return { mode: 'electron', args };
}

/**
 * Run `autoUpdater.quitAndInstall(false, true)` safely:
 * - On Linux AppImage, strips stale `/tmp/.mount_*` entries and transient installer flags from `env`
 *   while keeping `env.APPIMAGE` intact for `AppImageUpdater.doInstall`.
 * - Releases the single-instance lock synchronously before `quitAndInstall` (which spawns the new
 *   AppImage synchronously before `setImmediate(() => app.quit())`).
 * - If `quitAndInstall` fails synchronously or dispatches an `'error'` event, restores `env` and
 *   re-acquires the single-instance lock so the running session can recover cleanly.
 */
export function runQuitAndInstall({
  app,
  autoUpdater,
  platform = process.platform,
  isPackaged = Boolean(app?.isPackaged),
  env = process.env,
  execPath,
  argv,
}) {
  const allowMulti = env?.KP_MULTI_INSTANCE === '1';
  const appImage = isLinuxAppImage({ platform, isPackaged, env, execPath, argv });
  const envBackup = appImage && env ? { ...env } : null;

  let dispatchedError = null;
  const onError = (err) => {
    dispatchedError = err ?? new Error('Update install failed.');
  };
  autoUpdater?.once?.('error', onError);

  if (appImage && env) {
    prepareEnvForAppImageUpdate(env);
  }
  if (!allowMulti) {
    app.releaseSingleInstanceLock?.();
  }

  try {
    autoUpdater.quitAndInstall(false, true);
  } catch (err) {
    dispatchedError = err;
  } finally {
    autoUpdater?.removeListener?.('error', onError);
  }

  if (dispatchedError) {
    if (envBackup && env) {
      replaceEnvInPlace(env, envBackup);
    }
    if (!allowMulti) {
      app.requestSingleInstanceLock?.();
    }
    return { ok: false, error: dispatchedError };
  }

  return { ok: true, error: null };
}
