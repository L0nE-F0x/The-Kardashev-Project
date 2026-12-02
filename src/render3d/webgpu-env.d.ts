/**
 * Minimal ambient WebGPU DOM types (TS 7.0 lib.dom.d.ts does not bundle WebGPU interfaces and
 * @webgpu/types is not installed). Covers only the adapter/device/queue surface used by quality.ts
 * and stage3d.ts.
 */
interface GPUAdapterInfo {
  readonly vendor: string;
  readonly architecture: string;
  readonly device: string;
  readonly description: string;
  readonly isFallbackAdapter?: boolean;
}

interface GPUQueue {
  onSubmittedWorkDone(): Promise<undefined>;
}

interface GPUDevice {
  readonly queue: GPUQueue;
  readonly features: ReadonlySet<string>;
}

interface GPUAdapter {
  readonly features: ReadonlySet<string>;
  readonly isFallbackAdapter?: boolean;
  readonly info?: GPUAdapterInfo;
  requestAdapterInfo?(): Promise<GPUAdapterInfo>;
}

interface GPURequestAdapterOptions {
  powerPreference?: 'low-power' | 'high-performance';
  forceFallbackAdapter?: boolean;
}

interface GPU {
  requestAdapter(options?: GPURequestAdapterOptions): Promise<GPUAdapter | null>;
}

interface Navigator {
  readonly gpu?: GPU;
}
