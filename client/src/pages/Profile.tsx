import { useEffect, useState } from 'react';
import { MODES, levelFromXp, xpForLevel } from '@shared/index';
import { useSession } from '../lib/session';
import { api, tokenStore } from '../lib/api';
import type { HistoryEntry } from '../lib/types';
import { NameGate } from '../App';
import { Avatar, Seg } from '../components/ui';

export default function ProfilePage() {
  return <NameGate><ProfileInner /></NameGate>;
}

function ProfileInner() {
  const { profile, updateProfile, toast, toggleFavorite } = useSession();
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [name, setName] = useState(profile!.name);
  useEffect(() => { api.history().then((r) => setHistory(r.history)).catch(() => setHistory([])); }, [profile?.matches]);
  const p = profile!;
  const lvl = levelFromXp(p.xp);
  const lo = xpForLevel(lvl), hi = xpForLevel(lvl + 1);
  const pct = ((p.xp - lo) / (hi - lo)) * 100;

  const save = async (patch: Parameters<typeof updateProfile>[0], msg = 'Saved') => {
    try { await updateProfile(patch); toast(msg, 'success'); } catch (e) { toast((e as Error).message, 'error'); }
  };

  return (
    <div className="grid lg:grid-cols-[1fr_1.4fr] gap-6">
      <div className="flex flex-col gap-6">
        <div className="card p-6">
          <div className="flex items-center gap-4">
            <Avatar name={p.name} color="#FFC23D" size={64} />
            <div>
              <h1 className="text-3xl font-bold">{p.name}</h1>
              <div className="text-ink-soft">Level {lvl} · {p.xp} XP</div>
            </div>
          </div>
          <div className="mt-5">
            <div className="flex justify-between text-xs font-semibold text-ink-soft"><span>Level {lvl}</span><span>{hi - p.xp} XP to level {lvl + 1}</span></div>
            <div className="h-4 rounded-full bg-paper border-2 border-ink mt-1 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-clash-red via-clash-yellow to-clash-green" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-5 text-center">
            {[['Matches', p.matches], ['Wins', p.wins], ['Losses', p.losses], ['Win rate', p.wins + p.losses ? `${Math.round((p.wins / (p.wins + p.losses)) * 100)}%` : '—'], ['Best match', `${p.bestSimilarity.toFixed(1)}%`], ['Favourites', p.favorites.length]].map(([k, v]) => (
              <div key={String(k)} className="rounded-2xl bg-paper p-3"><div className="label">{k}</div><div className="font-display text-xl font-bold mt-0.5">{v}</div></div>
            ))}
          </div>
        </div>

        <div className="card p-6 flex flex-col gap-4">
          <h2 className="text-xl font-bold">Settings</h2>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ name }, 'Name updated'); }}>
            <input className="input" value={name} maxLength={18} onChange={(e) => setName(e.target.value)} aria-label="Display name" />
            <button className="btn-light shrink-0" disabled={name.trim().length < 2 || name === p.name}>Rename</button>
          </form>
          <div><span className="label block mb-2">Sound effects</span>
            <Seg value={p.settings.sound ? 'on' : 'off'} onChange={(v) => save({ settings: { ...p.settings, sound: v === 'on' } })} options={[{ value: 'on', label: '🔊 On' }, { value: 'off', label: '🔇 Off' }]} /></div>
          <div><span className="label block mb-2">Motion</span>
            <Seg value={p.settings.reducedMotion ? 'reduced' : 'full'} onChange={(v) => save({ settings: { ...p.settings, reducedMotion: v === 'reduced' } })} options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} /></div>
          <p className="text-xs text-ink-faint">You're playing as a guest. Your session key lives in this browser — clearing site data starts a fresh profile.</p>
          <button className="btn-ghost self-start text-sm" onClick={() => { if (confirm('Sign out of this guest profile on this browser? You will not be able to get it back.')) { tokenStore.set(null); location.href = '/'; } }}>Sign out of guest profile</button>
        </div>
      </div>

      <div className="flex flex-col gap-6">
        <div className="card p-6">
          <h2 className="text-xl font-bold">Match history</h2>
          {!history ? <p className="text-ink-soft mt-3">Loading…</p> : history.length === 0 ? <p className="text-ink-soft mt-3">No matches yet.</p> : (
            <ul className="mt-3 grid gap-2">
              {history.map((h) => (
                <li key={h.matchId} className="grid grid-cols-[auto_1fr_auto] gap-3 items-center rounded-2xl bg-paper p-3">
                  <span className={`w-10 h-10 grid place-items-center rounded-xl border-2 border-ink font-display font-bold ${h.won ? 'bg-clash-green text-white' : 'bg-white'}`}>#{h.rank}</span>
                  <div className="min-w-0">
                    <div className="font-semibold">{MODES.find((m) => m.id === h.mode)?.name ?? h.mode} · {h.players} players</div>
                    <div className="text-xs text-ink-soft">{new Date(h.playedAt).toLocaleString()} · avg {h.avgSimilarity.toFixed(1)}% · best {h.bestSimilarity.toFixed(1)}%</div>
                  </div>
                  <span className="font-display font-bold tabular-nums">{h.points} pts</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-6">
          <h2 className="text-xl font-bold">Favourite colours</h2>
          {p.favorites.length === 0 ? <p className="text-ink-soft mt-2">Star colours in the Color Lab or while mixing.</p> : (
            <div className="flex flex-wrap gap-2 mt-3">
              {p.favorites.map((f) => (
                <button key={f} onClick={() => toggleFavorite(f)} className="group flex items-center gap-2 rounded-xl border-2 border-line bg-white pr-2 hover:border-ink" title="Remove">
                  <span className="w-9 h-9 rounded-l-[10px]" style={{ background: f }} /><span className="font-mono text-xs">{f}</span><span className="text-ink-faint group-hover:text-clash-red">×</span>
                </button>
              ))}
            </div>
          )}
          <p className="text-sm text-ink-soft mt-4">{p.palettes.length} saved palette{p.palettes.length === 1 ? '' : 's'} — manage them in the Color Lab.</p>
        </div>
      </div>
    </div>
  );
}
