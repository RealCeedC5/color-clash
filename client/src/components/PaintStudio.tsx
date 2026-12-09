import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { PAINTS, PAINT_IDS, Recipe, mixRecipe, UNITS_PER_DROP, EMPTY_HEX } from '@shared/index';
import { PaintSim } from '../lib/paintSim';
import { sfx } from '../lib/sound';

export type Tool = 'squeeze' | 'knife' | 'scrape';

export interface MixState {
  recipe: Recipe;
  hex: string;
  units: number;
  uniformity: number;
  empty: boolean;
}

/** Paint must be at least this evenly mixed before it can be submitted. */
export const MIN_UNIFORMITY = 80;

interface Props {
  limitDrops?: number | null;
  disabled?: boolean;
  onChange?: (s: MixState) => void;
  onSave?: (hex: string) => void;
}

const TOOL_INFO: Record<Tool, { icon: string; label: string; hint: string }> = {
  squeeze: { icon: '🧴', label: 'Squeeze', hint: 'Press and hold on the palette to squeeze paint out. Hold longer for more.' },
  knife: { icon: '🔪', label: 'Palette knife', hint: 'Drag through the paint to stir. Circles work best.' },
  scrape: { icon: '🧽', label: 'Scrape', hint: 'Drag over paint to wipe some of it off the palette.' },
};

function Tube({ hex, squeezing }: { hex: string; squeezing: boolean }) {
  return (
    <motion.svg viewBox="0 0 40 64" className="w-8 h-12 sm:w-9 sm:h-14" aria-hidden
      animate={squeezing ? { scaleX: [1, 0.82, 1], scaleY: [1, 0.94, 1] } : { scaleX: 1, scaleY: 1 }}
      transition={squeezing ? { repeat: Infinity, duration: 0.5 } : { duration: 0.2 }}>
      <rect x="14" y="2" width="12" height="9" rx="2" fill="#1B1A17" />
      <path d="M9 12h22l3 6v34c0 5-4 10-14 10S6 57 6 52V18z" fill="#FFFDF8" stroke="#1B1A17" strokeWidth="2.5" />
      <path d="M8 24h24v28c0 4-3 8-12 8S8 56 8 52z" fill={hex} />
      <rect x="11" y="15" width="18" height="5" rx="1.5" fill="#E6DFD2" />
    </motion.svg>
  );
}

export default function PaintStudio({ limitDrops = null, disabled, onChange, onSave }: Props) {
  const simRef = useRef<PaintSim>();
  if (!simRef.current) simRef.current = new PaintSim();
  const sim = simRef.current;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement>();
  const imgRef = useRef<ImageData>();
  const drawnVersion = useRef(-1);

  const [tool, setTool] = useState<Tool>('squeeze');
  const [paint, setPaint] = useState(PAINT_IDS.indexOf('yellow'));
  const [squeezing, setSqueezing] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [state, setState] = useState<MixState>({ recipe: {}, hex: EMPTY_HEX, units: 0, uniformity: 100, empty: true });

  const lastUni = useRef(100);
  const history = useRef<{ stack: Float32Array[]; index: number }>({ stack: [sim.snapshot()], index: 0 });
  const [, bump] = useState(0);
  const limitUnits = limitDrops ? limitDrops * UNITS_PER_DROP : Infinity;

  // ---- stats ----
  const publish = useCallback((full = true) => {
    const recipe = sim.recipe();
    const units = sim.totalUnits();
    const empty = Object.keys(recipe).length === 0;
    const s: MixState = {
      recipe, units, empty,
      hex: empty ? EMPTY_HEX : mixRecipe(recipe),
      uniformity: full || empty ? sim.uniformity() : lastUni.current,
    };
    lastUni.current = s.uniformity;
    setState(s);
    onChange?.(s);
  }, [sim, onChange]);

  const commit = () => {
    const h = history.current;
    h.stack = [...h.stack.slice(0, h.index + 1), sim.snapshot()].slice(-40);
    h.index = h.stack.length - 1;
    bump((x) => x + 1);
    publish();
  };
  const undo = () => {
    const h = history.current;
    if (h.index === 0) return;
    h.index--;
    sim.restore(h.stack[h.index]);
    bump((x) => x + 1);
    publish();
  };
  const redo = () => {
    const h = history.current;
    if (h.index >= h.stack.length - 1) return;
    h.index++;
    sim.restore(h.stack[h.index]);
    bump((x) => x + 1);
    publish();
  };
  const wipe = () => {
    sim.clear();
    commit();
    sfx.remove();
  };

  // ---- rendering loop ----
  useEffect(() => {
    let raf = 0;
    const off = (offRef.current ??= document.createElement('canvas'));
    off.width = sim.w;
    off.height = sim.h;
    const octx = off.getContext('2d')!;
    imgRef.current ??= octx.createImageData(sim.w, sim.h);
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = canvasRef.current;
      if (!c) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
      const resized = c.width !== W || c.height !== H;
      if (resized) { c.width = W; c.height = H; }
      if (!resized && drawnVersion.current === sim.version) return;
      drawnVersion.current = sim.version;
      sim.render(imgRef.current!.data);
      octx.putImageData(imgRef.current!, 0, 0);
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // a hair of blur turns the cell grid into soft, continuous paint
      ctx.filter = `blur(${(W / sim.w) * 0.55}px)`;
      ctx.drawImage(off, 0, 0, W, H);
      ctx.filter = 'none';
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [sim]);

  // ---- pointer handling ----
  const drag = useRef<{ x: number; y: number; id: number; start: number; added: number; lastPub: number } | null>(null);
  const squeezeRaf = useRef(0);

  const toGrid = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * sim.w, y: ((e.clientY - r.top) / r.height) * sim.h, px: e.clientX - r.left, py: e.clientY - r.top };
  };

  const squeezeLoop = (t0: number) => {
    let last = t0;
    const step = (now: number) => {
      const d = drag.current;
      if (!d) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const held = (now - d.start) / 1000;
      const rate = 16 + 34 * Math.min(1, held / 1.6); // units per second: a gentle start, then a steady flow
      const room = limitUnits - sim.totalUnits();
      const units = Math.min(rate * dt, room);
      if (units > 0.01) {
        sim.squeeze(d.x, d.y, paint, units);
        d.added += units;
      } else if (room <= 0.01) {
        setSqueezing(false);
      }
      if (now - d.lastPub > 120) { d.lastPub = now; publish(false); }
      squeezeRaf.current = requestAnimationFrame(step);
    };
    squeezeRaf.current = requestAnimationFrame(step);
  };

  const onDown = (e: React.PointerEvent) => {
    if (disabled) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const g = toGrid(e);
    drag.current = { x: g.x, y: g.y, id: e.pointerId, start: performance.now(), added: 0, lastPub: 0 };
    if (tool === 'squeeze') {
      if (sim.totalUnits() >= limitUnits - 0.01) {
        sfx.error();
        drag.current = null;
        return;
      }
      setSqueezing(true);
      sfx.drop();
      squeezeLoop(performance.now());
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const g = toGrid(e);
    setCursor({ x: g.px, y: g.py });
    const d = drag.current;
    if (!d || d.id !== e.pointerId || disabled) return;
    if (tool === 'knife') sim.knife(d.x, d.y, g.x, g.y);
    else if (tool === 'scrape') sim.scrape(d.x, d.y, g.x, g.y);
    d.x = g.x;
    d.y = g.y;
    const now = performance.now();
    if (now - d.lastPub > 160) { d.lastPub = now; publish(tool !== 'squeeze'); }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    cancelAnimationFrame(squeezeRaf.current);
    if (tool === 'squeeze') {
      // a quick tap still leaves a small dab
      const min = Math.min(4 - d.added, limitUnits - sim.totalUnits());
      if (min > 0) sim.squeeze(d.x, d.y, paint, min);
      setSqueezing(false);
    } else if (tool === 'knife') {
      sim.releaseKnife(d.x, d.y);
    } else sfx.remove();
    drag.current = null;
    commit();
  };

  // ---- keyboard ----
  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (!mod && /^[1-8]$/.test(e.key)) { setPaint(Number(e.key) - 1); setTool('squeeze'); }
      else if (!mod && e.key.toLowerCase() === 'k') setTool('knife');
      else if (!mod && e.key.toLowerCase() === 's') setTool('scrape');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => () => cancelAnimationFrame(squeezeRaf.current), []);

  const h = history.current;
  const drops = state.units / UNITS_PER_DROP;
  const mixed = state.uniformity >= MIN_UNIFORMITY;
  const sel = PAINTS[paint];
  const footprint = 2 * (tool === 'knife' ? sim.knifeR : tool === 'scrape' ? sim.scrapeR : sim.nozzleR * 1.6); // grid cells (diameter)

  return (
    <div className="flex flex-col gap-3">
      {/* Tube rack */}
      <div className="card p-3">
        <div className="flex items-center justify-between mb-2 px-1">
          <span className="label">Paint tubes</span>
          {limitDrops !== null && (
            <span className={`text-xs font-semibold ${limitDrops - drops < 2 ? 'text-clash-red' : 'text-ink-soft'}`}>
              {Math.max(0, limitDrops - drops).toFixed(1)} of {limitDrops} drops left
            </span>
          )}
        </div>
        <div className="grid grid-cols-8 gap-1.5">
          {PAINTS.map((p, i) => {
            const active = tool === 'squeeze' && paint === i;
            return (
              <button key={p.id} disabled={disabled} onClick={() => { setPaint(i); setTool('squeeze'); sfx.click(); }}
                aria-pressed={active} aria-label={`Use ${p.name}`} title={`${p.name} (key ${i + 1})`}
                className={`relative flex flex-col items-center gap-0.5 rounded-2xl border-2 pt-1.5 pb-1 transition disabled:opacity-40 ${active ? 'border-ink bg-clash-yellow/25 shadow-pop -translate-y-0.5' : 'border-line bg-white hover:border-ink/50'}`}>
                <Tube hex={p.hex} squeezing={active && squeezing} />
                <span className="text-[10px] sm:text-xs font-semibold leading-none">{p.short}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Palette */}
      <div className="relative">
        <div className="relative rounded-[2rem] border-2 border-ink shadow-lift overflow-hidden"
          style={{ background: 'radial-gradient(120% 90% at 30% 20%, #E4E1DB 0%, #D3CEC5 60%, #C4BEB3 100%)' }}>
          <canvas ref={canvasRef}
            className={`block w-full aspect-[3/2] touch-none select-none ${disabled ? 'opacity-60' : ''}`}
            style={{ cursor: disabled ? 'not-allowed' : 'none' }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onPointerLeave={() => setCursor(null)}
            aria-label={`Mixing palette. Tool: ${TOOL_INFO[tool].label}${tool === 'squeeze' ? `, paint: ${sel.name}` : ''}`} role="application" />
          {state.empty && !disabled && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center px-8">
              <div className="text-ink-soft font-semibold">
                <div className="text-3xl mb-1">🧴</div>
                Pick a tube, then press and hold on the palette to squeeze paint out
              </div>
            </div>
          )}
          {cursor && !disabled && (
            <div className="pointer-events-none absolute rounded-full border-2 -translate-x-1/2 -translate-y-1/2"
              style={{
                left: cursor.x, top: cursor.y,
                width: `${(footprint / sim.w) * 100}%`, aspectRatio: '1',
                borderColor: tool === 'squeeze' ? sel.hex : '#1B1A17',
                boxShadow: '0 0 0 1px rgba(255,255,255,.8)',
                borderStyle: tool === 'scrape' ? 'dashed' : 'solid',
              }}>
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-lg">{TOOL_INFO[tool].icon}</span>
            </div>
          )}
        </div>
      </div>

      {/* Tools */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="seg flex-1 min-w-[260px]" role="group" aria-label="Tool">
          {(Object.keys(TOOL_INFO) as Tool[]).map((t) => (
            <button key={t} type="button" aria-pressed={tool === t} disabled={disabled} onClick={() => setTool(t)}
              title={`${TOOL_INFO[t].hint} (${t === 'squeeze' ? '1–8' : t === 'knife' ? 'K' : 'S'})`}>
              <span className="mr-1">{TOOL_INFO[t].icon}</span>{TOOL_INFO[t].label}
            </button>
          ))}
        </div>
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || h.index === 0} onClick={undo} title="Undo (Ctrl+Z)">↶</button>
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || h.index >= h.stack.length - 1} onClick={redo} title="Redo (Ctrl+Shift+Z)">↷</button>
        <button className="btn-light !px-3 !min-h-[44px] text-sm" disabled={disabled || state.empty} onClick={wipe}>Wipe</button>
      </div>
      <p className="text-sm text-ink-soft -mt-1 px-1">{TOOL_INFO[tool].hint}</p>

      {/* Readout */}
      <div className="card p-4 flex items-center gap-4">
        <div className="w-16 h-16 rounded-2xl border-2 border-ink shrink-0" style={{ background: state.empty ? EMPTY_HEX : state.hex }} title="Fully blended colour" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="label">Blended colour</span>
            <span className="text-xs text-ink-soft">{drops.toFixed(1)} drops on palette</span>
          </div>
          <div className="font-mono text-lg">{state.empty ? '—' : state.hex}</div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-2.5 flex-1 rounded-full bg-paper border border-line overflow-hidden" role="meter" aria-valuenow={Math.round(state.uniformity)} aria-valuemin={0} aria-valuemax={100} aria-label="How evenly mixed">
              <motion.div className="h-full rounded-full" animate={{ width: `${state.empty ? 0 : state.uniformity}%` }}
                style={{ background: mixed ? '#24B47E' : state.uniformity > 50 ? '#FFC23D' : '#FF5A3C' }} />
            </div>
            <span className={`text-xs font-semibold w-28 text-right ${mixed ? 'text-clash-green' : 'text-ink-soft'}`}>
              {state.empty ? 'no paint yet' : mixed ? '✓ evenly mixed' : `streaky ${Math.round(state.uniformity)}%`}
            </span>
          </div>
        </div>
        {onSave && <button className="btn-light !px-3 !min-h-[40px] text-sm shrink-0" disabled={state.empty} onClick={() => onSave(state.hex)} title="Save to favourites">★</button>}
      </div>
    </div>
  );
}
