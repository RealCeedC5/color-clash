import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Difficulty, generateTarget, compareColors, similarityLabel } from '@shared/index';
import { useSession } from '../lib/session';
import { sfx } from '../lib/sound';
import PaintStudio, { MixState, MIN_UNIFORMITY } from '../components/PaintStudio';
import { Seg, SimilarityBadge, Swatch } from '../components/ui';
import { DiffTable } from '../components/ColorDiff';
import { RecipeChips } from './Room';

export default function Practice() {
  const { profile, toggleFavorite, toast } = useSession();
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [target, setTarget] = useState(() => generateTarget('medium'));
  const [showRecipe, setShowRecipe] = useState(false);
  const [checks, setChecks] = useState<{ hex: string; similarity: number; deltaE: number }[]>([]);
  const [mix, setMix] = useState<MixState | null>(null);
  const [round, setRound] = useState(0);
  const ready = !!mix && !mix.empty && mix.uniformity >= MIN_UNIFORMITY;

  const next = (d = difficulty) => {
    setTarget(generateTarget(d));
    setChecks([]);
    setShowRecipe(false);
    setMix(null);
    setRound((r) => r + 1);
    sfx.go();
  };

  const check = () => {
    if (!ready || !mix) return;
    const r = compareColors(target.hex, mix.hex);
    setChecks((c) => [{ hex: mix.hex, ...r }, ...c].slice(0, 8));
    r.similarity >= 97 ? sfx.win() : sfx.submit();
  };

  const best = checks.reduce((m, c) => Math.max(m, c.similarity), 0);

  return (
    <div>
      <div className="flex flex-wrap items-end gap-4 mb-6">
        <div className="flex-1 min-w-[220px]">
          <div className="label">Practice · no timer, no pressure</div>
          <h1 className="text-3xl sm:text-4xl font-bold">Mixing range</h1>
        </div>
        <div className="w-72"><Seg value={difficulty} onChange={(d) => { setDifficulty(d); next(d); }}
          options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} /></div>
        <button className="btn-light" onClick={() => next()}>New target ↻</button>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-6">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div><div className="label mb-2">Target</div><Swatch hex={target.hex} className="aspect-square shadow-lift" label="Target" /></div>
            <div><div className="label mb-2">Your mix</div><Swatch hex={mix && !mix.empty ? mix.hex : null} className="aspect-square shadow-lift" label="Your mix" /></div>
          </div>
          <button className="btn-primary min-h-[56px] text-lg" disabled={!ready} onClick={check}>{mix && !mix.empty && !ready ? 'Keep stirring…' : 'Check similarity'}</button>
          <AnimatePresence>
            {checks[0] && (
              <motion.div key={checks.length} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="label">{similarityLabel(checks[0].similarity)}</div>
                    <SimilarityBadge value={checks[0].similarity} big />
                  </div>
                  <div className="text-right text-sm text-ink-soft">Best this target<div className="font-display text-2xl font-bold text-ink">{best.toFixed(1)}%</div></div>
                </div>
                <div className="mt-4"><DiffTable target={target.hex} mine={checks[0].hex} /></div>
                {checks.length > 1 && (
                  <div className="mt-4 flex gap-1.5 flex-wrap">
                    {checks.map((c, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white pl-1 pr-2 py-0.5 text-xs font-semibold">
                        <span className="w-4 h-4 rounded-full border border-ink/40" style={{ background: c.hex }} />{c.similarity.toFixed(1)}%
                      </span>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <div className="label">Stuck?</div>
              <button className="btn-ghost !min-h-[36px] text-sm" onClick={() => setShowRecipe((s) => !s)}>{showRecipe ? 'Hide' : 'Reveal'} recipe</button>
            </div>
            {showRecipe ? <div className="mt-2"><RecipeChips recipe={target.recipe} /></div> : <p className="text-sm text-ink-soft mt-1">Every target can be mixed exactly from the eight tubes.</p>}
          </div>
        </div>
        <PaintStudio key={round} onChange={setMix} onSave={(h) => (profile ? toggleFavorite(h) : toast('Pick a name on the home page to save colours', 'error'))} />
      </div>
    </div>
  );
}
