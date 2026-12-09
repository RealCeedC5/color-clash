// Pigment mixing with a single-constant Kubelka–Munk model.
//
// Each paint is described by a reflectance spectrum sampled every 20 nm
// (380–720 nm). Mixing converts every reflectance to an absorption/scattering
// ratio K/S = (1-R)^2 / 2R, averages those ratios weighted by concentration
// (times each pigment's tinting strength), converts back to reflectance and
// integrates against the CIE 1931 colour-matching functions. Yellow + blue
// therefore makes green (both reflect in the green band), not grey as an RGB
// average would. Everything is deterministic: same recipe → same hex everywhere.

import { rgbToHex, xyzToRgb, clamp } from './color';

export const WAVELENGTHS = Array.from({ length: 18 }, (_, i) => 380 + i * 20);

// CIE 1931 2° standard observer, 20 nm steps (380..720).
const CMF: [number, number, number][] = [
  [0.0014, 0.0, 0.0065], [0.0143, 0.0004, 0.0679], [0.1344, 0.004, 0.6456], [0.3483, 0.023, 1.7471],
  [0.2908, 0.06, 1.6692], [0.0956, 0.139, 0.813], [0.0049, 0.323, 0.272], [0.0633, 0.71, 0.0782],
  [0.2904, 0.954, 0.0203], [0.5945, 0.995, 0.0039], [0.9163, 0.87, 0.0017], [1.0622, 0.631, 0.0008],
  [0.8544, 0.381, 0.0002], [0.4479, 0.175, 0.0], [0.1649, 0.061, 0.0], [0.0468, 0.017, 0.0],
  [0.0114, 0.0041, 0.0], [0.0029, 0.001, 0.0],
];
// CIE D65 relative spectral power, 20 nm steps.
const D65 = [49.98, 82.75, 93.43, 104.86, 117.81, 108.81, 109.35, 104.79, 104.41, 100.0, 95.79, 90.01, 87.7, 83.7, 80.21, 78.28, 71.61, 61.6];

const W = CMF.map(([x, y, z], i) => [x * D65[i], y * D65[i], z * D65[i]]);
const Wy = W.reduce((s, w) => s + w[1], 0);
const WHITE_XYZ = [0, 1, 2].map((k) => W.reduce((s, w) => s + w[k], 0) / Wy);
// Small von-Kries correction so a perfect reflector maps to exact D65 white
// despite the coarse sampling.
const CORR = [0.95047 / WHITE_XYZ[0], 1 / WHITE_XYZ[1], 1.08883 / WHITE_XYZ[2]];

const sig = (x: number) => 1 / (1 + Math.exp(-x));
const gauss = (x: number, mu: number, sd: number) => Math.exp(-0.5 * ((x - mu) / sd) ** 2);
const spectrum = (f: (l: number) => number) => WAVELENGTHS.map((l) => clamp(f(l), 0.002, 0.998));

export type PaintId = 'white' | 'black' | 'red' | 'yellow' | 'blue' | 'magenta' | 'cyan' | 'green';

export interface Paint {
  id: PaintId;
  name: string;
  short: string;
  /** reflectance per WAVELENGTHS band */
  reflectance: number[];
  /** tinting strength: how strongly a drop shifts a mix */
  strength: number;
  hex: string; // computed display colour of the pure paint
}

const RAW: Omit<Paint, 'hex'>[] = [
  { id: 'white', name: 'Titanium White', short: 'White', strength: 1, reflectance: spectrum(() => 0.93) },
  { id: 'black', name: 'Ivory Black', short: 'Black', strength: 0.16, reflectance: spectrum(() => 0.025) },
  {
    id: 'red', name: 'Cadmium Red', short: 'Red', strength: 0.6,
    reflectance: spectrum((l) => 0.035 + 0.86 * sig((l - 598) / 11) + 0.04 * gauss(l, 420, 25)),
  },
  {
    id: 'yellow', name: 'Hansa Yellow', short: 'Yellow', strength: 1.1,
    reflectance: spectrum((l) => 0.04 + 0.86 * sig((l - 496) / 11)),
  },
  {
    id: 'blue', name: 'Ultramarine Blue', short: 'Blue', strength: 1,
    reflectance: spectrum((l) => 0.04 + 0.74 * sig((510 - l) / 15) * sig((l - 385) / 8) + 0.14 * sig((l - 660) / 14)),
  },
  {
    id: 'magenta', name: 'Quinacridone Magenta', short: 'Magenta', strength: 1,
    reflectance: spectrum((l) => 0.04 + 0.85 * sig((l - 590) / 12) + 0.55 * gauss(l, 425, 32)),
  },
  {
    id: 'cyan', name: 'Phthalo Turquoise', short: 'Cyan', strength: 1,
    reflectance: spectrum((l) => 0.04 + 0.8 * sig((570 - l) / 14) * sig((l - 420) / 12)),
  },
  {
    id: 'green', name: 'Phthalo Green', short: 'Green', strength: 1,
    reflectance: spectrum((l) => 0.04 + 0.62 * gauss(l, 525, 34)),
  },
];

export const PAINT_IDS = RAW.map((p) => p.id);
export type Recipe = Partial<Record<PaintId, number>>;

export function reflectanceToHex(R: number[]): string {
  let X = 0, Y = 0, Z = 0;
  R.forEach((r, i) => {
    X += r * W[i][0];
    Y += r * W[i][1];
    Z += r * W[i][2];
  });
  return rgbToHex(xyzToRgb({ x: (X / Wy) * CORR[0] * 100, y: (Y / Wy) * CORR[1] * 100, z: (Z / Wy) * CORR[2] * 100 }));
}

export const PAINTS: Paint[] = RAW.map((p) => ({ ...p, hex: reflectanceToHex(p.reflectance) }));
export const PAINT_MAP = Object.fromEntries(PAINTS.map((p) => [p.id, p])) as Record<PaintId, Paint>;

const ks = (r: number) => ((1 - r) ** 2) / (2 * r);
const ksToR = (k: number) => 1 + k - Math.sqrt(k * k + 2 * k);

export function totalDrops(recipe: Recipe): number {
  return PAINT_IDS.reduce((s, id) => s + (recipe[id] ?? 0), 0);
}

/** Empty palette shows as the bare paper colour. */
export const EMPTY_HEX = '#F4F1EA';

export function mixRecipe(recipe: Recipe): string {
  let weight = 0;
  const KS = new Array(WAVELENGTHS.length).fill(0);
  for (const id of PAINT_IDS) {
    const drops = recipe[id] ?? 0;
    if (drops <= 0) continue;
    const p = PAINT_MAP[id];
    const w = drops * p.strength;
    weight += w;
    p.reflectance.forEach((r, i) => (KS[i] += w * ks(r)));
  }
  if (weight === 0) return EMPTY_HEX;
  return reflectanceToHex(KS.map((k) => ksToR(k / weight)));
}

// ---------- amounts ----------
// Submitted recipes are measured in paint *units*: 20 units = 1 "drop" (≈ one
// small squeeze). Units let the canvas palette squeeze continuous amounts
// while the server still only ever sees small integers.
export const UNITS_PER_DROP = 20;
export const MAX_UNITS_PER_PAINT = 1200; // 60 drops
export const MAX_TOTAL_UNITS = 4000; // 200 drops

/** Validate and normalise an untrusted recipe (in units). Returns null when invalid. */
export function sanitizeRecipe(input: unknown, totalLimitUnits = MAX_TOTAL_UNITS): Recipe | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Recipe = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!PAINT_IDS.includes(k as PaintId)) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_UNITS_PER_PAINT) return null;
    if (v > 0) out[k as PaintId] = v;
  }
  const total = totalDrops(out);
  if (total === 0 || total > totalLimitUnits) return null;
  return out;
}

/** Recipe as percentages of the whole mix, largest first (for display). */
export function recipeShares(recipe: Recipe): { id: PaintId; pct: number }[] {
  const total = totalDrops(recipe);
  if (!total) return [];
  return PAINT_IDS.filter((id) => (recipe[id] ?? 0) > 0)
    .map((id) => ({ id, pct: ((recipe[id] ?? 0) / total) * 100 }))
    .sort((a, b) => b.pct - a.pct);
}

// ---------- fast path for real-time canvas rendering ----------
// Same model as mixRecipe, but on plain arrays (index = PAINT_IDS order)
// writing linear-free sRGB bytes, so a few thousand cells can be shaded per frame.
const NB = WAVELENGTHS.length;
const PAINT_KS = PAINTS.map((p) => Float64Array.from(p.reflectance, ks));
const PAINT_STRENGTH = Float64Array.from(PAINTS, (p) => p.strength);
const WX = Float64Array.from(W, (w) => (w[0] / Wy) * CORR[0]);
const WYv = Float64Array.from(W, (w) => (w[1] / Wy) * CORR[1]);
const WZ = Float64Array.from(W, (w) => (w[2] / Wy) * CORR[2]);
const gamma = (v: number) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return c <= 0 ? 0 : c >= 1 ? 255 : c * 255;
};
const ksBuf = new Float64Array(NB);

/** Mix amounts (array in PAINT_IDS order, starting at `offset`) into out[o..o+2] as 0..255. Returns false if empty. */
export function mixAmountsToRgb(amounts: ArrayLike<number>, offset: number, out: Uint8ClampedArray | number[], o: number): boolean {
  let weight = 0;
  ksBuf.fill(0);
  for (let p = 0; p < PAINT_KS.length; p++) {
    const a = amounts[offset + p];
    if (a <= 1e-6) continue;
    const w = a * PAINT_STRENGTH[p];
    weight += w;
    const k = PAINT_KS[p];
    for (let b = 0; b < NB; b++) ksBuf[b] += w * k[b];
  }
  if (weight <= 0) return false;
  let X = 0, Y = 0, Z = 0;
  for (let b = 0; b < NB; b++) {
    const k = ksBuf[b] / weight;
    const r = 1 + k - Math.sqrt(k * k + 2 * k);
    X += r * WX[b];
    Y += r * WYv[b];
    Z += r * WZ[b];
  }
  out[o] = gamma(X * 3.2404542 + Y * -1.5371385 + Z * -0.4985314);
  out[o + 1] = gamma(X * -0.969266 + Y * 1.8760108 + Z * 0.041556);
  out[o + 2] = gamma(X * 0.0556434 + Y * -0.2040259 + Z * 1.0572252);
  return true;
}
