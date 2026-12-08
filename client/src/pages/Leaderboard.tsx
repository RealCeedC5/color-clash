import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { LeaderboardRow } from '../lib/types';
import { useSession } from '../lib/session';
import { Seg } from '../components/ui';

export default function Leaderboard() {
  const { profile } = useSession();
  const [by, setBy] = useState<'xp' | 'wins' | 'best'>('xp');
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setRows(null);
    api.leaderboard(by).then((r) => setRows(r.rows)).catch((e) => setErr(e.message));
  }, [by]);
  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex flex-wrap items-end gap-4 mb-6">
        <div className="flex-1">
          <div className="label">Hall of pigment</div>
          <h1 className="text-3xl sm:text-4xl font-bold">Leaderboards</h1>
        </div>
        <div className="w-full sm:w-80"><Seg value={by} onChange={setBy} options={[{ value: 'xp', label: 'XP' }, { value: 'wins', label: 'Wins' }, { value: 'best', label: 'Best match' }]} /></div>
      </div>
      <div className="card p-2 sm:p-4">
        {err && <p className="p-4 text-clash-red">{err}</p>}
        {!rows && !err && <p className="p-6 text-center text-ink-soft">Loading…</p>}
        {rows && rows.length === 0 && <p className="p-6 text-center text-ink-soft">No finished matches yet. Be the first!</p>}
        {rows && rows.length > 0 && (
          <ol>
            {rows.map((r, i) => (
              <li key={r.id} className={`grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 px-3 py-3 rounded-2xl ${r.id === profile?.id ? 'bg-clash-yellow/25' : i % 2 ? '' : 'bg-paper/60'}`}>
                <span className="font-display font-extrabold text-xl text-center">{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{r.name}</div>
                  <div className="text-xs text-ink-soft">Level {r.level} · {r.matches} matches · {r.wins} wins</div>
                </div>
                <span className="font-display font-bold text-lg tabular-nums">
                  {by === 'xp' ? `${r.xp} XP` : by === 'wins' ? `${r.wins} W` : `${r.bestSimilarity.toFixed(1)}%`}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
