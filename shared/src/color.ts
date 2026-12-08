// Color space conversions and perceptual difference (CIEDE2000).
// All functions are pure and deterministic so client and server agree.

export type RGB = { r: number; g: number; b: number }; // 0..255
export type HSL = { h: number; s: number; l: number }; // h 0..360, s/l 0..100
export type HSV = { h: number; s: number; v: number }; // h 0..360, s/v 0..100
export type CMYK = { c: number; m: number; y: number; k: number }; // 0..100
export type XYZ = { x: number; y: number; z: number }; // D65, Y 0..100
export type Lab = { l: number; a: number; b: number };
export type LCh = { l: number; c: number; h: number };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

// ---------- HEX ----------
export function isHex(s: string): boolean {
  return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim());
}

export function normalizeHex(s: string): string | null {
  if (!isHex(s)) return null;
  let h = s.trim().replace('#', '').toUpperCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return '#' + h;
}

export function hexToRgb(hex: string): RGB {
  const h = normalizeHex(hex);
  if (!h) throw new Error(`Invalid hex: ${hex}`);
  const n = parseInt(h.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return ('#' + to(r) + to(g) + to(b)).toUpperCase();
}

// ---------- sRGB <-> linear ----------
export const srgbToLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
export const linearToSrgb = (v: number) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return clamp(c * 255, 0, 255);
};

// ---------- RGB <-> XYZ (D65) ----------
export function rgbToXyz({ r, g, b }: RGB): XYZ {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  return {
    x: (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) * 100,
    y: (R * 0.2126729 + G * 0.7151522 + B * 0.072175) * 100,
    z: (R * 0.0193339 + G * 0.119192 + B * 0.9503041) * 100,
  };
}

export function xyzToRgb({ x, y, z }: XYZ): RGB {
  const X = x / 100, Y = y / 100, Z = z / 100;
  const R = X * 3.2404542 + Y * -1.5371385 + Z * -0.4985314;
  const G = X * -0.969266 + Y * 1.8760108 + Z * 0.041556;
  const B = X * 0.0556434 + Y * -0.2040259 + Z * 1.0572252;
  return { r: linearToSrgb(R), g: linearToSrgb(G), b: linearToSrgb(B) };
}

// ---------- XYZ <-> Lab ----------
const WHITE = { x: 95.047, y: 100, z: 108.883 };
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

export function xyzToLab({ x, y, z }: XYZ): Lab {
  const f = (t: number) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
  const fx = f(x / WHITE.x), fy = f(y / WHITE.y), fz = f(z / WHITE.z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

export function labToXyz({ l, a, b }: Lab): XYZ {
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const fx3 = fx ** 3, fz3 = fz ** 3;
  const xr = fx3 > EPS ? fx3 : (116 * fx - 16) / KAPPA;
  const yr = l > KAPPA * EPS ? fy ** 3 : l / KAPPA;
  const zr = fz3 > EPS ? fz3 : (116 * fz - 16) / KAPPA;
  return { x: xr * WHITE.x, y: yr * WHITE.y, z: zr * WHITE.z };
}

export const rgbToLab = (rgb: RGB) => xyzToLab(rgbToXyz(rgb));
export const labToRgb = (lab: Lab) => xyzToRgb(labToXyz(lab));
export const hexToLab = (hex: string) => rgbToLab(hexToRgb(hex));

/** True when a Lab color sits inside the sRGB gamut (within rounding). */
export function labInGamut(lab: Lab): boolean {
  const { x, y, z } = labToXyz(lab);
  const X = x / 100, Y = y / 100, Z = z / 100;
  const lin = [
    X * 3.2404542 + Y * -1.5371385 + Z * -0.4985314,
    X * -0.969266 + Y * 1.8760108 + Z * 0.041556,
    X * 0.0556434 + Y * -0.2040259 + Z * 1.0572252,
  ];
  return lin.every((v) => v >= -0.001 && v <= 1.001);
}

export function labToLch({ l, a, b }: Lab): LCh {
  const c = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l, c, h };
}
export function lchToLab({ l, c, h }: LCh): Lab {
  const r = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(r), b: c * Math.sin(r) };
}

// ---------- RGB <-> HSL / HSV ----------
export function rgbToHsl({ r, g, b }: RGB): HSL {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  const d = max - min;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const S = clamp(s, 0, 100) / 100, L = clamp(l, 0, 100) / 100;
  const H = (((h % 360) + 360) % 360) / 60;
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const x = c * (1 - Math.abs((H % 2) - 1));
  const m = L - c / 2;
  const [r1, g1, b1] =
    H < 1 ? [c, x, 0] : H < 2 ? [x, c, 0] : H < 3 ? [0, c, x] : H < 4 ? [0, x, c] : H < 5 ? [x, 0, c] : [c, 0, x];
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

export function rgbToHsv({ r, g, b }: RGB): HSV {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : (d / max) * 100, v: max * 100 };
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const S = clamp(s, 0, 100) / 100, V = clamp(v, 0, 100) / 100;
  const H = (((h % 360) + 360) % 360) / 60;
  const c = V * S;
  const x = c * (1 - Math.abs((H % 2) - 1));
  const m = V - c;
  const [r1, g1, b1] =
    H < 1 ? [c, x, 0] : H < 2 ? [x, c, 0] : H < 3 ? [0, c, x] : H < 4 ? [0, x, c] : H < 5 ? [x, 0, c] : [c, 0, x];
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

// ---------- RGB <-> CMYK (naive, device-independent) ----------
export function rgbToCmyk({ r, g, b }: RGB): CMYK {
  const R = r / 255, G = g / 255, B = b / 255;
  const k = 1 - Math.max(R, G, B);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: ((1 - R - k) / (1 - k)) * 100,
    m: ((1 - G - k) / (1 - k)) * 100,
    y: ((1 - B - k) / (1 - k)) * 100,
    k: k * 100,
  };
}

export function cmykToRgb({ c, m, y, k }: CMYK): RGB {
  const K = clamp(k, 0, 100) / 100;
  return {
    r: 255 * (1 - clamp(c, 0, 100) / 100) * (1 - K),
    g: 255 * (1 - clamp(m, 0, 100) / 100) * (1 - K),
    b: 255 * (1 - clamp(y, 0, 100) / 100) * (1 - K),
  };
}

// ---------- CIEDE2000 ----------
export function deltaE2000(lab1: Lab, lab2: Lab): number {
  const { l: L1, a: a1, b: b1 } = lab1;
  const { l: L2, a: a2, b: b2 } = lab2;
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Cbar ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (b: number, a: number) => {
    if (b === 0 && a === 0) return 0;
    const h = Math.atan2(b, a) * deg;
    return h >= 0 ? h : h + 360;
  };
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hbarp - 30) * rad) +
    0.24 * Math.cos(2 * hbarp * rad) +
    0.32 * Math.cos((3 * hbarp + 6) * rad) -
    0.2 * Math.cos((4 * hbarp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Cbarp7 = Cbarp ** 7;
  const Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;

  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}

export const deltaEHex = (a: string, b: string) => deltaE2000(hexToLab(a), hexToLab(b));

// ---------- helpers ----------
export function describeColor(hex: string) {
  const rgb = hexToRgb(hex);
  const lab = rgbToLab(rgb);
  return {
    hex: rgbToHex(rgb),
    rgb: { r: round(rgb.r), g: round(rgb.g), b: round(rgb.b) },
    hsl: (({ h, s, l }) => ({ h: round(h), s: round(s), l: round(l) }))(rgbToHsl(rgb)),
    hsv: (({ h, s, v }) => ({ h: round(h), s: round(s), v: round(v) }))(rgbToHsv(rgb)),
    cmyk: (({ c, m, y, k }) => ({ c: round(c), m: round(m), y: round(y), k: round(k) }))(rgbToCmyk(rgb)),
    lab: { l: round(lab.l, 1), a: round(lab.a, 1), b: round(lab.b, 1) },
  };
}

export function hueName(h: number, chroma: number, l: number): string {
  if (chroma < 8) return l > 85 ? 'White-ish' : l < 20 ? 'Near-black' : 'Grey';
  const names: [number, string][] = [
    [20, 'Red'], [50, 'Orange'], [75, 'Gold'], [105, 'Yellow'], [150, 'Lime'],
    [190, 'Green'], [225, 'Teal'], [260, 'Cyan'], [300, 'Blue'], [330, 'Violet'], [355, 'Magenta'], [361, 'Red'],
  ];
  // h here is CIE LCh hue
  return names.find(([max]) => h < max)![1];
}

/** Black or white text, whichever reads better on the given background. */
export function readableOn(hex: string): '#111111' | '#FFFFFF' {
  return hexToLab(hex).l > 60 ? '#111111' : '#FFFFFF';
}
