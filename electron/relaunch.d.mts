import type { SpawnOptions } from 'node:child_process';
import type fs from 'node:fs';

export const RELAUNCH_FLAG: '--kp-relaunch';

export interface FsLike {
  statSync(path: string): { isFile(): boolean; isDirectory(): boolean };
  accessSync(path: string, mode?: number): void;
  constants?: { X_OK: number };
}

export interface SpawnedChildLike {
  pid?: number;
  on?(event: 'error', listener: (err: Error) => void): unknown;
  unref?(): void;
}

export type SpawnFnLike = (command: string, args: readonly string[], options: SpawnOptions) => SpawnedChildLike;

export interface AppLifecycleLike {
  isPackaged?: boolean;
  relaunch(options?: { args?: string[]; execPath?: string }): void;
  exit(exitCode?: number): void;
  quit(): void;
  requestSingleInstanceLock(): boolean;
  releaseSingleInstanceLock?(): void;
}

export interface AutoUpdaterLike {
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  once?(event: 'error', listener: (err: unknown) => void): unknown;
  removeListener?(event: 'error', listener: (err: unknown) => void): unknown;
}

export interface AppImageDetectOptions {
  platform?: NodeJS.Platform;
  isPackaged?: boolean;
  env?: Record<string, string | undefined>;
  execPath?: string;
  argv?: string[];
}

export interface ResolveAppImageOptions extends AppImageDetectOptions {
  fsImpl?: FsLike | typeof fs;
}

export interface RelaunchOptions extends ResolveAppImageOptions {
  spawnFn?: SpawnFnLike;
  cwdFn?: () => string;
  homedirFn?: () => string;
  warn?: (...args: unknown[]) => void;
}

export type RelaunchResult =
  | {
      mode: 'appimage';
      execPath: string;
      args: string[];
      env: Record<string, string>;
      cwd: string | undefined;
    }
  | {
      mode: 'electron';
      args: string[];
    };

export function buildRelaunchArgs(argv?: string[]): string[];

export function isLinuxAppImage(opts?: AppImageDetectOptions): boolean;

export function resolveAppImageExecutable(opts?: ResolveAppImageOptions): string | null;

export function cleanAppImageEnv(
  env?: Record<string, string | undefined>,
  opts?: { keepAppImagePath?: boolean },
): Record<string, string>;

export function prepareEnvForAppImageUpdate(
  env?: Record<string, string | undefined>,
): Record<string, string | undefined>;

export function sanitizeStartupEnv(env?: Record<string, string | undefined>): void;

export function resolveRelaunchCwd(opts?: {
  env?: Record<string, string | undefined>;
  cwdFn?: () => string;
  homedirFn?: () => string;
  fsImpl?: FsLike | typeof fs;
}): string | undefined;

export function acquireStartupLock(
  app: Pick<AppLifecycleLike, 'requestSingleInstanceLock' | 'quit'>,
  opts?: { argv?: string[]; env?: Record<string, string | undefined> },
): {
  shouldContinue: boolean;
  hasLock: boolean;
  isRelaunch: boolean;
  allowMulti: boolean;
};

export function relaunchApp(
  app: Pick<AppLifecycleLike, 'isPackaged' | 'relaunch' | 'exit' | 'releaseSingleInstanceLock'>,
  opts?: RelaunchOptions,
): RelaunchResult;

export function runQuitAndInstall(opts: {
  app: Pick<AppLifecycleLike, 'isPackaged' | 'releaseSingleInstanceLock' | 'requestSingleInstanceLock'>;
  autoUpdater: AutoUpdaterLike;
  platform?: NodeJS.Platform;
  isPackaged?: boolean;
  env?: Record<string, string | undefined>;
  execPath?: string;
  argv?: string[];
}): { ok: boolean; error: unknown };
