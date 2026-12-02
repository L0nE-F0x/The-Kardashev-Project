import type { App } from 'electron';
import type { GpuStatus } from '../src/platform/platform';

export interface SavedGpuChoice {
  prefer: 'auto' | 'strong' | string;
  state: 'ok' | 'new' | 'trying' | 'failed' | string;
}

export interface CommandLineLike {
  appendSwitch(the_switch: string, value?: string): void;
  getSwitchValue?(the_switch: string): string;
  hasSwitch(the_switch: string): boolean;
  removeSwitch?(the_switch: string): void;
}

export interface EngineSwitchOptions {
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  isSteam?: boolean;
}

export interface LinuxGpuEnvOptions {
  env?: Record<string, string | undefined>;
  hasNvidia?: boolean;
}

export function mergeFeatureSwitch(commandLine: CommandLineLike, switchName: string, feature: string): void;

export function applyLinuxVulkanSwitches(
  commandLine: CommandLineLike,
  opts?: Pick<EngineSwitchOptions, 'platform' | 'env'>,
): boolean;

export function applyEngineSwitches(commandLine: CommandLineLike, opts?: EngineSwitchOptions): void;

export function applyLinuxGpuEnv(apply: boolean, opts?: LinuxGpuEnvOptions): void;

export function gpuStep(saved?: Partial<SavedGpuChoice> | null): {
  apply: boolean;
  next: { prefer: 'auto' | 'strong'; state: 'ok' | 'new' | 'trying' | 'failed' } | null;
};

export function countRealGpus(
  gpuInfo?: { gpuDevice?: Array<{ vendorId: number; deviceId?: number }> } | null,
  platform?: NodeJS.Platform,
): number | null;

export function createGpuManager(userDataDir: string): {
  applyAtStart(
    app: { commandLine: CommandLineLike },
    opts?: { platform?: NodeJS.Platform; env?: Record<string, string | undefined>; hasNvidia?: boolean },
  ): void;
  getStatus(app: App): Promise<GpuStatus>;
  setPreference(prefer: 'auto' | 'strong'): void;
  keep(): void;
};
