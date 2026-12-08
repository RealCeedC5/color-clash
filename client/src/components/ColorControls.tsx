import { useRef } from 'react';
import { hsvToRgb, rgbToHex } from '@shared/index';

/** Hue ring with an inscribed saturation/value square. Mouse, touch and keyboard. */
export function HueWheel({ h, s, v, onChange, size = 260 }: { h: number; s: number; v: number; onChange: (h: number, s: number, v: number) => void; size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const mode = useRef<'hue' | 'sv' | null>(null);
  const R = size / 2, ring = 28, inner = R - ring;
  const sq = Math.floor((inner - 8) * Math.SQRT2);
  const off = (size - sq) / 2;

  const handle = (e: React.PointerEvent, start = false) => {
    const rect = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * size, y = ((e.clientY - rect.top) / rect.height) * size;
    const dx = x - R, dy = y - R, d = Math.hypot(dx, dy);
    if (start) mode.current = d >= inner - 4 && d <= R + 4 ? 'hue' : x >= off && x <= off + sq && y >= off && y <= off + sq ? 'sv' : null;
    if (mode.current === 'hue') {
      let hue = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (hue < 0) hue += 360;
      onChange(hue % 360, s, v);
    } else if (mode.current === 'sv') {
      const ns = Math.min(100, Math.max(0, ((x - off) / sq) * 100));
      const nv = Math.min(100, Math.max(0, (1 - (y - off) / sq) * 100));
      onChange(h, ns, nv);
    }
  };

  const hueRad = ((h - 90) * Math.PI) / 180;
  const knobR = R - ring / 2;
  const pure = rgbToHex(hsvToRgb({ h, s: 100, v: 100 }));
  return (
    <div ref={ref} className="relative select-none touch-none mx-auto" style={{ width: size, height: size, maxWidth: '100%', aspectRatio: '1' }}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); handle(e, true); }}
      onPointerMove={(e) => e.buttons && handle(e)} onPointerUp={() => (mode.current = null)}>
      <div className="absolute inset-0 rounded-full border-2 border-ink"
        style={{
          background: 'conic-gradient(from 0deg, red, yellow, lime, cyan, blue, magenta, red)',
          WebkitMask: `radial-gradient(circle, transparent ${inner - 1}px, #000 ${inner}px)`,
          mask: `radial-gradient(circle, transparent ${inner - 1}px, #000 ${inner}px)`,
        }} />
      <div className="absolute rounded-xl border-2 border-ink overflow-hidden" style={{ left: off, top: off, width: sq, height: sq, background: pure }}>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, #fff, rgba(255,255,255,0))' }} />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, #000, rgba(0,0,0,0))' }} />
      </div>
      <span className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-[3px] border-white shadow-[0_0_0_2px_#1B1A17] pointer-events-none"
        style={{ left: R + Math.cos(hueRad) * knobR, top: R + Math.sin(hueRad) * knobR, background: pure }} />
      <span className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-[3px] border-white shadow-[0_0_0_2px_#1B1A17] pointer-events-none"
        style={{ left: off + (s / 100) * sq, top: off + (1 - v / 100) * sq, background: rgbToHex(hsvToRgb({ h, s, v })) }} />
      <input type="range" className="sr-only" aria-label="Hue" min={0} max={359} value={Math.round(h)} onChange={(e) => onChange(+e.target.value, s, v)} />
    </div>
  );
}

export function Channel({ label, value, min, max, step = 1, track, onChange, unit = '' }: {
  label: string; value: number; min: number; max: number; step?: number; track: string; onChange: (v: number) => void; unit?: string;
}) {
  const dec = step < 1 ? 1 : 0;
  return (
    <div className="grid grid-cols-[3.2rem_1fr_5.2rem] items-center gap-3">
      <span className="font-semibold text-sm">{label}</span>
      <input type="range" className="slider" style={{ ['--track' as string]: track }} aria-label={label}
        min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <label className="relative">
        <span className="sr-only">{label} value</span>
        <input type="number" inputMode="decimal" className="input !min-h-[40px] !px-2 !rounded-xl text-right font-mono text-sm pr-6"
          min={min} max={max} step={step} value={Number(value.toFixed(dec))}
          onChange={(e) => { const n = parseFloat(e.target.value); if (!Number.isNaN(n)) onChange(Math.min(max, Math.max(min, n))); }} />
        {unit && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-faint">{unit}</span>}
      </label>
    </div>
  );
}
