import * as THREE from "three";

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far p is between a and b, 0..1. */
export const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
export const ease = (t: number) => t * t * (3 - 2 * t);
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const loader = new THREE.TextureLoader();

/** Textures live in public/ly-vang. Room and wood are CC0 scans; the bottle is the store's product photo. */
export async function loadTexture(name: string, color = false) {
  const texture = await loader.loadAsync(`/ly-vang/${name}.webp`);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Scroll position 0..1 that follows the finger, but never plays faster than `max` per second. */
export function createScroller(max: number, still: boolean) {
  const target = () => {
    const page = document.documentElement;
    return clamp(window.scrollY / Math.max(1, page.scrollHeight - window.innerHeight));
  };
  let p = target();
  let v = 0;
  return (dt: number) => {
    const goal = target();
    if (still) return (p = goal);
    const want = clamp((goal - p) * 5, -max, max);
    v += (want - v) * Math.min(1, dt * 9);
    p = clamp(p + v * dt);
    if (Math.abs(goal - p) < 0.0004) p = goal;
    return p;
  };
}

/** Mouse position -1..1 and its speed, smoothed. */
export function createPointer(signal: AbortSignal) {
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, step };
  let toX = 0;
  let toY = 0;
  window.addEventListener(
    "pointermove",
    (e) => {
      toX = (e.clientX / window.innerWidth) * 2 - 1;
      toY = (e.clientY / window.innerHeight) * 2 - 1;
    },
    { passive: true, signal },
  );
  function step(dt: number) {
    const k = Math.min(1, dt * 4);
    const dx = (toX - pointer.x) * k;
    const dy = (toY - pointer.y) * k;
    pointer.x += dx;
    pointer.y += dy;
    pointer.vx = dx / Math.max(dt, 0.001);
    pointer.vy = dy / Math.max(dt, 0.001);
  }
  return pointer;
}
