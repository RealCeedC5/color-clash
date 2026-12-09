// A small wet-paint simulation for the mixing palette.
//
// The palette is a grid of cells. Every cell holds an amount of each of the 8
// pigments (in recipe units, 20 = one drop). Squeezing deposits pigment and
// lets heavy paint slump outward; the palette knife picks paint up and lays it
// down along the stroke (smearing and folding colours into each other); the
// scraper removes paint. Each cell is coloured with the same Kubelka–Munk model
// the server scores with, so unmixed streaks look exactly like what they are.
//
// Pure TypeScript (no DOM) so it can be unit-tested and tuned in Node.

import { PAINT_IDS, Recipe, mixAmountsToRgb, UNITS_PER_DROP } from '@shared/index';

export const NP = PAINT_IDS.length;
const FOLD = 0.35; // how strongly one knife step blends the paint under the blade
const PICK = 0.4; // share of paint under the blade picked up per step
const LAY = 0.12; // share of the load laid down per step (lower = paint travels further)

export interface SimOptions {
  w?: number;
  h?: number;
  /** units a cell holds before paint slumps outward */
  cap?: number;
}

export class PaintSim {
  readonly w: number;
  readonly h: number;
  readonly cap: number;
  /** tool radii in grid cells */
  readonly knifeR: number;
  readonly scrapeR: number;
  readonly nozzleR: number;
  amt: Float32Array; // w*h*NP
  private carry = new Float64Array(NP);
  private scratch = new Float32Array(NP);
  private vol: Float32Array; // cached per-cell volume
  /** units scraped off in total (removed from the mix) */
  version = 0;

  constructor(opts: SimOptions = {}) {
    this.w = opts.w ?? 120;
    this.h = opts.h ?? 80;
    this.cap = opts.cap ?? 0.32;
    this.knifeR = this.w * 0.042;
    this.scrapeR = this.w * 0.04;
    this.nozzleR = this.w * 0.02;
    this.amt = new Float32Array(this.w * this.h * NP);
    this.vol = new Float32Array(this.w * this.h);
  }

  // ---------- state ----------
  clear() {
    this.amt.fill(0);
    this.vol.fill(0);
    this.carry.fill(0);
    this.version++;
  }

  snapshot(): Float32Array {
    return this.amt.slice();
  }

  restore(s: Float32Array) {
    this.amt.set(s);
    this.carry.fill(0);
    this.recomputeVol();
    this.version++;
  }

  private recomputeVol() {
    for (let i = 0; i < this.w * this.h; i++) {
      let v = 0;
      for (let p = 0; p < NP; p++) v += this.amt[i * NP + p];
      this.vol[i] = v;
    }
  }

  volumeAt(i: number) {
    return this.vol[i];
  }

  /** Total of each pigment on the palette (float units). */
  totals(): Float64Array {
    const t = new Float64Array(NP);
    for (let i = 0; i < this.w * this.h; i++) {
      if (this.vol[i] <= 0) continue;
      for (let p = 0; p < NP; p++) t[p] += this.amt[i * NP + p];
    }
    return t;
  }

  totalUnits(): number {
    let s = 0;
    for (let i = 0; i < this.vol.length; i++) s += this.vol[i];
    return s;
  }

  /** Integer recipe (units) for submission. Tiny specks under half a unit are dropped. */
  recipe(): Recipe {
    const t = this.totals();
    const r: Recipe = {};
    PAINT_IDS.forEach((id, p) => {
      const u = Math.round(t[p]);
      if (u > 0) r[id] = u;
    });
    return r;
  }

  // ---------- helpers ----------
  private inside(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Cells under a round tool footprint with a soft falloff weight (0..1]. */
  private footprint(cx: number, cy: number, r: number, cb: (i: number, wt: number) => void) {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > r) continue;
        const t = d / r;
        cb(y * this.w + x, 1 - t * t * 0.6);
      }
  }

  private addTo(i: number, src: ArrayLike<number>, srcOff: number, scale: number) {
    const o = i * NP;
    let dv = 0;
    for (let p = 0; p < NP; p++) {
      const a = src[srcOff + p] * scale;
      this.amt[o + p] += a;
      dv += a;
    }
    this.vol[i] += dv;
  }

  // ---------- tools ----------
  /** Squeeze `units` of pigment `p` at (x, y), in grid coordinates. */
  squeeze(x: number, y: number, p: number, units: number) {
    if (units <= 0) return;
    const one = new Float32Array(NP);
    one[p] = 1;
    // deposit into a small nozzle-sized disc, heavier in the centre
    const cells: [number, number][] = [];
    let wsum = 0;
    this.footprint(x, y, this.nozzleR, (i, wt) => {
      cells.push([i, wt]);
      wsum += wt;
    });
    for (const [i, wt] of cells) this.addTo(i, one, 0, (units * wt) / wsum);
    this.slump(6);
    this.version++;
  }

  /**
   * Paint above the cell capacity flows to its neighbours, which makes a
   * squeezed blob grow outward like a real dollop.
   */
  slump(iterations = 4) {
    const { w, h, cap } = this;
    const nb = [-1, 1, -w, w];
    for (let it = 0; it < iterations; it++) {
      let moved = false;
      for (let i = 0; i < w * h; i++) {
        const v = this.vol[i];
        if (v <= cap) continue;
        const x = i % w, y = (i / w) | 0;
        const targets: number[] = [];
        for (let k = 0; k < 4; k++) {
          const j = i + nb[k];
          if ((k === 0 && x === 0) || (k === 1 && x === w - 1) || (k === 2 && y === 0) || (k === 3 && y === h - 1)) continue;
          if (this.vol[j] < v) targets.push(j);
        }
        if (!targets.length) continue;
        const excess = (v - cap) * 0.5;
        const frac = excess / v;
        const o = i * NP;
        for (let p = 0; p < NP; p++) this.scratch[p] = this.amt[o + p] * frac;
        for (let p = 0; p < NP; p++) this.amt[o + p] -= this.scratch[p];
        this.vol[i] -= excess;
        for (const j of targets) this.addTo(j, this.scratch, 0, 1 / targets.length);
        moved = true;
      }
      if (!moved) break;
    }
  }

  /** Palette knife: drag from (x0,y0) to (x1,y1). Picks paint up and lays it down, folding colours together. */
  knife(x0: number, y0: number, x1: number, y1: number, radius = this.knifeR) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (radius * 0.19)));
    for (let s = 1; s <= steps; s++) {
      const cx = x0 + ((x1 - x0) * s) / steps, cy = y0 + ((y1 - y0) * s) / steps;
      const cells: [number, number][] = [];
      let wsum = 0;
      this.footprint(cx, cy, radius, (i, wt) => {
        cells.push([i, wt]);
        wsum += wt;
      });
      if (!cells.length) continue;
      // pick up a share of what's under the blade
      for (const [i, wt] of cells) {
        const o = i * NP;
        const take = PICK * wt;
        let dv = 0;
        for (let p = 0; p < NP; p++) {
          const a = this.amt[o + p] * take;
          this.amt[o + p] -= a;
          this.carry[p] += a;
          dv += a;
        }
        this.vol[i] -= dv;
      }
      // lay down a share of the (now blended) load
      const lay = LAY;
      for (const [i, wt] of cells) this.addTo(i, this.carry, 0, (lay * wt) / wsum);
      for (let p = 0; p < NP; p++) this.carry[p] *= 1 - lay;
      // fold: the blade pushes paint under it into one another, pulling each
      // cell's pigment proportions toward the footprint average (volume kept)
      const mix = this.scratch;
      mix.fill(0);
      let mv = 0;
      for (const [i] of cells) {
        const o = i * NP;
        for (let p = 0; p < NP; p++) mix[p] += this.amt[o + p];
        mv += this.vol[i];
      }
      if (mv > 1e-6) {
        for (const [i, wt] of cells) {
          const v = this.vol[i];
          if (v <= 1e-6) continue;
          const f = FOLD, o = i * NP;
          for (let p = 0; p < NP; p++) this.amt[o + p] = this.amt[o + p] * (1 - f) + (mix[p] / mv) * v * f;
        }
      }
    }
    this.version++;
  }

  /** Lift the blade: whatever is still on the knife goes back onto the palette. */
  releaseKnife(x: number, y: number, radius = this.knifeR) {
    let c = 0;
    for (let p = 0; p < NP; p++) c += this.carry[p];
    if (c <= 1e-6) return;
    const cells: [number, number][] = [];
    let wsum = 0;
    this.footprint(x, y, radius, (i, wt) => {
      cells.push([i, wt]);
      wsum += wt;
    });
    if (cells.length) for (const [i, wt] of cells) this.addTo(i, this.carry, 0, wt / wsum);
    this.carry.fill(0);
    this.slump(4);
    this.version++;
  }

  /** Scraper: removes paint under the tool. Returns units removed. */
  scrape(x0: number, y0: number, x1: number, y1: number, radius = this.scrapeR) {
    let removed = 0;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (radius * 0.27)));
    for (let s = 1; s <= steps; s++) {
      const cx = x0 + ((x1 - x0) * s) / steps, cy = y0 + ((y1 - y0) * s) / steps;
      this.footprint(cx, cy, radius, (i, wt) => {
        const o = i * NP;
        const k = 0.55 * wt;
        for (let p = 0; p < NP; p++) {
          const a = this.amt[o + p] * k;
          this.amt[o + p] -= a;
          removed += a;
        }
        this.vol[i] *= 1 - k;
        if (this.vol[i] < 0.01) {
          for (let p = 0; p < NP; p++) removed += this.amt[o + p];
          this.amt.fill(0, o, o + NP);
          this.vol[i] = 0;
        }
      });
    }
    this.version++;
    return removed;
  }

  // ---------- analysis ----------
  /**
   * How evenly mixed the paint is (0..100): volume-weighted average colour
   * distance of each cell from the fully blended colour.
   */
  uniformity(): number {
    const total = this.totals();
    let sum = 0;
    for (let p = 0; p < NP; p++) sum += total[p];
    if (sum < 1) return 100;
    const avg = [0, 0, 0];
    mixAmountsToRgb(total, 0, avg, 0);
    const c = [0, 0, 0];
    let wsum = 0, dsum = 0;
    for (let i = 0; i < this.w * this.h; i++) {
      const v = this.vol[i];
      if (v < 0.02) continue;
      mixAmountsToRgb(this.amt, i * NP, c, 0);
      const d = Math.hypot(c[0] - avg[0], (c[1] - avg[1]) * 1.2, c[2] - avg[2]);
      const wv = v * Math.sqrt(v); // thin smears count less than the body of the pile
      wsum += wv;
      dsum += wv * d;
    }
    const mean = dsum / Math.max(1e-6, wsum);
    return Math.max(0, Math.min(100, 100 * Math.exp(-mean / 60)));
  }

  // ---------- rendering ----------
  /**
   * Write an RGBA image (w*h) with wet-paint shading. Bare palette is transparent
   * so the palette surface shows through.
   */
  render(out: Uint8ClampedArray) {
    const { w, h, cap } = this;
    const rgb = [0, 0, 0];
    const height = (i: number) => Math.min(2.2, this.vol[i] / cap);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x, o = i * 4;
        const v = this.vol[i];
        if (v < 0.012 || !mixAmountsToRgb(this.amt, i * NP, rgb, 0)) {
          out[o + 3] = 0;
          continue;
        }
        // thick paint: light from the top-left lifts slopes facing it, adds a wet highlight,
        // and a soft shadow on the far side
        const hl = height(x > 0 ? i - 1 : i), hr = height(x < w - 1 ? i + 1 : i);
        const hu = height(y > 0 ? i - w : i), hd = height(y < h - 1 ? i + w : i);
        const nx = hl - hr, ny = hu - hd;
        const shade = 1 + (nx + ny) * 0.16;
        const spec = Math.max(0, (nx + ny) * 0.6 - 0.18) * 150;
        out[o] = rgb[0] * shade + spec;
        out[o + 1] = rgb[1] * shade + spec;
        out[o + 2] = rgb[2] * shade + spec;
        // opaque almost immediately: a thin smear of oil paint still covers the palette
        out[o + 3] = Math.min(255, (v / (cap * 0.18)) * 255);
      }
  }
}

export const unitsToDrops = (u: number) => u / UNITS_PER_DROP;
