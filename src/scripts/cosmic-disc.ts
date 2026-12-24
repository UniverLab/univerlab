// The deep-time disc of Plate I, drawn on a canvas: one dot per life seen from
// the centre, outward the past, as in the rings of a tree (a port of the
// approved prototype's disco()). The still layers (the dots, the rings, the
// labels, the paper) are drawn once per number of lives and per colour, into
// offscreen canvases; each frame then only turns the dot field, composites the
// two layers and draws the beat, so a held scroll costs a few draws, not 46 000.
import type { Milestones } from '../lib/cosmic-time';

export interface DiscColors {
  ink: string;
  accent: string;
  bg: string;
}

export interface DiscLabels {
  life: string;
  sun: string;
  earthSun: string;
  beforeSun: string;
  species: string;
}

export interface DiscOptions {
  milestones: Milestones;
  labels: DiscLabels;
  /** The page's serif family, read from the caption so the canvas uses the site's fonts. */
  family: () => string;
}

export interface Disc {
  /** Sizes the canvas to w×h CSS px at device ratio dpr. */
  resize(w: number, h: number, dpr: number): void;
  /** Re-reads colours; the still layers are redrawn on the next draw. */
  setColors(c: DiscColors): void;
  /** Draws N lives at opacity o; beat in 0…1 of the current second; latido: the beat ring shows; rot: radians. */
  draw(n: number, o: number, beat: number, latido: boolean, rot: number): void;
}

const AU = 2.399963;
const GB = 46000;
let GALAXIES: Float32Array | null = null;
/** Positions of the 46 000 galaxies of the universe on a golden spiral, computed once. */
function galaxies(): Float32Array {
  if (GALAXIES) return GALAXIES;
  const cb = new Float32Array(GB * 2);
  for (let i = 0; i < GB; i++) {
    const r = Math.sqrt(i + (i ? 0.35 : 0));
    cb[2 * i] = r * Math.cos(i * AU);
    cb[2 * i + 1] = r * Math.sin(i * AU);
  }
  GALAXIES = cb;
  return cb;
}

const cl = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sm = (a: number, b: number, x: number) => {
  const t = cl((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function offscreen(): HTMLCanvasElement {
  return document.createElement('canvas');
}

export function createDisc(canvas: HTMLCanvasElement, opts: DiscOptions): Disc {
  const m = opts.milestones;
  const species = m.species;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  let W = 0;
  let H = 0;
  let D = 1;
  let colors: DiscColors = { ink: '#1d1510', accent: '#87222c', bg: '#f4f0ea' };
  let key = '';
  const dots = offscreen();
  const over = offscreen();

  const arco = (
    g: CanvasRenderingContext2D, x: number, y: number, r: number, a: number, w: number, c: string, d?: number[],
  ) => {
    g.globalAlpha = a;
    g.strokeStyle = c;
    g.lineWidth = w;
    g.setLineDash(d || []);
    g.beginPath();
    g.arc(x, y, r, 0, 6.2832);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  };

  const letra = (
    g: CanvasRenderingContext2D, s: string, x: number, y: number, a: number, c = colors.ink,
  ) => {
    g.globalAlpha = a;
    g.font = `italic ${W < 560 ? 13.5 : 16}px ${opts.family()}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.strokeStyle = colors.bg;
    g.strokeText(s, x, y);
    g.fillStyle = c;
    g.fillText(s, x, y);
    g.globalAlpha = 1;
  };

  /** The dot field, centred in a square of side 2·half, unrotated: it is turned at draw time. */
  const drawDots = (g: CanvasRenderingContext2D, n: number, half: number, c: number, fuera: number) => {
    const GAL = galaxies();
    g.setTransform(D, 0, 0, D, 0, 0);
    g.clearRect(0, 0, 2 * half, 2 * half);
    g.translate(half, half);
    g.fillStyle = colors.ink;
    const j = sm(species * 1.2, species * 14, n);
    const cA = c * lerp(1, 0.8, j);
    const rA = cl(c * 0.34, 0.32, 3.4);
    const nA = Math.min(species, Math.ceil(n * 1.02));
    const rc = c * Math.sqrt(species) * 0.78;
    const jun = n > species * 1.1 ? sm(45, 80, rc) : 1;
    if (jun > 0) {
      for (let i = 1; i < nA; i++) {
        const r = cA * Math.sqrt(i + 0.35);
        if (r > fuera) break;
        const a = i * AU;
        const e = sm(0, 6, Math.sqrt(n * 1.02) - Math.sqrt(i));
        g.globalAlpha = 0.82 * e * jun;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (rA < 1.1) g.fillRect(x - rA, y - rA, 2 * rA, 2 * rA);
        else {
          g.beginPath();
          g.arc(x, y, rA, 0, 6.2832);
          g.fill();
        }
      }
    }
    if (n > species * 1.1) {
      const cB = c * Math.sqrt(species);
      const rb = cB * 0.78;
      const ap = sm(species * 1.1, species * 2.4, n);
      const nB = Math.min(GB, Math.ceil(Math.pow(fuera / cB, 2)));
      if (rb > 7) {
        const k = Math.max(12, Math.min(900, Math.round(rb * rb * 0.14)));
        const s = rb / Math.sqrt(k);
        const q = cl(s * 0.42, 0.7, 2);
        for (let i = jun < 1 ? 0 : 1; i < nB; i++) {
          g.globalAlpha = 0.8 * (i ? ap : 1 - jun);
          const x = GAL[2 * i] * cB;
          const y = GAL[2 * i + 1] * cB;
          for (let q2 = 0; q2 < k; q2++) {
            const r = s * Math.sqrt(q2 + 0.4);
            const a = q2 * AU + i;
            g.fillRect(x + Math.cos(a) * r - q / 2, y + Math.sin(a) * r - q / 2, q, q);
          }
        }
      } else {
        const u = n / species;
        const iv = m.life / species;
        const is = m.sun / species;
        const z = Math.max(0.62, rb * 1.1);
        const t = sm(60, 900, u);
        for (const [a0, b0, al] of [[1, iv, 0.95], [iv, is, 0.6], [is, GB, 0.4]] as const) {
          g.globalAlpha = lerp(0.8, al, t);
          const e = Math.min(nB, Math.floor(b0));
          if (z > 2.2) {
            for (let i = Math.floor(a0); i < e; i++) {
              g.beginPath();
              g.arc(GAL[2 * i] * cB, GAL[2 * i + 1] * cB, z * 0.55, 0, 6.2832);
              g.fill();
            }
          } else {
            for (let i = Math.floor(a0); i < e; i++) g.fillRect(GAL[2 * i] * cB - z / 2, GAL[2 * i + 1] * cB - z / 2, z, z);
          }
        }
      }
    }
    g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
  };

  /** Rings, labels and the paper that comes forward under the words. */
  const drawOver = (g: CanvasRenderingContext2D, n: number, cx: number, cy: number, c: number, R: number, fuera: number) => {
    g.setTransform(D, 0, 0, D, 0, 0);
    g.clearRect(0, 0, W, H);
    const an = (k: number, a: number, w: number, d?: number[]) => {
      const r = c * Math.sqrt(k);
      if (r < fuera && a > 0) arco(g, cx, cy, r + 1.5, a, w, colors.ink, d);
      return r;
    };
    const aE = sm(species * 0.86, species * 1.02, n) * (1 - sm(species * 3, species * 12, n));
    const rv = an(m.life, sm(0.86, 1.05, n / m.life), 1.2);
    const rs = an(m.sun, sm(0.9, 1.05, n / m.sun), 1);
    const ru = an(m.universe, sm(0.93, 1.01, n / m.universe), 1.4);
    if (aE > 0) arco(g, cx, cy, c * Math.sqrt(species) + 4, aE, 1, colors.ink, [2, 4]);
    const u = sm(0.93, 1.01, n / m.universe);
    if (u > 0) {
      arco(g, cx, cy, ru + 6, u * 0.7, 0.8, colors.ink, [1, 3]);
      letra(g, opts.labels.life, cx, cy + rv * 0.72, u);
      letra(g, opts.labels.sun, cx, cy - rs - 2, u);
      letra(g, opts.labels.beforeSun, cx, cy - (rs + ru) / 2 - 2, u * 0.8);
    }
    const v = sm(0.95, 1.05, n / m.life) * (1 - sm(1.5, 2.2, n / m.life));
    if (v > 0) letra(g, opts.labels.earthSun, cx, cy - rs - 2, v * sm(1.12, 1.3, n / m.life));
    const p = sm(species * 4e3, species * 1.1e4, n);
    if (p > 0) {
      const l = Math.min(60, R * 0.3);
      g.globalAlpha = p;
      g.strokeStyle = colors.accent;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx + 5, cy - 3);
      g.lineTo(cx + l * 0.5, cy - l * 0.42);
      g.lineTo(cx + l * 0.7, cy - l * 0.42);
      g.stroke();
      letra(g, opts.labels.species, cx + l * 0.7, cy - l * 0.42 - 10, p, colors.accent);
    }
    const a = sm(species * 1.5, species * 12, n);
    if (a > 0) {
      g.globalAlpha = a;
      const al = W < 560 ? 0.2 : 0.17;
      for (const [y0, y1] of [[0, H * al], [H, H * (1 - al * 0.85)]]) {
        const G = g.createLinearGradient(0, y0, 0, y1);
        G.addColorStop(0, colors.bg);
        G.addColorStop(0.62, colors.bg);
        G.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = G;
        g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
      }
      g.globalAlpha = 1;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  };

  /** Geometry of the disc for N lives in a W×H plate. */
  const geometry = (n: number) => {
    const cx = W / 2;
    const cy = H * (W < 560 ? 0.475 : 0.5);
    const R = Math.min(W * 0.46, H * (W < 560 ? 0.36 : 0.385));
    const c = R / Math.sqrt(n);
    const fuera = Math.hypot(W, H) * 0.6;
    // Reaches the farthest corner of the plate, so a turned field never shows its edge.
    const half = Math.ceil(Math.hypot(cx, Math.max(cy, H - cy)));
    return { cx, cy, R, c, fuera, half };
  };

  const ensure = (n: number) => {
    const k = `${n}|${W}x${H}x${D}|${colors.ink}|${colors.accent}|${colors.bg}`;
    if (k === key) return;
    key = k;
    const { cx, cy, R, c, fuera, half } = geometry(n);
    dots.width = dots.height = Math.ceil(2 * half * D);
    over.width = canvas.width;
    over.height = canvas.height;
    drawDots(dots.getContext('2d') as CanvasRenderingContext2D, n, half, c, fuera);
    drawOver(over.getContext('2d') as CanvasRenderingContext2D, n, cx, cy, c, R, fuera);
  };

  return {
    resize(w, h, dpr) {
      W = w;
      H = h;
      D = dpr;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      key = '';
    },
    setColors(c) {
      colors = c;
    },
    draw(n, o, beat, latido, rot) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (o <= 0.002 || !W) return;
      ensure(n);
      const { cx, cy, half } = geometry(n);
      const lg = cl(Math.log10(n) / 3);
      ctx.globalAlpha = o;
      ctx.save();
      ctx.translate(cx * D, cy * D);
      ctx.rotate(rot);
      ctx.drawImage(dots, -half * D, -half * D);
      ctx.restore();
      ctx.drawImage(over, 0, 0);
      ctx.globalAlpha = 1;
      // The beat: the only thing that keeps real time.
      ctx.setTransform(D, 0, 0, D, 0, 0);
      const b = Math.exp(-beat * 5.5);
      const r0 = lerp(3.2, 6.5, sm(1, 0, lg));
      if (latido) {
        const l = lerp(26, 90, 1 - lg);
        arco(ctx, cx, cy, r0 + l * (1 - Math.pow(1 - beat, 3)), o * 0.55 * (1 - beat), 1.4, colors.accent);
      }
      ctx.globalAlpha = o;
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, r0 * (1 + 0.55 * b * (latido ? 1 : 0)), 0, 6.2832);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
  };
}
