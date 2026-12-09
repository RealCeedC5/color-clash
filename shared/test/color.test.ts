// Run: npx tsx shared/test/color.test.ts
import assert from 'node:assert/strict';
import * as C from '../src/index';

// CIEDE2000 reference pairs (Sharma, Wu & Dalal 2005)
const pairs: [number[], number[], number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
  [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
];
for (const [a, b, e] of pairs) {
  const d = C.deltaE2000({ l: a[0], a: a[1], b: a[2] }, { l: b[0], a: b[1], b: b[2] });
  assert.ok(Math.abs(d - e) < 1e-3, `dE ${d} != ${e}`);
}

// round trips
for (const hex of ['#FF5733', '#00FF00', '#123456', '#FFFFFF', '#000000', '#7F7F7F', '#C0FFEE']) {
  const rgb = C.hexToRgb(hex);
  assert.equal(C.rgbToHex(C.hslToRgb(C.rgbToHsl(rgb))), hex);
  assert.equal(C.rgbToHex(C.hsvToRgb(C.rgbToHsv(rgb))), hex);
  assert.equal(C.rgbToHex(C.cmykToRgb(C.rgbToCmyk(rgb))), hex);
  assert.equal(C.rgbToHex(C.labToRgb(C.rgbToLab(rgb))), hex);
}
const lab = C.hexToLab('#FFFFFF');
assert.ok(Math.abs(lab.l - 100) < 0.01 && Math.abs(lab.a) < 0.01);

// scoring examples
const near = C.compareColors('#FF5733', '#FF5632');
const far = C.compareColors('#FF5733', '#00FF00');
console.log('near', near, 'far', far);
assert.ok(near.similarity >= 98 && far.similarity < 15);

// mixing sanity
const hue = (hex: string) => C.labToLch(C.hexToLab(hex)).h;
assert.ok(hue(C.mixRecipe({ yellow: 1, blue: 1 })) > 130 && hue(C.mixRecipe({ yellow: 1, blue: 1 })) < 180, 'Y+B green');
assert.ok(hue(C.mixRecipe({ red: 1, yellow: 1 })) > 35 && hue(C.mixRecipe({ red: 1, yellow: 1 })) < 75, 'R+Y orange');
assert.ok(hue(C.mixRecipe({ red: 1, blue: 1 })) > 280, 'R+B purple');
assert.ok(C.labToLch(C.hexToLab(C.mixRecipe({ white: 1, black: 1 }))).c < 2, 'W+K grey');
assert.equal(C.mixRecipe({ yellow: 2, blue: 2 }), C.mixRecipe({ yellow: 1, blue: 1 }), 'proportional');
assert.equal(C.sanitizeRecipe({ red: -1 }), null);
assert.equal(C.sanitizeRecipe({ red: 1.5 }), null);
assert.equal(C.sanitizeRecipe({ unicorn: 1 }), null);
assert.equal(C.sanitizeRecipe({ red: 1201 }), null);
assert.equal(C.sanitizeRecipe({ red: 160, blue: 60 }, 200), null);
assert.deepEqual(C.sanitizeRecipe({ red: 2, blue: 0 }), { red: 2 });

console.log('catalog size', C.CATALOG.length, C.CATALOG.slice(0, 4));
console.log('targets', ['easy', 'medium', 'hard'].map((d) => C.generateTarget(d as any).hex));
console.log('search hex', C.searchCatalog('#3366cc').slice(0, 3).map((c) => c.name + ' ' + c.hex));
console.log('search rgb', C.searchCatalog('200, 30, 40').slice(0, 2).map((c) => c.name + ' ' + c.hex));
console.log('ALL TESTS PASSED');
