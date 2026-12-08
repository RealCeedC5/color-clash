import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { PAINTS, PaintId, PAINT_MAP, EMPTY_HEX, readableOn } from '@shared/index';
import type { Mixer } from '../lib/useMixer';
import { sfx } from '../lib/sound';
import { Seg } from './ui';

function Tube({ hex }: { hex: string }) {
  return (
    <svg viewBox="0 0 40 64" className="w-9 h-14 sm:w-10 sm:h-16 drop-shadow-sm" aria-hidden>
      <rect x="14" y="2" width="12" height="9" rx="2" fill="#1B1A17" />
      <path d="M9 12h22l3 6v34c0 5-4 10-14 10S6 57 6 52V18z" fill="#FFFDF8" stroke="#1B1A17" strokeWidth="2.5" />
      <path d="M8 24h24v28c0 4-3 8-12 8S8 56 8 52z" fill={hex} />
      <rect x="11" y="15" width="18" height="5" rx="1.5" fill="#E6DFD2" />
    </svg>
  );
}

interface Props {
  mixer: Mixer;
  limit?: number | null;
  disabled?: boolean;
  onSave?: (hex: string) => void;
  /** enable 1–8 / Ctrl+Z keyboard shortcuts */
  shortcuts?: boolean;
}

export default function PaintMixer({ mixer, limit = null, disabled, onSave, shortcuts = true }: Props) {
  const [amount, setAmount] = useState(1);
  const [splash, setSplash] = useState(0);

  const add = (id: PaintId, n = amount) => {
    if (disabled) return;
    if (mixer.add(id, n)) {
      sfx.drop();
      setSplash((s) => s + 1);
    } else sfx.error();
  };

  useEffect(() => {
    if (!shortcuts || disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? mixer.redo() : mixer.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        mixer.redo();
      } else if (!mod && /^[1-8]$/.test(e.key)) {
        const p = PAINTS[Number(e.key) - 1];
        e.shiftKey ? mixer.remove(p.id, amount) : add(p.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const used = PAINTS.filter((p) => (mixer.recipe[p.id] ?? 0) > 0);
  const empty = mixer.total === 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Palette */}
      <div className="relative card p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <div className="relative w-28 h-28 sm:w-36 sm:h-36 shrink-0">
            <div className="absolute inset-0 rounded-[2rem] bg-white border-2 border-ink shadow-pop" />
            <motion.div key={splash} className="absolute inset-3 rounded-blob border-2 border-ink/80"
              style={{ background: empty ? EMPTY_HEX : mixer.hex }}
              initial={{ scale: 0.9, rotate: -6 }} animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 12 }} />
            {empty && <span className="absolute inset-0 grid place-items-center text-xs font-semibold text-ink-faint text-center px-6">Add paint to start mixing</span>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="label">Your mix</div>
            <div className="font-mono text-2xl sm:text-3xl mt-1">{empty ? '—' : mixer.hex}</div>
            <div className="text-sm text-ink-soft mt-1">
              {mixer.total} drop{mixer.total === 1 ? '' : 's'}
              {limit !== null && <> · <b className={mixer.remaining <= 2 ? 'text-clash-red' : ''}>{mixer.remaining} left</b> of {limit}</>}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2.5 min-h-[34px]">
              <AnimatePresence initial={false}>
                {used.map((p) => (
                  <motion.span layout key={p.id} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
                    className="inline-flex items-center rounded-full border-2 border-ink bg-white text-sm font-semibold overflow-hidden">
                    <button className="w-8 h-8 grid place-items-center hover:bg-black/5 disabled:opacity-40" disabled={disabled}
                      aria-label={`Remove a drop of ${p.short}`} onClick={() => mixer.remove(p.id, 1) && sfx.remove()}>−</button>
                    <span className="flex items-center gap-1.5 px-1">
                      <span className="w-3.5 h-3.5 rounded-full border border-ink/50" style={{ background: p.hex }} />
                      {p.short} <span className="tabular-nums">×{mixer.recipe[p.id]}</span>
                    </span>
                    <button className="w-8 h-8 grid place-items-center hover:bg-black/5 disabled:opacity-40" disabled={disabled}
                      aria-label={`Add a drop of ${p.short}`} onClick={() => add(p.id, 1)}>+</button>
                  </motion.span>
                ))}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      {/* Tubes */}
      <div>
        <div className="flex items-center justify-between gap-3 mb-2">
          <span className="label">Paint tubes</span>
          <div className="w-48"><Seg value={amount} onChange={setAmount} options={[1, 2, 5].map((n) => ({ value: n, label: `+${n}` }))} /></div>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
          {PAINTS.map((p, i) => (
            <motion.button key={p.id} whileTap={{ scale: 0.92, y: 4 }} disabled={disabled}
              onClick={() => add(p.id)}
              className="relative flex flex-col items-center gap-1 rounded-2xl border-2 border-line bg-white hover:border-ink pt-2 pb-1.5 transition disabled:opacity-40"
              aria-label={`Add ${amount} drop${amount > 1 ? 's' : ''} of ${p.name}`} title={`${p.name} (key ${i + 1})`}>
              <Tube hex={p.hex} />
              <span className="text-[11px] sm:text-xs font-semibold leading-none">{p.short}</span>
              <span className="absolute top-1 left-1.5 text-[10px] font-mono text-ink-faint hidden sm:block">{i + 1}</span>
              {(mixer.recipe[p.id] ?? 0) > 0 && (
                <span className="absolute -top-2 -right-1.5 min-w-[22px] h-[22px] px-1 grid place-items-center rounded-full border-2 border-ink text-[11px] font-bold"
                  style={{ background: p.hex, color: readableOn(p.hex) }}>{mixer.recipe[p.id]}</span>
              )}
            </motion.button>
          ))}
        </div>
      </div>

      {/* Tools */}
      <div className="flex flex-wrap gap-2">
        <button className="btn-light !px-3.5 !min-h-[44px] text-sm" disabled={disabled} onClick={() => add('white', 1)}>
          <span className="w-4 h-4 rounded-full border-2 border-ink" style={{ background: PAINT_MAP.white.hex }} /> Lighten
        </button>
        <button className="btn-light !px-3.5 !min-h-[44px] text-sm" disabled={disabled} onClick={() => add('black', 1)}>
          <span className="w-4 h-4 rounded-full border-2 border-ink" style={{ background: PAINT_MAP.black.hex }} /> Darken
        </button>
        <button className="btn-light !px-3.5 !min-h-[44px] text-sm" disabled={disabled || empty}
          title="Add a drop of the paint opposite your mix on the colour wheel — mutes saturation"
          onClick={() => {
            const p = mixer.addComplement();
            if (p) { sfx.drop(); setSplash((s) => s + 1); } else sfx.error();
          }}>◐ Complement</button>
        <div className="flex-1" />
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || !mixer.canUndo} onClick={mixer.undo} aria-label="Undo" title="Undo (Ctrl+Z)">↶ Undo</button>
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || !mixer.canRedo} onClick={mixer.redo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">↷ Redo</button>
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || empty} onClick={() => { mixer.clear(); sfx.remove(); }}>Clear</button>
        {onSave && (
          <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={empty} onClick={() => onSave(mixer.hex)} title="Save this colour to your favourites">★ Save</button>
        )}
      </div>
    </div>
  );
}
