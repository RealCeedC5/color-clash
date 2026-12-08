import { useCallback, useMemo, useState } from 'react';
import {
  PAINT_IDS, PaintId, Recipe, mixRecipe, totalDrops, MAX_DROPS_PER_PAINT, PAINT_MAP, hexToLab, labToLch,
} from '@shared/index';

interface History { stack: Recipe[]; index: number }

/** Mixing palette state with undo / redo. Every change is one history step. */
export function useMixer(limit: number | null = null) {
  const [h, setH] = useState<History>({ stack: [{}], index: 0 });
  const recipe = h.stack[h.index];
  const total = totalDrops(recipe);
  const hex = useMemo(() => mixRecipe(recipe), [recipe]);

  const commit = useCallback((next: Recipe) => {
    setH((cur) => {
      const clean: Recipe = {};
      for (const id of PAINT_IDS) if ((next[id] ?? 0) > 0) clean[id] = next[id];
      if (JSON.stringify(clean) === JSON.stringify(cur.stack[cur.index])) return cur;
      const stack = [...cur.stack.slice(0, cur.index + 1), clean].slice(-100);
      return { stack, index: stack.length - 1 };
    });
  }, []);

  const room = limit === null ? Infinity : limit - total;

  const add = useCallback((id: PaintId, n = 1): boolean => {
    const cur = recipe[id] ?? 0;
    const allowed = Math.min(n, MAX_DROPS_PER_PAINT - cur, room);
    if (allowed <= 0) return false;
    commit({ ...recipe, [id]: cur + allowed });
    return true;
  }, [recipe, room, commit]);

  const remove = useCallback((id: PaintId, n = 1) => {
    const cur = recipe[id] ?? 0;
    if (cur <= 0) return false;
    commit({ ...recipe, [id]: Math.max(0, cur - n) });
    return true;
  }, [recipe, commit]);

  /** Add one drop of the chromatic paint closest to the opposite hue of the current mix. */
  const addComplement = useCallback(() => {
    if (total === 0) return null;
    const lch = labToLch(hexToLab(hex));
    if (lch.c < 6) return null;
    const opposite = (lch.h + 180) % 360;
    const candidates: PaintId[] = ['red', 'yellow', 'blue', 'magenta', 'cyan', 'green'];
    const dist = (id: PaintId) => {
      const h = labToLch(hexToLab(PAINT_MAP[id].hex)).h;
      const d = Math.abs(h - opposite);
      return Math.min(d, 360 - d);
    };
    const best = candidates.sort((a, b) => dist(a) - dist(b))[0];
    return add(best, 1) ? best : null;
  }, [hex, total, add]);

  return {
    recipe, hex, total, remaining: room,
    add, remove, addComplement,
    set: commit,
    clear: () => commit({}),
    undo: () => setH((c) => ({ ...c, index: Math.max(0, c.index - 1) })),
    redo: () => setH((c) => ({ ...c, index: Math.min(c.stack.length - 1, c.index + 1) })),
    reset: () => setH({ stack: [{}], index: 0 }),
    canUndo: h.index > 0,
    canRedo: h.index < h.stack.length - 1,
  };
}

export type Mixer = ReturnType<typeof useMixer>;
