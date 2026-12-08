import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { DEFAULT_SETTINGS, MODES, PublicRoomSummary, RoomSettings, mixRecipe } from '@shared/index';
import { useSession } from '../lib/session';
import { api } from '../lib/api';
import { Blobs, Logo, Modal } from '../components/ui';
import SettingsForm from '../components/SettingsForm';
import { NameGate } from '../App';

export default function Home() {
  const { profile, emit, toast, connected } = useSession();
  const nav = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [settings, setSettings] = useState<RoomSettings>({ ...DEFAULT_SETTINGS, name: '' });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);

  useEffect(() => {
    let live = true;
    const load = () => api.rooms().then((r) => live && setRooms(r.rooms)).catch(() => {});
    load();
    const i = setInterval(load, 5000);
    return () => { live = false; clearInterval(i); };
  }, []);

  const run = async (fn: () => Promise<{ ok: boolean; error?: string; code?: string }>) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res.ok && res.code) nav(`/room/${res.code}`);
    else if (!res.ok) toast(res.error ?? 'Failed', 'error');
  };

  const quickPlay = () => run(() => emit<{ code: string }>('room:quickplay'));
  const create = () => run(() => emit<{ code: string }>('room:create', { settings: { ...settings, name: settings.name || `${profile?.name}'s room` } }));
  const join = (c = code) => run(() => emit<{ code: string }>('room:join', { code: c.trim().toUpperCase() }));

  return (
    <div className="relative">
      <Blobs />
      <section className="relative grid lg:grid-cols-[1.15fr_1fr] gap-10 items-center pt-2 sm:pt-6">
        <div>
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <Logo size="lg" />
          </motion.div>
          <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}
            className="mt-5 text-lg sm:text-xl text-ink-soft max-w-xl leading-relaxed">
            Everyone gets the same target colour. Squeeze real paint tubes into your palette, mix, and submit before the clock runs out.
            Closest colour wins the round.
          </motion.p>

          <div className="mt-8 max-w-xl">
            {!profile ? (
              <NameGate title="What should we call you?">{null}</NameGate>
            ) : (
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.14 }} className="flex flex-col gap-3">
                <button className="btn-primary text-lg min-h-[60px]" disabled={busy || !connected} onClick={quickPlay}>▶ Play now <span className="font-normal opacity-70 text-sm">— join a public match</span></button>
                <div className="grid grid-cols-2 gap-3">
                  <button className="btn-light min-h-[56px]" disabled={!connected} onClick={() => setCreateOpen(true)}>＋ Create room</button>
                  <button className="btn-light min-h-[56px]" disabled={!connected} onClick={() => setJoinOpen(true)}># Join with code</button>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Link to="/practice" className="btn-light !min-h-[48px] text-sm">Practice</Link>
                  <Link to="/lab" className="btn-light !min-h-[48px] text-sm">Color Lab</Link>
                  <Link to="/leaderboard" className="btn-light !min-h-[48px] text-sm">Leaderboards</Link>
                </div>
              </motion.div>
            )}
          </div>
        </div>
        <HeroDemo />
      </section>

      <section className="relative mt-14 grid lg:grid-cols-[1fr_1.1fr] gap-6">
        <div className="card p-6">
          <h2 className="text-2xl font-bold">How to play</h2>
          <ol className="mt-4 grid gap-3">
            {[
              ['Join', 'Create a room and send the invite link, or jump into a public match.'],
              ['Read the target', 'Everyone sees the same colour at the same time.'],
              ['Mix', 'Drop paint from the tubes. It behaves like real paint: yellow + blue = green.'],
              ['Submit', 'The server scores you with CIEDE2000, a perceptual colour difference. Higher similarity means more points.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="w-8 h-8 shrink-0 grid place-items-center rounded-full border-2 border-ink font-display font-bold" style={{ background: ['#FF5A3C', '#FFC23D', '#2E6BFF', '#24B47E'][i], color: i === 1 ? '#1B1A17' : '#fff' }}>{i + 1}</span>
                <div><div className="font-semibold">{t}</div><div className="text-ink-soft text-sm">{d}</div></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold">Open public rooms</h2>
            <span className="text-xs text-ink-faint">refreshes live</span>
          </div>
          {rooms.length === 0 ? (
            <p className="text-ink-soft mt-4">No public rooms right now. Hit <b>Play now</b> to open one.</p>
          ) : (
            <ul className="mt-4 grid gap-2">
              {rooms.map((r) => (
                <li key={r.code} className="flex items-center gap-3 rounded-2xl border-2 border-line bg-white p-3">
                  <span className="text-2xl">{MODES.find((m) => m.id === r.mode)?.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{r.name}</div>
                    <div className="text-xs text-ink-soft">{MODES.find((m) => m.id === r.mode)?.name} · {r.players}/{r.maxPlayers} players · {r.phase === 'lobby' ? 'in lobby' : 'match in progress'}</div>
                  </div>
                  <button className="btn-light !min-h-[40px] text-sm" disabled={!profile || !connected} onClick={() => join(r.code)}>Join</button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 grid grid-cols-3 sm:grid-cols-6 gap-2">
            {MODES.map((m) => (
              <div key={m.id} className="rounded-2xl bg-paper p-2 text-center" title={m.blurb}>
                <div className="text-xl">{m.emoji}</div>
                <div className="text-[11px] font-semibold leading-tight mt-1">{m.name}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create a room">
        <SettingsForm value={settings} onChange={setSettings} />
        <button className="btn-primary w-full mt-6" disabled={busy} onClick={create}>Create room</button>
      </Modal>

      <Modal open={joinOpen} onClose={() => setJoinOpen(false)} title="Join a room">
        <form onSubmit={(e) => { e.preventDefault(); join(); }}>
          <label className="label block mb-2" htmlFor="code">Room code</label>
          <input id="code" className="input font-mono text-2xl tracking-[0.3em] uppercase text-center" maxLength={5} autoFocus
            value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())} placeholder="ABCDE" />
          <p className="text-sm text-ink-soft mt-2">Got an invite link? Opening it joins automatically.</p>
          <button className="btn-primary w-full mt-5" disabled={busy || code.length !== 5}>Join</button>
        </form>
      </Modal>
    </div>
  );
}

function HeroDemo() {
  const steps = [{}, { yellow: 2 }, { yellow: 2, blue: 1 }, { yellow: 2, blue: 1, white: 2 }];
  const labels = ['', 'Yellow', '+ Blue', '+ White'];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % steps.length), 1400);
    return () => clearInterval(t);
  }, [steps.length]);
  const target = mixRecipe({ yellow: 2, blue: 1, white: 2 });
  const hex = i === 0 ? '#F4F1EA' : mixRecipe(steps[i]);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 }} className="card p-6 sm:p-8 relative overflow-hidden" aria-hidden>
      <div className="flex gap-4">
        <div className="flex-1">
          <div className="label mb-2">Target</div>
          <div className="aspect-square rounded-[2rem] border-2 border-ink shadow-lift" style={{ background: target }} />
        </div>
        <div className="flex-1">
          <div className="label mb-2">Your mix · <span className="normal-case tracking-normal">{labels[i] || 'empty'}</span></div>
          <div className="aspect-square rounded-[2rem] border-2 border-ink bg-white shadow-lift p-3">
            <motion.div key={i} className="w-full h-full rounded-blob border-2 border-ink/70" style={{ background: hex }}
              initial={{ scale: 0.85, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 12 }} />
          </div>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between">
        <span className="font-mono text-sm text-ink-soft">{target}</span>
        <span className="font-display font-extrabold text-3xl">{i === 3 ? '100%' : '…'}</span>
      </div>
    </motion.div>
  );
}
