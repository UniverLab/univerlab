/** Basamento background: fractures cut into graphite stone.
 *
 *  At rest, a fixed network of hairline fractures sits in limestone ink at a
 *  low alpha. The cursor is a lantern: inside its radius the fractures turn to
 *  the essence colour and a soft glow lifts the mineral. The network is drawn
 *  from a seed, so every visit shows the same stone. Under reduced motion the
 *  stone is drawn once and only the lantern is repainted when the pointer moves.
 */
import { hostCanvas, pointerIn, loop } from './runtime';
import type { Fondo, FondoOpts, MountFondo } from './runtime';

export const INK = '#f1ede4';
export const LANTERN = '#b8825a';
export const REST_ALPHA = 0.06;
export const LANTERN_R = 300;
export const SEED = 1729;
export const FRACTURES = 46;

/** Mulberry32: a small seeded generator, so the stone never changes between visits. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fracture polylines in unit-square coordinates. Every fifth one branches once. */
export function fractures(seed = SEED, count = FRACTURES): [number, number][][] {
  const rand = rng(seed);
  const lines: [number, number][][] = [];
  for (let i = 0; i < count; i++) {
    let x = rand();
    let y = rand();
    let a = rand() * Math.PI * 2;
    const path: [number, number][] = [[x, y]];
    const steps = 4 + Math.floor(rand() * 6);
    for (let s = 0; s < steps; s++) {
      a += (rand() - 0.5) * 1.1;
      const len = 0.04 + rand() * 0.07;
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      path.push([x, y]);
      if (i % 5 === 0 && s === Math.floor(steps / 2)) {
        lines.push([[x, y], [x + Math.cos(a + 0.9) * 0.05, y + Math.sin(a + 0.9) * 0.05]]);
      }
    }
    lines.push(path);
  }
  return lines;
}

export const mount: MountFondo = (host: HTMLElement, opts: FondoOpts): Fondo => {
  const { canvas, ctx, size } = hostCanvas(host);
  const lines = fractures();
  const pointer = { x: 0, y: 0, on: false };

  const strokeAll = (w: number, h: number) => {
    ctx.beginPath();
    for (const path of lines) {
      ctx.moveTo(path[0][0] * w, path[0][1] * h);
      for (let k = 1; k < path.length; k++) ctx.lineTo(path[k][0] * w, path[k][1] * h);
    }
    ctx.stroke();
  };

  const draw = () => {
    const { w, h, dpr } = size();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1;
    ctx.strokeStyle = INK;
    ctx.globalAlpha = REST_ALPHA;
    strokeAll(w, h);
    if (!pointer.on) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, LANTERN_R, 0, Math.PI * 2);
    ctx.clip();
    const glow = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, LANTERN_R);
    glow.addColorStop(0, 'rgba(184, 130, 90, 0.22)');
    glow.addColorStop(1, 'rgba(184, 130, 90, 0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = glow;
    ctx.fillRect(pointer.x - LANTERN_R, pointer.y - LANTERN_R, LANTERN_R * 2, LANTERN_R * 2);
    ctx.strokeStyle = LANTERN;
    ctx.globalAlpha = 0.85;
    strokeAll(w, h);
    ctx.restore();
  };

  const onMove = (x: number, y: number) => {
    pointer.x = x;
    pointer.y = y;
    pointer.on = true;
    if (opts.reduced) draw();
  };
  const onLeave = () => {
    pointer.on = false;
    if (opts.reduced) draw();
  };

  const unsub = pointerIn(host, onMove, onLeave);
  let stop = () => {};
  if (opts.reduced) draw();
  else stop = loop(host, () => draw());

  return {
    setNight() {},
    destroy() {
      unsub();
      stop();
      canvas.remove();
    },
  };
};
