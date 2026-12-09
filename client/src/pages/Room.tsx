import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  MODES, PAINT_MAP, recipeShares, RoomSettings, RoomState, PlayerPublic, Recipe, similarityLabel, effectiveSettings,
} from '@shared/index';
import { useSession } from '../lib/session';
import { sfx } from '../lib/sound';
import { NameGate } from '../App';
import PaintStudio, { MixState, MIN_UNIFORMITY } from '../components/PaintStudio';
import SettingsForm from '../components/SettingsForm';
import { Avatar, SimilarityBadge, Swatch, TimerRing, copy, useTicker } from '../components/ui';
import { SplitSwatch, diffHints } from '../components/ColorDiff';

export default function RoomPage() {
  return (
    <NameGate title="Pick a name to join">
      <RoomInner />
    </NameGate>
  );
}

function RoomInner() {
  const { code = '' } = useParams();
  const { room, emit, connected } = useSession();
  const [error, setError] = useState<string | null>(null);
  const upper = code.toUpperCase();
  const joining = useRef(false);

  useEffect(() => {
    if (!connected || room?.code === upper || joining.current) return;
    joining.current = true;
    emit('room:join', { code: upper }).then((res) => {
      joining.current = false;
      if (!res.ok) setError(res.error);
    });
  }, [connected, room?.code, upper, emit]);

  if (error)
    return (
      <div className="card max-w-md mx-auto p-8 text-center">
        <div className="text-5xl">🫥</div>
        <h2 className="text-2xl font-bold mt-3">Can't join {upper}</h2>
        <p className="text-ink-soft mt-2">{error}</p>
        <Link to="/" className="btn-primary mt-6">Back home</Link>
      </div>
    );
  if (!room || room.code !== upper) return <div className="py-24 text-center text-ink-soft">{connected ? 'Joining room…' : 'Connecting…'}</div>;

  switch (room.phase) {
    case 'lobby': return <Lobby room={room} />;
    case 'countdown':
    case 'playing': return <Game key={room.round} room={room} />;
    case 'reveal': return <RoundReveal room={room} />;
    case 'final': return <Final room={room} />;
  }
}

// ---------------------------------------------------------------- Lobby
function Lobby({ room }: { room: RoomState }) {
  const { profile, emit, toast, leaveRoom } = useSession();
  const nav = useNavigate();
  const isHost = profile?.id === room.hostId;
  const [draft, setDraft] = useState<RoomSettings>(room.settings);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const invite = `${location.origin}/room/${room.code}`;
  const mode = MODES.find((m) => m.id === room.settings.mode)!;
  const eff = effectiveSettings(room.settings);

  useEffect(() => setDraft(room.settings), [room.settings]);

  const onSettings = (s: RoomSettings) => {
    setDraft(s);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const res = await emit('room:settings', { settings: s });
      if (!res.ok) { toast(res.error, 'error'); setDraft(room.settings); }
    }, 350);
  };

  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Color Clash', text: `Join my Color Clash room ${room.code}`, url: invite }); return; } catch { /* cancelled */ }
    }
    if (await copy(invite)) toast('Invite link copied', 'success');
  };

  const start = async () => {
    const res = await emit('match:start');
    if (!res.ok) toast(res.error, 'error');
  };

  const me = room.players.find((p) => p.id === profile?.id);

  return (
    <div className="grid lg:grid-cols-[1fr_1.2fr] gap-6">
      <div className="flex flex-col gap-6">
        <div className="card p-6">
          <div className="label">{room.settings.isPrivate ? '🔒 Private room' : '🌍 Public room'}</div>
          <h1 className="text-3xl sm:text-4xl font-bold mt-1 break-words">{room.settings.name}</h1>
          <div className="mt-5 flex items-center gap-3">
            <button onClick={async () => (await copy(room.code)) && toast('Code copied', 'success')}
              className="font-mono text-4xl sm:text-5xl tracking-[0.18em] font-bold rounded-2xl border-2 border-dashed border-ink px-4 py-2 hover:bg-white transition"
              aria-label={`Room code ${room.code}, tap to copy`}>{room.code}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={share}>🔗 Invite friends</button>
            <button className="btn-light" onClick={async () => (await copy(invite)) && toast('Invite link copied', 'success')}>Copy link</button>
          </div>
          <div className="mt-3 font-mono text-xs text-ink-faint break-all">{invite}</div>
        </div>

        <div className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">Players <span className="text-ink-faint font-normal">{room.players.length}/{room.settings.maxPlayers}</span></h2>
            {eff.teams && me && (
              <div className="flex gap-1">
                {(['A', 'B'] as const).map((t) => (
                  <button key={t} className={`btn-light !min-h-[36px] !px-3 text-sm ${me.team === t ? '!bg-ink !text-paper' : ''}`}
                    onClick={async () => { const r = await emit('room:team', { team: t }); if (!r.ok) toast(r.error, 'error'); }}>Team {t}</button>
                ))}
              </div>
            )}
          </div>
          {eff.teams ? (
            <div className="grid grid-cols-2 gap-3 mt-4">
              {(['A', 'B'] as const).map((t) => (
                <div key={t} className={`rounded-2xl p-3 ${t === 'A' ? 'bg-clash-red/10' : 'bg-clash-blue/10'}`}>
                  <div className="label mb-2">Team {t}</div>
                  <PlayerRows players={room.players.filter((p) => p.team === t)} room={room} isHost={isHost} />
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4"><PlayerRows players={room.players} room={room} isHost={isHost} /></div>
          )}
          {room.players.length < 2 && <p className="text-sm text-ink-soft mt-4">Waiting for friends… you can also start solo to warm up (solo matches give reduced XP).</p>}
        </div>
      </div>

      <div className="card p-6 flex flex-col">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Match settings</h2>
          {!isHost && <span className="chip">Host controls these</span>}
        </div>
        <div className="mt-4 flex-1">
          {isHost ? (
            <SettingsForm value={draft} onChange={onSettings} />
          ) : (
            <dl className="grid grid-cols-2 gap-3">
              {[
                ['Mode', `${mode.emoji} ${mode.name}`], ['Difficulty', room.settings.difficulty], ['Rounds', eff.rounds],
                ['Round time', `${eff.roundDuration}s`], ['Max players', room.settings.maxPlayers], ['Paint limit', eff.paintLimit ? `${eff.paintLimit} drops` : 'Unlimited'],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-2xl bg-paper p-3"><dt className="label">{k}</dt><dd className="font-semibold capitalize mt-1">{v}</dd></div>
              ))}
              <p className="col-span-2 text-sm text-ink-soft">{mode.blurb}</p>
            </dl>
          )}
        </div>
        <div className="mt-6 flex gap-3">
          <button className="btn-light" onClick={async () => { await leaveRoom(); nav('/'); }}>Leave</button>
          {isHost ? (
            <button className="btn-primary flex-1 text-lg" onClick={start}>Start match ▶</button>
          ) : (
            <div className="flex-1 grid place-items-center rounded-2xl bg-paper text-ink-soft font-semibold">Waiting for the host to start…</div>
          )}
        </div>
      </div>
    </div>
  );
}

function PlayerRows({ players, room, isHost, showSubmitted }: { players: PlayerPublic[]; room: RoomState; isHost?: boolean; showSubmitted?: boolean }) {
  const { profile, emit, toast } = useSession();
  return (
    <ul className="grid gap-2">
      <AnimatePresence initial={false}>
        {players.map((p) => (
          <motion.li layout key={p.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
            className={`flex items-center gap-3 rounded-2xl border-2 bg-white p-2 pr-3 ${p.id === profile?.id ? 'border-ink' : 'border-line'} ${p.connected ? '' : 'opacity-50'}`}>
            <Avatar name={p.name} color={p.avatar} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate">{p.name}{p.id === profile?.id && <span className="text-ink-faint font-normal"> (you)</span>}</div>
              <div className="text-xs text-ink-soft">Lv {p.level}{p.isHost && ' · 👑 host'}{!p.connected && ' · reconnecting…'}</div>
            </div>
            {showSubmitted && (p.submitted ? <span className="chip !bg-clash-green !text-white !border-ink">✓ in</span> : <span className="chip text-ink-faint">mixing…</span>)}
            {room.phase !== 'lobby' && <span className="font-display font-bold tabular-nums">{p.score}</span>}
            {isHost && p.id !== profile?.id && room.phase === 'lobby' && (
              <button className="btn-ghost !min-h-[32px] text-xs" onClick={async () => { const r = await emit('room:kick', { playerId: p.id }); if (!r.ok) toast(r.error, 'error'); }}
                aria-label={`Remove ${p.name}`}>Kick</button>
            )}
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

// ---------------------------------------------------------------- Game
function Game({ room }: { room: RoomState }) {
  const { profile, emit, toast, now, toggleFavorite } = useSession();
  const [mix, setMix] = useState<MixState | null>(null);
  const ready = !!mix && !mix.empty && mix.uniformity >= MIN_UNIFORMITY;
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const me = room.players.find((p) => p.id === profile?.id);
  const already = submitted ?? (me?.submitted ? 'submitted' : null);
  const mode = MODES.find((m) => m.id === room.settings.mode)!;
  useTicker(250);

  const playing = room.phase === 'playing';
  const left = room.roundEndsAt ? room.roundEndsAt - now() : 0;
  const lastTick = useRef(99);
  useEffect(() => {
    const s = Math.ceil(left / 1000);
    if (playing && !already && s <= 5 && s > 0 && s !== lastTick.current) { lastTick.current = s; sfx.tick(); }
  });
  useEffect(() => { if (playing) sfx.go(); }, [playing]);

  const submit = async () => {
    if (!playing || already || !ready || !mix) return;
    setBusy(true);
    const res = await emit<{ hex: string }>('round:submit', { recipe: mix.recipe });
    setBusy(false);
    if (res.ok) { setSubmitted(res.hex); sfx.submit(); } else toast(res.error, 'error');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target as HTMLElement).closest('input,textarea,button')) submit(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const total = room.roundEndsAt && room.roundStartedAt ? room.roundEndsAt - room.roundStartedAt : 1;
  const myHex = submitted && submitted !== 'submitted' ? submitted : mix && !mix.empty ? mix.hex : null;

  return (
    <div className="relative">
      <AnimatePresence>{room.phase === 'countdown' && <Countdown room={room} />}</AnimatePresence>

      <div className="flex items-center gap-3 mb-5">
        <div className="min-w-0 flex-1">
          <div className="label">Round {room.round} of {room.totalRounds} · {mode.emoji} {mode.name}{room.paintLimit ? ` · ${room.paintLimit} drops max` : ''}</div>
          <h1 className="text-2xl sm:text-3xl font-bold truncate">{already ? 'Locked in — waiting for others' : 'Match the target'}</h1>
        </div>
        {playing && room.roundEndsAt && <TimerRing endsAt={room.roundEndsAt} total={total} now={now} />}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-6 pb-24 lg:pb-0">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="label mb-2">Target</div>
              <TargetSwatch room={room} now={now} />
            </div>
            <div>
              <div className="label mb-2">{already ? 'Submitted' : 'Your mix'}</div>
              <Swatch hex={myHex} className="aspect-square shadow-lift" label="Your mix">
                {!myHex && <span className="absolute inset-0 grid place-items-center text-sm font-semibold text-ink-faint">empty</span>}
              </Swatch>
            </div>
          </div>
          <div className="card p-4 hidden lg:block">
            <div className="label mb-3">Players</div>
            <PlayerRows players={room.players} room={room} showSubmitted />
          </div>
        </div>

        <div>
          {already ? (
            <div className="card p-8 text-center">
              <motion.div initial={{ scale: 0.5, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} className="text-6xl">🎨</motion.div>
              <h2 className="text-2xl font-bold mt-3">Colour submitted</h2>
              <p className="text-ink-soft mt-1">The server is holding your mix. Results appear when everyone is in or time runs out.</p>
              <p className="mt-3 text-sm">{room.players.filter((p) => p.submitted).length}/{room.players.length} players submitted</p>
            </div>
          ) : (
            <PaintStudio limitDrops={room.paintLimit} disabled={!playing} onChange={setMix} onSave={(h) => toggleFavorite(h)} />
          )}
          <div className="lg:hidden card p-4 mt-4">
            <div className="label mb-3">Players</div>
            <PlayerRows players={room.players} room={room} showSubmitted />
          </div>
        </div>
      </div>

      {!already && (
        <div className="fixed lg:static bottom-0 inset-x-0 z-30 p-3 lg:p-0 lg:mt-6 bg-paper/90 lg:bg-transparent backdrop-blur lg:backdrop-blur-none border-t lg:border-0 border-line">
          <div className="max-w-6xl mx-auto flex justify-end">
            <button className="btn-primary w-full lg:w-auto lg:min-w-[280px] text-lg min-h-[56px]" disabled={!playing || busy || !ready} onClick={submit}>
              {busy ? 'Submitting…' : mix && !mix.empty && !ready ? 'Keep stirring…' : 'Submit colour ✓'} <span className="hidden sm:inline text-xs opacity-60 font-normal">Enter</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TargetSwatch({ room, now }: { room: RoomState; now: () => number }) {
  if (room.target) {
    return (
      <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
        <Swatch hex={room.target} className="aspect-square shadow-lift" label="Target colour" />
      </motion.div>
    );
  }
  if (room.mystery) {
    const secs = Math.max(0, Math.ceil((room.mystery.revealAt - now()) / 1000));
    return (
      <div className="aspect-square rounded-3xl border-2 border-ink bg-ink text-paper p-4 flex flex-col justify-between shadow-lift">
        <div className="text-3xl">🕵️</div>
        <div className="space-y-1 text-sm">
          <div><span className="opacity-60">Hue</span> <b>{room.mystery.hue}</b></div>
          <div><span className="opacity-60">Lightness</span> <b>{room.mystery.lightness}</b></div>
          <div><span className="opacity-60">Saturation</span> <b>{room.mystery.chroma}</b></div>
        </div>
        <div className="text-xs opacity-70">Swatch appears in {secs}s</div>
      </div>
    );
  }
  return <Swatch hex={null} className="aspect-square shadow-lift" label="Target (hidden)"><span className="absolute inset-0 grid place-items-center text-4xl">?</span></Swatch>;
}

function Countdown({ room }: { room: RoomState }) {
  const { now } = useSession();
  useTicker(100);
  const n = Math.max(1, Math.ceil(((room.countdownEndsAt ?? 0) - now()) / 1000));
  const last = useRef(0);
  useEffect(() => { if (n !== last.current) { last.current = n; sfx.click(); } }, [n]);
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-paper/80 backdrop-blur" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="text-center">
        <div className="label">Round {room.round} of {room.totalRounds}</div>
        <AnimatePresence mode="popLayout">
          <motion.div key={n} initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}
            className="font-display font-extrabold text-[9rem] leading-none" style={{ color: ['#24B47E', '#FFC23D', '#FF5A3C', '#2E6BFF'][n % 4] }}>{n}</motion.div>
        </AnimatePresence>
        <div className="font-semibold text-ink-soft">Get your brushes ready</div>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------- Round results
function RecipeChips({ recipe }: { recipe: Recipe }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {recipeShares(recipe).map(({ id, pct }) => (
        <span key={id} className="inline-flex items-center gap-1 rounded-full border border-ink/30 bg-white px-2 py-0.5 text-xs font-semibold">
          <span className="w-3 h-3 rounded-full border border-ink/40" style={{ background: PAINT_MAP[id].hex }} />
          {PAINT_MAP[id].short} {pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%
        </span>
      ))}
    </span>
  );
}

function RoundReveal({ room }: { room: RoomState }) {
  const { profile, emit, now } = useSession();
  useTicker(250);
  const r = room.results[room.results.length - 1];
  const isHost = profile?.id === room.hostId;
  const mine = r.entries.find((e) => e.playerId === profile?.id);
  const winner = r.entries.find((e) => e.playerId === r.winnerId);
  const secs = Math.max(0, Math.ceil(((room.revealEndsAt ?? 0) - now()) / 1000));
  const last = room.round >= room.totalRounds;
  useEffect(() => { if (r.winnerId === profile?.id) sfx.win(); }, [r.winnerId, profile?.id]);

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 mb-6">
        <div className="flex-1 min-w-0">
          <div className="label">Round {r.round} of {room.totalRounds} results</div>
          <h1 className="text-3xl sm:text-4xl font-bold">{winner ? <>🏆 {winner.name} wins the round!</> : 'Nobody submitted this round'}</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-ink-soft">{last ? 'Final results' : 'Next round'} in {secs}s</span>
          {isHost && <button className="btn-primary !min-h-[44px]" onClick={() => emit('round:next')}>{last ? 'Show final results' : 'Next round'} →</button>}
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-6">
        <div className="card p-5">
          <div className="label mb-2">Target</div>
          <Swatch hex={r.target} className="aspect-[4/3] shadow-lift" label="Target"><span className="absolute bottom-3 left-4 font-mono font-bold">{r.target}</span></Swatch>
          <div className="mt-4 label">How to make it</div>
          <div className="mt-2"><RecipeChips recipe={r.targetRecipe} /></div>
          {mine?.hex && (
            <div className="mt-5 rounded-2xl bg-paper p-4">
              <div className="label">Your colour</div>
              <SplitSwatch target={r.target} mine={mine.hex} className="h-16 mt-2" />
              <div className="mt-2 text-sm"><b>{similarityLabel(mine.similarity)}</b> — {diffHints(r.target, mine.hex).join(', ')}.</div>
            </div>
          )}
          {r.teamPoints && (
            <div className="mt-5 grid grid-cols-2 gap-2">
              {(['A', 'B'] as const).map((t) => (
                <div key={t} className={`rounded-2xl p-3 text-center ${t === 'A' ? 'bg-clash-red/10' : 'bg-clash-blue/10'}`}>
                  <div className="label">Team {t}</div><div className="font-display text-2xl font-bold">{r.teamPoints![t]}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="label mb-3">Rankings</div>
          <ol className="grid gap-2">
            {r.entries.map((e, i) => (
              <motion.li key={e.playerId} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }}
                className={`grid grid-cols-[auto_auto_1fr_auto] items-center gap-3 rounded-2xl border-2 bg-white p-2.5 ${e.playerId === profile?.id ? 'border-ink' : 'border-line'}`}>
                <span className="w-8 text-center font-display font-extrabold text-xl">{e.rank === 1 && e.hex ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : e.rank}</span>
                <SplitSwatch target={r.target} mine={e.hex} className="w-14 h-14 !rounded-2xl" />
                <div className="min-w-0">
                  <div className="font-semibold truncate">{e.name}{e.team && <span className="text-xs text-ink-faint"> · Team {e.team}</span>}</div>
                  <div className="text-xs text-ink-soft font-mono">{e.hex ?? 'no submission'}{e.deltaE !== null && <> · ΔE {e.deltaE.toFixed(2)}</>}</div>
                  {e.recipe && <div className="mt-1 hidden sm:block"><RecipeChips recipe={e.recipe} /></div>}
                </div>
                <div className="text-right">
                  <SimilarityBadge value={e.similarity} />
                  <div className="text-xs font-semibold text-ink-soft">+{e.points} pts{e.bonus ? ` (⚡${e.bonus})` : ''}</div>
                </div>
              </motion.li>
            ))}
          </ol>
          <div className="mt-6 label mb-2">Match leaderboard</div>
          <PlayerRows players={[...room.players].sort((a, b) => b.score - a.score)} room={room} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Final
function Final({ room }: { room: RoomState }) {
  const { profile, emit, toast, leaveRoom } = useSession();
  const nav = useNavigate();
  const f = room.final!;
  const isHost = profile?.id === room.hostId;
  const winner = f.standings.find((s) => s.playerId === f.winnerId);
  const mine = f.standings.find((s) => s.playerId === profile?.id);
  const iWon = f.winningTeam ? mine?.team === f.winningTeam : f.winnerId === profile?.id;
  useEffect(() => { if (iWon) sfx.win(); }, [iWon]);
  const confetti = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    x: Math.random() * 100, d: Math.random() * 0.8, c: ['#FF5A3C', '#FFC23D', '#2E6BFF', '#24B47E', '#FF5FA2'][i % 5], r: Math.random() * 360,
  })), []);

  const act = async (ev: string) => { const r = await emit(ev); if (!r.ok) toast(r.error, 'error'); };
  const headline = f.winningTeam ? (f.winningTeam === 'tie' ? "It's a tie!" : `Team ${f.winningTeam} wins!`) : winner ? `${winner.name} wins!` : 'Match over';

  return (
    <div className="relative">
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden>
        {confetti.map((c, i) => (
          <motion.span key={i} className="absolute w-3 h-5 rounded-sm" style={{ left: `${c.x}%`, top: -20, background: c.c }}
            initial={{ y: -40, rotate: c.r }} animate={{ y: '110vh', rotate: c.r + 540 }} transition={{ duration: 2.6 + c.d * 2, delay: c.d, ease: 'easeIn' }} />
        ))}
      </div>
      <div className="relative z-10 text-center">
        <div className="label">Final results · {f.rated ? 'ranked match' : 'unranked (solo)'}</div>
        <motion.h1 initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 14 }}
          className="text-5xl sm:text-6xl font-extrabold mt-2">🏆 {headline}</motion.h1>
        {mine && <p className="mt-3 text-lg text-ink-soft">You finished <b className="text-ink">#{mine.rank}</b> with <b className="text-ink">{mine.total}</b> points and earned <b className="text-clash-green">+{mine.xpGained} XP</b>.</p>}
      </div>

      <div className="relative z-10 grid lg:grid-cols-[1.6fr_1fr] gap-6 mt-8">
        <div className="card p-5 overflow-x-auto">
          <table className="w-full text-left min-w-[520px]">
            <thead><tr className="label"><th className="py-2 pl-2">#</th><th>Player</th><th className="text-right">Points</th><th className="text-right">Avg</th><th className="text-right">Best</th><th className="text-right">Wins</th><th className="text-right pr-2">XP</th></tr></thead>
            <tbody>
              {f.standings.map((s, i) => (
                <motion.tr key={s.playerId} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 * i }}
                  className={`border-t border-line ${s.playerId === profile?.id ? 'bg-clash-yellow/20' : ''}`}>
                  <td className="py-3 pl-2 font-display font-bold text-xl">{s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : s.rank}</td>
                  <td className="font-semibold">{s.name}{s.team && <span className="text-xs text-ink-faint"> · Team {s.team}</span>}</td>
                  <td className="text-right font-display font-bold tabular-nums">{s.total}</td>
                  <td className="text-right tabular-nums">{s.avgSimilarity.toFixed(1)}%</td>
                  <td className="text-right tabular-nums">{s.bestSimilarity.toFixed(1)}%</td>
                  <td className="text-right tabular-nums">{s.roundsWon}</td>
                  <td className="text-right pr-2 text-clash-green font-semibold">+{s.xpGained}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          {f.teamTotals && (
            <div className="grid grid-cols-2 gap-3 mt-4">
              {(['A', 'B'] as const).map((t) => (
                <div key={t} className={`rounded-2xl p-3 text-center ${t === 'A' ? 'bg-clash-red/10' : 'bg-clash-blue/10'}`}>
                  <div className="label">Team {t}</div><div className="font-display text-3xl font-bold">{f.teamTotals![t]}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card p-5 flex flex-col gap-4">
          <div className="label">Match stats</div>
          <div className="grid grid-cols-2 gap-3">
            <Stat k="Rounds" v={f.stats.rounds} />
            <Stat k="Average match" v={`${f.stats.avgSimilarity.toFixed(1)}%`} />
            <Stat k="Paint used" v={`${f.stats.totalDrops} drops`} />
            <Stat k="Best mix" v={f.stats.bestRound ? `${f.stats.bestRound.similarity.toFixed(1)}%` : '—'} sub={f.stats.bestRound ? `${f.stats.bestRound.name}, round ${f.stats.bestRound.round}` : ''} />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {room.results.map((r) => <span key={r.round} title={`Round ${r.round}: ${r.target}`} className="w-9 h-9 rounded-xl border-2 border-ink" style={{ background: r.target }} />)}
          </div>
          <div className="flex-1" />
          {isHost ? (
            <>
              <button className="btn-primary" onClick={() => act('match:start')}>↻ Play again</button>
              <button className="btn-light" onClick={() => act('match:lobby')}>Return to lobby</button>
            </>
          ) : (
            <div className="rounded-2xl bg-paper p-3 text-center text-sm text-ink-soft font-semibold">The host can start another match or return to the lobby.</div>
          )}
          <button className="btn-ghost" onClick={async () => { await leaveRoom(); nav('/'); }}>Leave room</button>
        </div>
      </div>
    </div>
  );
}

function Stat({ k, v, sub }: { k: string; v: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl bg-paper p-3">
      <div className="label">{k}</div>
      <div className="font-display text-xl font-bold mt-0.5">{v}</div>
      {sub && <div className="text-xs text-ink-soft">{sub}</div>}
    </div>
  );
}

export { RecipeChips };
