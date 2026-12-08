import { ReactNode, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { readableOn } from '@shared/index';
import { useSession } from '../lib/session';

export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const s = size === 'lg' ? 52 : 30;
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg width={s} height={s} viewBox="0 0 64 64" aria-hidden>
        <circle cx="24" cy="26" r="17" fill="#FF5A3C" />
        <circle cx="40" cy="26" r="17" fill="#FFC23D" style={{ mixBlendMode: 'multiply' }} />
        <circle cx="32" cy="40" r="17" fill="#2E6BFF" style={{ mixBlendMode: 'multiply' }} />
      </svg>
      <span className={`font-display font-extrabold tracking-tight ${size === 'lg' ? 'text-5xl sm:text-6xl' : 'text-xl'}`}>
        Color&nbsp;Clash
      </span>
    </span>
  );
}

export function Swatch({ hex, className = '', label, children }: { hex: string | null; className?: string; label?: string; children?: ReactNode }) {
  return (
    <div
      className={`relative rounded-3xl border-2 border-ink/90 overflow-hidden ${hex ? '' : 'checker'} ${className}`}
      style={{ background: hex ?? undefined, color: hex ? readableOn(hex) : '#1B1A17' }}
      aria-label={label ? `${label}: ${hex ?? 'hidden'}` : undefined}
      role={label ? 'img' : undefined}
    >
      {children}
    </div>
  );
}

export function Avatar({ name, color, size = 36, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  return (
    <span
      className={`inline-grid place-items-center rounded-full font-display font-bold border-2 border-ink shrink-0 ${ring ? 'ring-4 ring-clash-yellow' : ''}`}
      style={{ width: size, height: size, background: color, color: readableOn(color), fontSize: size * 0.42 }}
      aria-hidden
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, disabled }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="seg" role="group">
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-end sm:place-items-center bg-ink/40 backdrop-blur-sm p-0 sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal aria-label={title}
            className="card w-full sm:max-w-lg max-h-[92dvh] overflow-auto rounded-b-none sm:rounded-3xl p-6"
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 26, stiffness: 320 }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold">{title}</h2>
              <button className="btn-ghost text-2xl leading-none" onClick={onClose} aria-label="Close">×</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toasts() {
  const { toasts } = useSession();
  return (
    <div className="fixed z-[60] bottom-4 inset-x-0 flex flex-col items-center gap-2 pointer-events-none px-4" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} initial={{ y: 20, opacity: 0, scale: 0.95 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0, y: 10 }}
            className={`rounded-2xl border-2 border-ink px-4 py-2.5 font-semibold shadow-pop ${t.tone === 'error' ? 'bg-clash-red text-white' : t.tone === 'success' ? 'bg-clash-green text-white' : 'bg-card'}`}>
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Ticks every `ms` so time-based UI re-renders. */
export function useTicker(ms = 250) {
  const [, set] = useState(0);
  useEffect(() => {
    const i = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(i);
  }, [ms]);
}

export function TimerRing({ endsAt, total, now }: { endsAt: number; total: number; now: () => number }) {
  useTicker(200);
  const left = Math.max(0, endsAt - now());
  const frac = total > 0 ? left / total : 0;
  const secs = Math.ceil(left / 1000);
  const r = 26, c = 2 * Math.PI * r;
  const urgent = secs <= 10;
  return (
    <div className="relative w-16 h-16 shrink-0" role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 64 64" className="w-full h-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="#FFFDF8" stroke="#E6DFD2" strokeWidth="7" />
        <circle cx="32" cy="32" r={r} fill="none" stroke={urgent ? '#FF5A3C' : '#1B1A17'} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ transition: 'stroke-dashoffset .2s linear' }} />
      </svg>
      <span className={`absolute inset-0 grid place-items-center font-display font-extrabold text-xl ${urgent ? 'text-clash-red' : ''}`}>{secs}</span>
    </div>
  );
}

export function SimilarityBadge({ value, big }: { value: number; big?: boolean }) {
  const color = value >= 90 ? '#24B47E' : value >= 70 ? '#FFC23D' : value >= 45 ? '#FF8F1F' : '#FF5A3C';
  return (
    <span className={`inline-flex items-baseline gap-0.5 font-display font-extrabold tabular-nums ${big ? 'text-5xl' : 'text-lg'}`} style={{ color: big ? undefined : color }}>
      {value.toFixed(1)}<span className={big ? 'text-2xl' : 'text-sm'}>%</span>
    </span>
  );
}

export function Blobs() {
  // decorative background paint blobs
  const blobs = [
    { c: '#FF5A3C', x: '-6%', y: '6%', s: 260, d: 0 },
    { c: '#FFC23D', x: '78%', y: '-4%', s: 220, d: 1.2 },
    { c: '#2E6BFF', x: '84%', y: '62%', s: 280, d: 0.6 },
    { c: '#24B47E', x: '-4%', y: '72%', s: 200, d: 1.8 },
  ];
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden -z-0" aria-hidden>
      {blobs.map((b, i) => (
        <motion.div key={i} className="absolute rounded-blob opacity-[0.16] blur-[2px]"
          style={{ background: b.c, left: b.x, top: b.y, width: b.s, height: b.s }}
          animate={{ rotate: [0, 18, -8, 0], scale: [1, 1.06, 0.97, 1] }}
          transition={{ duration: 14, repeat: Infinity, delay: b.d, ease: 'easeInOut' }} />
      ))}
    </div>
  );
}

export function copy(text: string) {
  return navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
}
