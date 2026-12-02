/**
 * The website hero's Earth: the game's own globe (render3d/globe/earth.ts — land, relief, sea, city lights,
 * clouds, the atmosphere) with the sun where it really is right now. Loaded once the page is idle (three.js comes
 * in its own chunk). Returns false without WebGPU/WebGL (the page shows a still instead).
 */
import * as THREE from 'three/webgpu';
import { atmosphereMaterial, cloudMaterial, dir, earthMaterial, earthTextures, R } from '../render3d/globe/earth';
import { probeGpuInfo } from '../render3d/quality';
import type { MapLod } from '../world/mapData';
import { subsolar } from '../world/sun';

export async function spinGlobe3d(canvas: HTMLCanvasElement, lod: MapLod, still: boolean, view: { lon: number }): Promise<boolean> {
  let renderer: THREE.WebGPURenderer;
  try {
    const probe = await probeGpuInfo();
    renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      alpha: true,
      // Omit powerPreference so WebGPU picks the browser's compositor-matched adapter (forcing 'low-power'
      // on dual-GPU systems can cause cross-GPU Vulkan swapchain allocation failures / device loss).
      forceWebGL: probe.preferForceWebGL,
    });
    await renderer.init();
  } catch {
    return false;
  }
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);

  const tex = earthTextures(lod);
  const earthMat = earthMaterial(tex, lod.W, lod.H);
  const cloudMat = cloudMaterial(tex);
  const atmo = atmosphereMaterial(1.1);
  const scene = new THREE.Scene();
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 192, 96), earthMat);
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.009, 128, 64), cloudMat);
  clouds.renderOrder = 2;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R * 1.1, 96, 48), atmo);
  shell.renderOrder = 3;
  scene.add(earth, clouds, shell);
  cloudMat.u.opacity.value = 0.85;

  const camera = new THREE.PerspectiveCamera(30, 1, 10, 2000);
  // the planet fills ~80% of the square (as .globe-shade's disc), its atmosphere just inside the edge
  const DIST = (R * 1.12) / Math.sin((camera.fov * Math.PI) / 360);

  const size = () => {
    const w = canvas.clientWidth || 480;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, w, false);
  };
  size();
  window.addEventListener('resize', size);

  const lat = 18;
  let visible = true;
  new IntersectionObserver((e) => (visible = e[0].isIntersecting)).observe(canvas);
  let time = 0;
  let last = performance.now();
  const draw = () => {
    const ss = subsolar(new Date());
    const sunDir = dir(ss.lon, ss.lat);
    earthMat.u.sunDir.value.copy(sunDir);
    cloudMat.u.sunDir.value.copy(sunDir);
    atmo.u.sunDir.value.copy(sunDir);
    const shift = (time * 0.0016) % 1;
    earthMat.u.cloudShift.value = shift;
    cloudMat.u.cloudShift.value = shift;
    camera.position.copy(dir(view.lon, lat)).multiplyScalar(DIST);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  };
  draw();
  canvas.classList.add('ready');
  if (still) return true;
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (visible && !document.hidden) {
      time += dt;
      view.lon -= dt * 6; // west → east
      draw();
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return true;
}
