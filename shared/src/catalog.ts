// Original "Color Clash Reference" catalog. Generated deterministically by
// sampling CIE LCh space per hue family — not derived from any proprietary
// colour system (no Pantone data, no claim of compatibility).

import { lchToLab, labToRgb, rgbToHex, labInGamut, hexToRgb, rgbToHsl } from './color';

export interface CatalogColor {
  code: string; // e.g. CCR 07-412
  name: string;
  hex: string;
  family: string;
}

interface Family {
  key: string;
  name: string;
  hues: number[]; // LCh hues sampled
  nouns: string[];
  maxC: number;
}

export const FAMILIES: Family[] = [
  { key: 'red', name: 'Reds', hues: [22, 30, 38], maxC: 80, nouns: ['Ember', 'Cinnabar', 'Poppy', 'Brick', 'Garnet', 'Lantern', 'Chili', 'Rosehip'] },
  { key: 'orange', name: 'Oranges', hues: [50, 60], maxC: 75, nouns: ['Apricot', 'Tangerine', 'Copper', 'Marigold', 'Clay', 'Papaya', 'Amber', 'Rust'] },
  { key: 'yellow', name: 'Yellows', hues: [80, 92, 100], maxC: 85, nouns: ['Saffron', 'Mustard', 'Lemon', 'Honey', 'Straw', 'Butter', 'Ochre', 'Sunbeam'] },
  { key: 'lime', name: 'Limes', hues: [115, 125], maxC: 70, nouns: ['Pear', 'Chartreuse', 'Moss', 'Pistachio', 'Olive', 'Sprout', 'Fern', 'Lichen'] },
  { key: 'green', name: 'Greens', hues: [140, 155], maxC: 65, nouns: ['Clover', 'Jade', 'Basil', 'Meadow', 'Pine', 'Sage', 'Ivy', 'Malachite'] },
  { key: 'teal', name: 'Teals', hues: [180, 195], maxC: 45, nouns: ['Lagoon', 'Spruce', 'Seaglass', 'Verdigris', 'Tidepool', 'Kelp', 'Mint', 'Celadon'] },
  { key: 'cyan', name: 'Cyans', hues: [215, 228], maxC: 45, nouns: ['Glacier', 'Aqua', 'Harbor', 'Surf', 'Ice', 'Delta', 'Pool', 'Rain'] },
  { key: 'blue', name: 'Blues', hues: [255, 270, 285], maxC: 70, nouns: ['Cobalt', 'Denim', 'Sky', 'Indigo', 'Sapphire', 'Twilight', 'Ink', 'Cornflower'] },
  { key: 'violet', name: 'Violets', hues: [300, 312], maxC: 70, nouns: ['Iris', 'Lilac', 'Plum', 'Amethyst', 'Heather', 'Grape', 'Orchid', 'Thistle'] },
  { key: 'pink', name: 'Pinks', hues: [335, 350, 5], maxC: 70, nouns: ['Peony', 'Fuchsia', 'Blush', 'Flamingo', 'Rose', 'Berry', 'Petal', 'Coral'] },
  { key: 'brown', name: 'Browns', hues: [45, 65, 80], maxC: 30, nouns: ['Walnut', 'Cocoa', 'Sienna', 'Umber', 'Toffee', 'Cedar', 'Tobacco', 'Chestnut'] },
  { key: 'neutral', name: 'Neutrals', hues: [80, 250], maxC: 6, nouns: ['Chalk', 'Pebble', 'Slate', 'Graphite', 'Linen', 'Smoke', 'Ash', 'Charcoal'] },
];

const LIGHT_WORDS: [number, string][] = [[80, 'Pale'], [66, 'Soft'], [50, ''], [36, 'Deep'], [0, 'Dark']];

function build(): CatalogColor[] {
  const out: CatalogColor[] = [];
  const seen = new Set<string>();
  const names = new Map<string, number>();
  FAMILIES.forEach((fam, fi) => {
    const Ls = fam.key === 'brown' ? [30, 40, 50, 62] : fam.key === 'neutral' ? [15, 30, 45, 60, 75, 90] : [28, 42, 56, 70, 84];
    const chromas = fam.key === 'neutral' ? [0, fam.maxC] : [fam.maxC * 0.45, fam.maxC];
    let n = 0;
    fam.hues.forEach((h, hi) => {
      Ls.forEach((L) => {
        chromas.forEach((C, ci) => {
          // gamut-map by reducing chroma
          let c = C;
          while (c > 0 && !labInGamut(lchToLab({ l: L, c, h }))) c -= 1;
          if (c < C * 0.5 && ci > 0) return; // skip near-duplicates of the muted variant
          const hex = rgbToHex(labToRgb(lchToLab({ l: L, c, h })));
          if (seen.has(hex)) return;
          seen.add(hex);
          const lw = LIGHT_WORDS.find(([min]) => L >= min)![1];
          const noun = fam.nouns[(n * 3 + hi) % fam.nouns.length];
          const tone = ci === 0 && fam.key !== 'neutral' ? 'Dusty ' : '';
          let name = `${lw ? lw + ' ' : ''}${tone}${noun}`.trim();
          const dupes = (names.get(name) ?? 0) + 1;
          names.set(name, dupes);
          if (dupes > 1) name += ` ${['', '', 'II', 'III', 'IV', 'V', 'VI'][dupes] ?? dupes}`;
          n++;
          const code = `CCR ${String(fi + 1).padStart(2, '0')}-${String(Math.round(L)).padStart(2, '0')}${hi}${ci}`;
          out.push({ code, name, hex, family: fam.name });
        });
      });
    });
  });
  return out;
}

export const CATALOG: CatalogColor[] = build();

/** Search by name, code, hex (#abc / abc123) or "r,g,b". */
export function searchCatalog(query: string, family?: string): CatalogColor[] {
  let list = family ? CATALOG.filter((c) => c.family === family) : CATALOG;
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const rgbMatch = q.match(/^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/);
  const hexMatch = q.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/);
  if (rgbMatch || hexMatch) {
    const target = rgbMatch
      ? { r: +rgbMatch[1], g: +rgbMatch[2], b: +rgbMatch[3] }
      : hexToRgb('#' + hexMatch![1]);
    const exact = list.filter((c) => c.hex.toLowerCase().includes(q.replace('#', '')));
    const dist = (hex: string) => {
      const c = hexToRgb(hex);
      return (c.r - target.r) ** 2 + (c.g - target.g) ** 2 + (c.b - target.b) ** 2;
    };
    const nearest = [...list].sort((a, b) => dist(a.hex) - dist(b.hex)).slice(0, 24);
    return [...new Map([...exact, ...nearest].map((c) => [c.code, c])).values()];
  }
  return list.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.family.toLowerCase().includes(q));
}

export const sortByHue = (list: CatalogColor[]) =>
  [...list].sort((a, b) => rgbToHsl(hexToRgb(a.hex)).h - rgbToHsl(hexToRgb(b.hex)).h);
