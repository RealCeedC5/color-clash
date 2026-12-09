// End-to-end multiplayer test: boots the real server and drives it with
// real Socket.IO clients. Run: npm test -w server
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io, Socket } from 'socket.io-client';
import type { RoomState } from '../../shared/src/index';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3999;
const URL = `http://localhost:${PORT}`;
const dataFile = path.join(os.tmpdir(), `cc-test-${Date.now()}.json`);

const srv = spawn(process.execPath, ['--import', 'tsx', path.join(here, '../src/index.ts')], {
  env: { ...process.env, PORT: String(PORT), DATA_FILE: dataFile, DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise<void>((res) => srv.stdout!.on('data', (d) => String(d).includes('server on') && res()));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function guest(name: string) {
  const r = await fetch(`${URL}/api/guest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
  return (await r.json()) as { token: string; profile: { id: string } };
}

class Client {
  socket!: Socket;
  state: RoomState | null = null;
  sessionRoom: string | null = null;
  constructor(public token: string, public id: string) {}
  async connect() {
    this.socket = io(URL, { auth: { token: this.token }, transports: ['websocket'], forceNew: true });
    this.socket.on('room:state', (s: RoomState) => (this.state = s));
    this.socket.on('session:room', ({ code }) => (this.sessionRoom = code));
    await new Promise<void>((res, rej) => {
      this.socket.on('connect', () => res());
      this.socket.on('connect_error', rej);
    });
    return this;
  }
  emit<T = any>(ev: string, args: object = {}): Promise<T & { ok: boolean; error?: string }> {
    return new Promise((res) => this.socket.emit(ev, args, res));
  }
  async waitFor(pred: (s: RoomState) => boolean, ms = 20000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (this.state && pred(this.state)) return this.state;
      await sleep(50);
    }
    throw new Error('timeout; phase=' + this.state?.phase);
  }
}

let passed = 0;
const ok = (label: string) => {
  console.log(`  ✓ ${label}`);
  passed++;
};

try {
  // unauthenticated sockets are refused
  const bad = io(URL, { auth: { token: 'x'.repeat(64) }, transports: ['websocket'], forceNew: true });
  const err = await new Promise<Error>((res) => bad.on('connect_error', res));
  assert.equal(err.message, 'unauthorized');
  bad.close();
  ok('rejects unknown session tokens');

  const [ga, gb, gc] = await Promise.all([guest('Ada'), guest('Bao'), guest('Cleo')]);
  const A = await new Client(ga.token, ga.profile.id).connect();
  const B = await new Client(gb.token, gb.profile.id).connect();
  const C = await new Client(gc.token, gc.profile.id).connect();

  const created = await A.emit<{ code: string }>('room:create', { settings: { name: 'Test <b>Room</b>', rounds: 2, roundDuration: 15, maxPlayers: 3, mode: 'classic' } });
  assert.ok(created.ok);
  const code = created.code;
  assert.equal((await B.emit('room:join', { code: code.toLowerCase() })).ok, true);
  assert.equal((await C.emit('room:join', { code })).ok, true);
  await A.waitFor((s) => s.players.length === 3);
  assert.equal(A.state!.settings.name, 'Test bRoom/b', 'room name sanitised');
  ok('create + join by code (case-insensitive), names sanitised');

  const D = await new Client((await guest('Dev')).token, '').connect();
  assert.equal((await D.emit('room:join', { code })).error, 'Room is full');
  assert.equal((await D.emit('room:join', { code: 'ZZZZZ' })).error, 'Room not found — check the code');
  ok('max players enforced, unknown codes rejected');

  assert.equal((await B.emit('match:start')).error, 'Only the host can do that');
  assert.equal((await B.emit('room:settings', { settings: { rounds: 9 } })).ok, false);
  ok('non-host cannot start or change settings');

  assert.ok((await A.emit('match:start')).ok);
  const cd = await B.waitFor((s) => s.phase === 'countdown');
  assert.equal(cd.target, null, 'target hidden during countdown');
  assert.equal((await B.emit('round:submit', { recipe: { red: 1 } })).error, 'No round in progress');
  const play = await B.waitFor((s) => s.phase === 'playing');
  assert.ok(play.target && /^#[0-9A-F]{6}$/.test(play.target));
  assert.ok(play.roundEndsAt! - play.serverNow > 13000);
  ok('countdown → playing, target + synced deadline delivered');

  const invalid = [{ red: -2 }, { red: 2.5 }, { plutonium: 3 }, {}, { red: 1201 }, 'red', null, { red: 1e9 }];
  for (const recipe of invalid) assert.equal((await B.emit('round:submit', { recipe })).ok, false, JSON.stringify(recipe));
  ok('invalid paint quantities rejected');

  // A cheats by claiming a score/hex — server ignores everything but the recipe
  const fake = await A.emit<{ hex: string }>('round:submit', { recipe: { white: 1, black: 1 }, hex: play.target, similarity: 100 });
  assert.ok(fake.ok);
  assert.notEqual(fake.hex, play.target);
  assert.equal((await A.emit('round:submit', { recipe: { red: 1 } })).error, 'Already submitted');
  ok('server mixes the recipe itself; double submit refused');

  await B.emit('round:submit', { recipe: { yellow: 1, blue: 1 } });
  const before = await C.waitFor((s) => s.players.filter((p) => p.submitted).length === 2);
  assert.equal(before.phase, 'playing');
  // C submits the exact hidden recipe? C doesn't know it — submits something
  await C.emit('round:submit', { recipe: { red: 2, white: 3 } });
  const reveal = await A.waitFor((s) => s.phase === 'reveal');
  const r1 = reveal.results[0];
  assert.equal(r1.entries.length, 3);
  assert.ok(r1.entries.every((e) => e.deltaE !== null && e.similarity >= 0 && e.similarity <= 100));
  assert.deepEqual([...r1.entries].sort((x, y) => y.points - x.points).map((e) => e.playerId), r1.entries.map((e) => e.playerId));
  assert.ok(Object.keys(r1.targetRecipe).length > 0);
  ok(`round ends early once everyone submits; ranked results (winner ${r1.entries[0].name} ${r1.entries[0].similarity}%)`);

  assert.equal((await B.emit('round:next')).ok, false);
  await A.emit('round:next');
  await A.waitFor((s) => s.phase === 'playing' && s.round === 2);
  ok('host can skip the reveal to the next round');

  // reconnect: B drops mid-round and comes back with the same token
  const bScore = A.state!.players.find((p) => p.id === B.id)!.score;
  B.socket.close();
  await A.waitFor((s) => s.players.find((p) => p.id === B.id)!.connected === false);
  const B2 = await new Client(gb.token, gb.profile.id).connect();
  await sleep(200);
  assert.equal(B2.sessionRoom, code, 'server tells reconnecting player their room');
  assert.ok((await B2.emit('room:join', { code })).ok);
  const back = await A.waitFor((s) => s.players.find((p) => p.id === B.id)!.connected === true);
  assert.equal(back.players.length, 3);
  assert.equal(back.players.find((p) => p.id === B.id)!.score, bScore);
  ok('disconnect keeps the seat; reconnect restores score');

  // perfect submission: use the target recipe revealed for round 2 afterwards — here just submit for all
  await A.emit('round:submit', { recipe: { cyan: 1, yellow: 1 } });
  await B2.emit('round:submit', { recipe: { magenta: 1, white: 2 } });
  await C.emit('round:submit', { recipe: { blue: 1, white: 1 } });
  await A.waitFor((s) => s.phase === 'reveal' && s.round === 2);
  await A.emit('round:next');
  const fin = await A.waitFor((s) => s.phase === 'final' && !!s.final);
  assert.equal(fin.final!.standings.length, 3);
  assert.equal(fin.final!.rated, true);
  assert.ok(fin.final!.standings[0].xpGained > fin.final!.standings[2].xpGained);
  await sleep(500);
  const me = await (await fetch(`${URL}/api/me`, { headers: { authorization: `Bearer ${ga.token}` } })).json();
  const xpA = fin.final!.standings.find((s) => s.playerId === A.id)!.xpGained;
  assert.equal(me.profile.xp, xpA);
  assert.equal(me.profile.matches, 1);
  const hist = await (await fetch(`${URL}/api/me/history`, { headers: { authorization: `Bearer ${ga.token}` } })).json();
  assert.equal(hist.history.length, 1);
  ok(`final standings, XP persisted once (Ada +${xpA} XP), match history recorded`);

  // play again creates a new match id; return to lobby
  assert.ok((await A.emit('match:lobby')).ok);
  await A.waitFor((s) => s.phase === 'lobby');
  ok('return to lobby');

  // limited paint
  assert.ok((await A.emit('room:settings', { settings: { mode: 'limited', difficulty: 'hard', rounds: 1 } })).ok);
  await A.emit('match:start');
  const lim = await C.waitFor((s) => s.phase === 'playing');
  assert.equal(lim.paintLimit, 10);
  assert.equal((await C.emit('round:submit', { recipe: { white: 160, red: 60 } })).ok, false);
  assert.ok((await C.emit('round:submit', { recipe: { white: 117, red: 83 } })).ok);
  ok('limited paint enforced server-side (10 drops = 200 units on hard)');
  await A.emit('round:submit', { recipe: { red: 1 } });
  await B2.emit('round:submit', { recipe: { red: 1 } });
  await A.waitFor((s) => s.phase === 'reveal');
  await A.emit('round:next');
  await A.waitFor((s) => s.phase === 'final');

  // mystery
  await A.emit('room:settings', { settings: { mode: 'mystery', roundDuration: 15 } });
  await A.emit('match:start');
  const mys = await C.waitFor((s) => s.phase === 'playing');
  assert.equal(mys.target, null);
  assert.ok(mys.mystery && mys.mystery.hue && mys.mystery.revealAt > mys.serverNow);
  const shown = await C.waitFor((s) => s.target !== null, 12000);
  assert.equal(shown.phase, 'playing');
  ok(`mystery hides the swatch, gives hints (${mys.mystery!.lightness} ${mys.mystery!.chroma} ${mys.mystery!.hue}), reveals at half time`);
  await A.emit('match:lobby');

  // duos
  await A.emit('room:settings', { settings: { mode: 'duos' } });
  const duo = await A.waitFor((s) => s.settings.mode === 'duos' && s.players.every((p) => p.team));
  assert.ok(duo.players.some((p) => p.team === 'A') && duo.players.some((p) => p.team === 'B'));
  assert.ok((await B2.emit('room:team', { team: 'A' })).ok);
  ok('duos auto-assigns teams; players can switch');

  // kick + host migration
  assert.ok((await A.emit('room:kick', { playerId: C.id })).ok);
  await A.waitFor((s) => s.players.length === 2);
  assert.equal((await C.emit('room:join', { code })).error, 'You were removed from this room');
  await A.emit('room:leave');
  const mig = await B2.waitFor((s) => s.players.length === 1);
  assert.equal(mig.hostId, B.id);
  ok('kick blocks rejoin; host migrates when host leaves');

  // public rooms + quick play
  const E = await new Client((await guest('Eve')).token, '').connect();
  const qp = await E.emit<{ code: string }>('room:quickplay');
  assert.ok(qp.ok);
  const list = await (await fetch(`${URL}/api/rooms`)).json();
  assert.ok(list.rooms.some((r: any) => r.code === qp.code));
  assert.ok(!list.rooms.some((r: any) => r.code === code), 'private room not listed');
  ok('quick play joins/creates a public lobby; private rooms stay unlisted');

  // rate limit
  let limited = 0;
  for (let i = 0; i < 40; i++) if ((await E.emit('time:sync')).error === 'Slow down a little') limited++;
  assert.ok(limited > 0);
  ok('per-socket rate limiting');

  // leaderboard
  const lb = await (await fetch(`${URL}/api/leaderboard?by=xp`)).json();
  assert.ok(lb.rows.length >= 3);
  ok('leaderboard');

  console.log(`\nAll ${passed} multiplayer checks passed.`);
  [A, B2, C, D, E].forEach((c) => c.socket.close());
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  srv.kill();
  setTimeout(() => process.exit(), 100);
}
