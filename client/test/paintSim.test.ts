// Run: npx tsx --tsconfig client/tsconfig.json client/test/paintSim.test.ts
import assert from 'node:assert/strict';
import { PaintSim } from '../src/lib/paintSim';
import { PAINT_IDS, mixRecipe } from '@shared/index';

const P = (n: string) => PAINT_IDS.indexOf(n as (typeof PAINT_IDS)[number]);
const sim = new PaintSim();
const k = sim.w / 84; // test coordinates were written for an 84-wide grid
for (let t = 0; t < 30; t++) sim.squeeze(36 * k, 28 * k, P('yellow'), 2);
for (let t = 0; t < 20; t++) sim.squeeze(48 * k, 28 * k, P('blue'), 2);
for (let t = 0; t < 20; t++) sim.squeeze(42 * k, 36 * k, P('white'), 2);
assert.deepEqual(sim.recipe(), { white: 40, yellow: 60, blue: 40 });
assert.ok(sim.uniformity() < 10, 'separate piles are streaky');

const stir = (circles: number) => {
  for (let c = 1; c <= circles; c++) {
    const r = (5 + (c % 3) * 2.5) * k, cx = (42 + Math.sin(c) * 2) * k, cy = (30 + Math.cos(c) * 2) * k;
    let px = cx + r, py = cy;
    for (let a = 1; a <= 24; a++) {
      const x = cx + r * Math.cos((a / 24) * 2 * Math.PI), y = cy + r * Math.sin((a / 24) * 2 * Math.PI);
      sim.knife(px, py, x, y);
      px = x; py = y;
    }
    sim.releaseKnife(px, py);
  }
};
stir(10);
assert.ok(sim.uniformity() > 80, `stirring mixes (got ${sim.uniformity().toFixed(1)})`);
assert.deepEqual(sim.recipe(), { white: 40, yellow: 60, blue: 40 }, 'knife conserves every pigment');
assert.equal(mixRecipe(sim.recipe()), mixRecipe({ white: 2, yellow: 3, blue: 2 }));

const before = sim.totalUnits();
const removed = sim.scrape(30 * k, 30 * k, 54 * k, 30 * k);
assert.ok(removed > 0 && Math.abs(sim.totalUnits() - (before - removed)) < 1e-3, 'scraping removes exactly what it reports');

const snap = sim.snapshot();
sim.clear();
assert.equal(sim.totalUnits(), 0);
sim.restore(snap);
assert.ok(Math.abs(sim.totalUnits() - (before - removed)) < 1e-3, 'undo snapshot restores');
console.log('paint sim: all checks passed');
