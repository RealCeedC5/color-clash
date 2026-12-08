import { hexToLab, deltaE2000 } from '@shared/index';

/** Human-readable hints for how a colour differs from the target (CIE Lab axes). */
export function diffHints(target: string, mine: string): string[] {
  const t = hexToLab(target), m = hexToLab(mine);
  const dL = m.l - t.l, da = m.a - t.a, db = m.b - t.b;
  const out: string[] = [];
  const mag = (v: number) => (Math.abs(v) > 20 ? 'much ' : Math.abs(v) > 8 ? '' : 'slightly ');
  if (Math.abs(dL) > 2) out.push(`${mag(dL)}too ${dL > 0 ? 'light' : 'dark'}`);
  if (Math.abs(da) > 3) out.push(`${mag(da)}too ${da > 0 ? 'red / magenta' : 'green'}`);
  if (Math.abs(db) > 3) out.push(`${mag(db)}too ${db > 0 ? 'yellow' : 'blue'}`);
  return out.length ? out : ['practically identical'];
}

export function SplitSwatch({ target, mine, className = '' }: { target: string; mine: string | null; className?: string }) {
  return (
    <div className={`relative rounded-3xl border-2 border-ink overflow-hidden flex ${className}`}>
      <div className="flex-1" style={{ background: target }} title={`Target ${target}`} />
      <div className={`flex-1 ${mine ? '' : 'checker'}`} style={{ background: mine ?? undefined }} title={mine ? `Yours ${mine}` : 'No submission'} />
    </div>
  );
}

export function DiffTable({ target, mine }: { target: string; mine: string }) {
  const t = hexToLab(target), m = hexToLab(mine);
  const rows: [string, number, number][] = [['L*', t.l, m.l], ['a*', t.a, m.a], ['b*', t.b, m.b]];
  return (
    <div className="text-sm">
      <div className="grid grid-cols-4 gap-x-3 font-mono">
        <span className="label">Lab</span><span className="label">Target</span><span className="label">Yours</span><span className="label">Δ</span>
        {rows.map(([k, a, b]) => (
          <div key={k} className="contents">
            <span className="font-semibold">{k}</span><span>{a.toFixed(1)}</span><span>{b.toFixed(1)}</span>
            <span className={Math.abs(b - a) > 5 ? 'text-clash-red' : ''}>{(b - a > 0 ? '+' : '') + (b - a).toFixed(1)}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 text-ink-soft">ΔE₀₀ = <b className="text-ink">{deltaE2000(t, m).toFixed(2)}</b> · {diffHints(target, mine).join(', ')}</div>
    </div>
  );
}
