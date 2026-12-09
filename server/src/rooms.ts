// Authoritative in-memory room + match engine.
// Clients send intents (join, start, submit a paint recipe). The server owns
// the target colour, timers, mixing of submitted recipes, scoring and rewards.

import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import {
  AVATAR_COLORS, COUNTDOWN_MS, DEFAULT_SETTINGS, FinalResult, LIMITS, MODES, PlayerPublic, PublicRoomSummary,
  REVEAL_MS, Recipe, RoomSettings, RoomState, RoundEntry, RoundResult, Team, compareColors, effectiveSettings,
  generateTarget, makeRoomCode, mixRecipe, mysteryHintsFor, roundPoints, sanitizeRecipe, totalDrops, Phase, UNITS_PER_DROP,
} from '../../shared/src/index';
import type { Store, MatchRecord } from './store/types';
import { cleanName } from './validate';

const LOBBY_GRACE_MS = 30_000; // keep a disconnected player's lobby seat this long
const MATCH_GRACE_MS = 120_000; // …and their match seat this long
const SUBMIT_GRACE_MS = 600; // latency allowance after the timer hits zero

interface ServerPlayer {
  id: string;
  name: string;
  avatar: string;
  level: number;
  team: Team | null;
  sockets: Set<string>;
  connected: boolean;
  dropTimer: NodeJS.Timeout | null;
  score: number;
  joinedAt: number;
}

interface Submission {
  recipe: Recipe;
  hex: string;
  at: number;
}

export class GameError extends Error {}

export class Room {
  settings: RoomSettings;
  hostId: string;
  players = new Map<string, ServerPlayer>();
  phase: Phase = 'lobby';
  round = 0;
  target: { hex: string; recipe: Recipe } | null = null;
  submissions = new Map<string, Submission>();
  results: RoundResult[] = [];
  final: FinalResult | null = null;
  matchId: string | null = null;
  rewarded = new Set<string>(); // match ids already rewarded
  countdownEndsAt: number | null = null;
  roundStartedAt: number | null = null;
  roundEndsAt: number | null = null;
  revealEndsAt: number | null = null;
  revealAt: number | null = null;
  private timers: NodeJS.Timeout[] = [];
  private eff: ReturnType<typeof effectiveSettings>;
  /** players who took part in the current match (for results / rewards) */
  participants = new Map<string, { name: string; team: Team | null }>();

  constructor(public code: string, settings: RoomSettings, hostId: string, private mgr: RoomManager) {
    this.settings = settings;
    this.hostId = hostId;
    this.eff = effectiveSettings(settings);
  }

  // ---------- views ----------
  publicPlayers(): PlayerPublic[] {
    return [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, isHost: p.id === this.hostId, connected: p.connected,
        team: p.team, submitted: this.submissions.has(p.id), score: p.score, level: p.level,
      }));
  }

  state(): RoomState {
    const now = Date.now();
    const hideTarget =
      this.phase === 'countdown' || (this.phase === 'playing' && this.eff.mystery && this.revealAt !== null && now < this.revealAt);
    return {
      code: this.code,
      settings: this.settings,
      players: this.publicPlayers(),
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds: this.eff.rounds,
      countdownEndsAt: this.countdownEndsAt,
      roundStartedAt: this.roundStartedAt,
      roundEndsAt: this.roundEndsAt,
      revealEndsAt: this.revealEndsAt,
      serverNow: now,
      target: this.target && !hideTarget ? this.target.hex : null,
      mystery: this.eff.mystery && this.target && this.revealAt && this.phase === 'playing' ? mysteryHintsFor(this.target.hex, this.revealAt) : null,
      paintLimit: this.eff.paintLimit,
      results: this.results,
      final: this.final,
    };
  }

  summary(): PublicRoomSummary {
    return { code: this.code, name: this.settings.name, mode: this.settings.mode, players: this.players.size, maxPlayers: this.settings.maxPlayers, phase: this.phase };
  }

  broadcast() {
    this.mgr.io.to(this.channel).emit('room:state', this.state());
  }

  get channel() {
    return `room:${this.code}`;
  }

  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== t);
      fn();
    }, ms);
    this.timers.push(t);
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  // ---------- membership ----------
  addPlayer(p: { id: string; name: string; level: number }, socketId: string) {
    const existing = this.players.get(p.id);
    if (existing) {
      existing.sockets.add(socketId);
      existing.connected = true;
      existing.name = p.name;
      if (existing.dropTimer) clearTimeout(existing.dropTimer);
      existing.dropTimer = null;
      return existing;
    }
    if (this.players.size >= this.settings.maxPlayers) throw new GameError('Room is full');
    const used = new Set([...this.players.values()].map((x) => x.avatar));
    const avatar = AVATAR_COLORS.find((c) => !used.has(c)) ?? AVATAR_COLORS[this.players.size % AVATAR_COLORS.length];
    const sp: ServerPlayer = {
      id: p.id, name: p.name, avatar, level: p.level, team: null, sockets: new Set([socketId]), connected: true,
      dropTimer: null, score: 0, joinedAt: Date.now(),
    };
    if (this.eff.teams) sp.team = this.smallerTeam();
    this.players.set(p.id, sp);
    return sp;
  }

  private smallerTeam(): Team {
    const a = [...this.players.values()].filter((p) => p.team === 'A').length;
    const b = [...this.players.values()].filter((p) => p.team === 'B').length;
    return a <= b ? 'A' : 'B';
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.dropTimer) clearTimeout(p.dropTimer);
    this.players.delete(id);
    if (this.hostId === id) {
      const next = [...this.players.values()].filter((x) => x.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0]
        ?? [...this.players.values()][0];
      if (next) this.hostId = next.id;
    }
    if (this.players.size === 0) {
      this.mgr.deleteRoom(this.code);
      return;
    }
    if (this.phase === 'playing') this.maybeEndEarly();
    this.broadcast();
  }

  socketGone(playerId: string, socketId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.sockets.delete(socketId);
    if (p.sockets.size > 0) return;
    p.connected = false;
    const grace = this.phase === 'lobby' ? LOBBY_GRACE_MS : MATCH_GRACE_MS;
    p.dropTimer = setTimeout(() => {
      this.mgr.forgetPlayer(playerId, this.code);
      this.removePlayer(playerId);
    }, grace);
    // hand host to someone present so the lobby isn't stuck
    if (this.hostId === playerId) {
      const next = [...this.players.values()].find((x) => x.connected);
      if (next) this.hostId = next.id;
    }
    if (this.phase === 'playing') this.maybeEndEarly();
    this.broadcast();
  }

  // ---------- host actions ----------
  assertHost(id: string) {
    if (id !== this.hostId) throw new GameError('Only the host can do that');
  }

  updateSettings(by: string, patch: Partial<RoomSettings>) {
    this.assertHost(by);
    if (this.phase !== 'lobby' && this.phase !== 'final') throw new GameError('Settings are locked during a match');
    const next = validateSettings({ ...this.settings, ...patch });
    if (next.maxPlayers < this.players.size) throw new GameError(`There are already ${this.players.size} players here`);
    const wasTeams = this.eff.teams;
    this.settings = next;
    this.eff = effectiveSettings(next);
    if (this.eff.teams && !wasTeams) this.balanceTeams();
    if (!this.eff.teams) this.players.forEach((p) => (p.team = null));
    this.broadcast();
  }

  setTeam(id: string, team: Team) {
    if (!this.eff.teams) throw new GameError('Teams are only used in Duos');
    if (this.phase !== 'lobby' && this.phase !== 'final') throw new GameError('Teams are locked during a match');
    const p = this.players.get(id);
    if (!p) throw new GameError('Not in this room');
    p.team = team;
    this.broadcast();
  }

  kick(by: string, target: string) {
    this.assertHost(by);
    if (target === by) throw new GameError('You cannot kick yourself');
    const p = this.players.get(target);
    if (!p) return;
    for (const sid of p.sockets) {
      const s = this.mgr.io.sockets.sockets.get(sid);
      s?.leave(this.channel);
      s?.emit('room:kicked', { code: this.code });
    }
    this.mgr.forgetPlayer(target, this.code);
    this.mgr.banned(this.code).add(target);
    this.removePlayer(target);
  }

  private balanceTeams() {
    [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt).forEach((p, i) => (p.team = i % 2 === 0 ? 'A' : 'B'));
  }

  startMatch(by: string) {
    this.assertHost(by);
    if (this.phase !== 'lobby' && this.phase !== 'final') throw new GameError('A match is already running');
    const present = [...this.players.values()].filter((p) => p.connected);
    if (present.length < 1) throw new GameError('Nobody is here');
    if (this.eff.teams) {
      if (present.length < 2) throw new GameError('Duos needs at least 2 players');
      const a = present.filter((p) => p.team === 'A').length;
      const b = present.filter((p) => p.team === 'B').length;
      if (a === 0 || b === 0) this.balanceTeams();
    }
    this.clearTimers();
    this.matchId = randomUUID();
    this.results = [];
    this.final = null;
    this.round = 0;
    this.participants.clear();
    this.players.forEach((p) => (p.score = 0));
    this.nextRound();
  }

  returnToLobby(by: string) {
    this.assertHost(by);
    this.clearTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.target = null;
    this.submissions.clear();
    this.countdownEndsAt = this.roundStartedAt = this.roundEndsAt = this.revealEndsAt = this.revealAt = null;
    this.broadcast();
  }

  skipReveal(by: string) {
    this.assertHost(by);
    if (this.phase !== 'reveal') return;
    this.clearTimers();
    this.afterReveal();
  }

  // ---------- round flow ----------
  private nextRound() {
    this.round += 1;
    this.submissions.clear();
    this.target = generateTarget(this.settings.difficulty, Math.random, this.eff.paintLimit ?? 40);
    this.phase = 'countdown';
    this.countdownEndsAt = Date.now() + COUNTDOWN_MS;
    this.roundStartedAt = this.roundEndsAt = this.revealEndsAt = this.revealAt = null;
    this.later(COUNTDOWN_MS, () => this.beginPlaying());
    this.broadcast();
  }

  private beginPlaying() {
    const now = Date.now();
    this.phase = 'playing';
    this.countdownEndsAt = null;
    this.roundStartedAt = now;
    const dur = this.eff.roundDuration * 1000;
    this.roundEndsAt = now + dur;
    this.players.forEach((p) => this.participants.set(p.id, { name: p.name, team: p.team }));
    if (this.eff.mystery) {
      this.revealAt = now + Math.round(dur / 2);
      this.later(dur / 2, () => this.broadcast());
    }
    this.later(dur + SUBMIT_GRACE_MS, () => this.endRound());
    this.broadcast();
  }

  submit(playerId: string, rawRecipe: unknown) {
    if (this.phase !== 'playing' || !this.roundEndsAt || !this.target) throw new GameError('No round in progress');
    if (Date.now() > this.roundEndsAt + SUBMIT_GRACE_MS) throw new GameError("Time's up");
    if (!this.players.has(playerId)) throw new GameError('Not in this room');
    if (this.submissions.has(playerId)) throw new GameError('Already submitted');
    const recipe = sanitizeRecipe(rawRecipe, this.eff.paintLimit ? this.eff.paintLimit * UNITS_PER_DROP : undefined);
    if (!recipe) throw new GameError(this.eff.paintLimit ? `Invalid paint (limit ${this.eff.paintLimit} drops)` : 'Invalid paint');
    const hex = mixRecipe(recipe); // the server mixes — never trusts a client colour
    this.submissions.set(playerId, { recipe, hex, at: Date.now() });
    this.participants.set(playerId, { name: this.players.get(playerId)!.name, team: this.players.get(playerId)!.team });
    this.broadcast();
    this.maybeEndEarly();
    return { hex };
  }

  private maybeEndEarly() {
    if (this.phase !== 'playing') return;
    const present = [...this.players.values()].filter((p) => p.connected);
    if (present.length > 0 && present.every((p) => this.submissions.has(p.id))) {
      this.clearTimers();
      this.endRound();
    }
  }

  private endRound() {
    if (this.phase !== 'playing' || !this.target || !this.roundStartedAt || !this.roundEndsAt) return;
    const target = this.target;
    const dur = this.roundEndsAt - this.roundStartedAt;
    const entries: RoundEntry[] = [];
    for (const [pid, info] of this.participants) {
      const sub = this.submissions.get(pid);
      const name = this.players.get(pid)?.name ?? info.name;
      const team = this.players.get(pid)?.team ?? info.team;
      if (!sub) {
        entries.push({ playerId: pid, name, team, hex: null, recipe: null, deltaE: null, similarity: 0, points: 0, bonus: 0, rank: 0, submittedAfterMs: null });
        continue;
      }
      const { deltaE, similarity } = compareColors(target.hex, sub.hex);
      const timeLeftFrac = Math.max(0, (this.roundEndsAt - sub.at) / dur);
      const pts = roundPoints(similarity, { speedBonus: this.eff.speedBonus, timeLeftFrac });
      entries.push({
        playerId: pid, name, team, hex: sub.hex, recipe: sub.recipe, deltaE, similarity, points: pts.total, bonus: pts.bonus, rank: 0,
        submittedAfterMs: sub.at - this.roundStartedAt,
      });
    }
    entries.sort((a, b) => b.points - a.points || b.similarity - a.similarity || (a.submittedAfterMs ?? 1e12) - (b.submittedAfterMs ?? 1e12));
    entries.forEach((e, i) => (e.rank = i > 0 && entries[i - 1].points === e.points ? entries[i - 1].rank : i + 1));
    for (const e of entries) {
      const p = this.players.get(e.playerId);
      if (p) p.score += e.points;
    }
    let teamPoints: Record<Team, number> | null = null;
    if (this.eff.teams) {
      teamPoints = { A: 0, B: 0 };
      for (const e of entries) if (e.team) teamPoints[e.team] += e.points;
    }
    const winner = entries[0] && entries[0].hex ? entries[0].playerId : null;
    this.results.push({ round: this.round, target: target.hex, targetRecipe: target.recipe, entries, winnerId: winner, teamPoints });
    this.phase = 'reveal';
    this.revealEndsAt = Date.now() + REVEAL_MS;
    this.later(REVEAL_MS, () => this.afterReveal());
    this.broadcast();
  }

  private afterReveal() {
    if (this.round < this.eff.rounds && this.players.size > 0) this.nextRound();
    else void this.finishMatch();
  }

  private async finishMatch() {
    const matchId = this.matchId!;
    const totals = new Map<string, { name: string; team: Team | null; total: number; sims: number[]; won: number }>();
    for (const r of this.results) {
      for (const e of r.entries) {
        const t = totals.get(e.playerId) ?? { name: e.name, team: e.team, total: 0, sims: [], won: 0 };
        t.total += e.points;
        t.sims.push(e.similarity);
        if (r.winnerId === e.playerId) t.won += 1;
        t.name = e.name;
        t.team = e.team;
        totals.set(e.playerId, t);
      }
    }
    const standings = [...totals.entries()]
      .map(([playerId, t]) => ({
        playerId, name: t.name, team: t.team, total: t.total,
        avgSimilarity: Math.round((t.sims.reduce((s, x) => s + x, 0) / Math.max(1, this.results.length)) * 10) / 10,
        bestSimilarity: Math.max(0, ...t.sims),
        roundsWon: t.won, rank: 0, xpGained: 0,
      }))
      .sort((a, b) => b.total - a.total || b.bestSimilarity - a.bestSimilarity);
    standings.forEach((s, i) => (s.rank = i > 0 && standings[i - 1].total === s.total ? standings[i - 1].rank : i + 1));

    let teamTotals: Record<Team, number> | null = null;
    let winningTeam: FinalResult['winningTeam'] = null;
    if (this.eff.teams) {
      teamTotals = { A: 0, B: 0 };
      standings.forEach((s) => s.team && (teamTotals![s.team] += s.total));
      winningTeam = teamTotals.A === teamTotals.B ? 'tie' : teamTotals.A > teamTotals.B ? 'A' : 'B';
    }
    const activePlayers = standings.filter((s) => s.bestSimilarity > 0).length;
    const rated = activePlayers >= 2;
    const isWinner = (s: (typeof standings)[number]) =>
      this.eff.teams ? winningTeam === s.team : s.rank === 1 && s.total > 0;
    for (const s of standings) {
      const base = 15 + Math.round(s.avgSimilarity / 2) + s.roundsWon * 10 + (rated && isWinner(s) ? 75 : 0);
      s.xpGained = s.bestSimilarity > 0 ? (rated ? base : Math.round(base / 3)) : 0;
    }
    const all = this.results.flatMap((r) => r.entries.filter((e) => e.hex).map((e) => ({ ...e, round: r.round })));
    const best = all.sort((a, b) => b.similarity - a.similarity)[0];
    this.final = {
      matchId,
      standings,
      winnerId: standings[0] && standings[0].total > 0 ? standings[0].playerId : null,
      winningTeam,
      teamTotals,
      stats: {
        rounds: this.results.length,
        avgSimilarity: all.length ? Math.round((all.reduce((s, e) => s + e.similarity, 0) / all.length) * 10) / 10 : 0,
        bestRound: best ? { name: best.name, similarity: best.similarity, round: best.round } : null,
        totalDrops: Math.round(all.reduce((s, e) => s + (e.recipe ? totalDrops(e.recipe) : 0), 0) / UNITS_PER_DROP * 10) / 10,
      },
      rated,
    };
    this.phase = 'final';
    this.target = null;
    this.revealEndsAt = null;
    this.broadcast();

    // Rewards: exactly once per match id (also enforced by the store).
    if (this.rewarded.has(matchId)) return;
    this.rewarded.add(matchId);
    const record: MatchRecord = {
      id: matchId, roomCode: this.code, mode: this.settings.mode, difficulty: this.settings.difficulty,
      rounds: this.results.length, rated, playedAt: new Date().toISOString(),
      players: standings.map((s) => ({
        playerId: s.playerId, name: s.name, rank: s.rank, points: s.total, avgSimilarity: s.avgSimilarity,
        bestSimilarity: s.bestSimilarity, xpGained: s.xpGained, won: isWinner(s),
      })),
    };
    try {
      await this.mgr.store.recordMatch(record);
      for (const s of standings) {
        const prof = await this.mgr.store.getById(s.playerId);
        const p = this.players.get(s.playerId);
        if (prof && p) p.level = prof.level;
        if (prof) this.mgr.io.to(`player:${s.playerId}`).emit('profile:update', prof);
      }
      this.broadcast();
    } catch (e) {
      console.error('Failed to record match', e);
    }
  }
}

// ---------- validation ----------
export function validateSettings(input: Partial<RoomSettings>): RoomSettings {
  const s = { ...DEFAULT_SETTINGS, ...input };
  const int = (v: unknown, [lo, hi]: readonly [number, number], def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def;
  return {
    name: cleanName(String(s.name ?? ''), LIMITS.nameLength) || DEFAULT_SETTINGS.name,
    maxPlayers: int(s.maxPlayers, LIMITS.maxPlayers, DEFAULT_SETTINGS.maxPlayers),
    rounds: int(s.rounds, LIMITS.rounds, DEFAULT_SETTINGS.rounds),
    roundDuration: int(s.roundDuration, LIMITS.roundDuration, DEFAULT_SETTINGS.roundDuration),
    difficulty: ['easy', 'medium', 'hard'].includes(s.difficulty as string) ? s.difficulty : 'medium',
    mode: MODES.some((m) => m.id === s.mode) ? s.mode : 'classic',
    isPrivate: Boolean(s.isPrivate),
  };
}

// ---------- manager ----------
export class RoomManager {
  rooms = new Map<string, Room>();
  playerRoom = new Map<string, string>(); // playerId -> room code
  private bans = new Map<string, Set<string>>();

  constructor(public io: Server, public store: Store) {}

  banned(code: string) {
    if (!this.bans.has(code)) this.bans.set(code, new Set());
    return this.bans.get(code)!;
  }

  create(settings: Partial<RoomSettings>, hostId: string): Room {
    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();
    const room = new Room(code, validateSettings(settings), hostId, this);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string) {
    return this.rooms.get(String(code ?? '').toUpperCase().trim());
  }

  deleteRoom(code: string) {
    const r = this.rooms.get(code);
    r?.clearTimers();
    this.rooms.delete(code);
    this.bans.delete(code);
  }

  forgetPlayer(playerId: string, code: string) {
    if (this.playerRoom.get(playerId) === code) this.playerRoom.delete(playerId);
  }

  roomOf(playerId: string) {
    const code = this.playerRoom.get(playerId);
    return code ? this.rooms.get(code) : undefined;
  }

  publicRooms(): PublicRoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => !r.settings.isPrivate && r.players.size < r.settings.maxPlayers)
      .map((r) => r.summary())
      .sort((a, b) => (a.phase === 'lobby' ? 0 : 1) - (b.phase === 'lobby' ? 0 : 1) || b.players - a.players)
      .slice(0, 50);
  }

  /** Find an open public lobby, or create one. */
  quickPlayRoom(hostId: string): Room {
    const open = [...this.rooms.values()].find(
      (r) => !r.settings.isPrivate && r.phase === 'lobby' && r.players.size < r.settings.maxPlayers && !this.banned(r.code).has(hostId),
    );
    return open ?? this.create({ ...DEFAULT_SETTINGS, name: 'Public Clash', isPrivate: false }, hostId);
  }
}
