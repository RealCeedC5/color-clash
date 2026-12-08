import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { Server, Socket } from 'socket.io';
import type { Ack, RoomSettings, Team } from '../../shared/src/index';
import { RoomManager, GameError } from './rooms';
import { FileStore } from './store/fileStore';
import { PgStore } from './store/pgStore';
import type { Store, Profile, LeaderboardBy } from './store/types';
import { cleanName, validateProfilePatch, RateLimiter } from './validate';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3001);
// Allowed browser origins. Hosting platforms' public URLs are added automatically.
const ORIGINS = [
  ...(process.env.CLIENT_ORIGIN ?? 'http://localhost:5173').split(','),
  process.env.RENDER_EXTERNAL_URL, // Render
  process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`, // Railway
  process.env.FLY_APP_NAME && `https://${process.env.FLY_APP_NAME}.fly.dev`, // Fly.io
]
  .filter((s): s is string => !!s)
  .map((s) => s.trim().replace(/\/$/, ''));
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

const store: Store = process.env.DATABASE_URL
  ? new PgStore(process.env.DATABASE_URL, process.env.DATABASE_SSL === 'true')
  : new FileStore(path.resolve(process.env.DATA_FILE ?? path.join(here, '../data/db.json')));

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: ORIGINS, credentials: false }));
app.use(express.json({ limit: '64kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: ORIGINS }, maxHttpBufferSize: 32_000, pingInterval: 10_000, pingTimeout: 8_000 });
const rooms = new RoomManager(io, store);

// ---------- REST ----------
async function auth(req: express.Request): Promise<Profile | null> {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return null;
  return store.getByTokenHash(hashToken(h.slice(7)));
}

const guestLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
app.post('/api/guest', guestLimiter, async (req, res) => {
  const name = cleanName(String(req.body?.name ?? ''));
  if (name.length < 2) return res.status(400).json({ error: 'Name must be 2–18 characters' });
  const token = randomBytes(32).toString('hex');
  const profile = await store.createGuest(name, hashToken(token));
  res.json({ token, profile });
});

app.get('/api/me', async (req, res) => {
  const me = await auth(req);
  if (!me) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ profile: me });
});

app.patch('/api/me', async (req, res) => {
  const me = await auth(req);
  if (!me) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const patch = validateProfilePatch(req.body);
    const profile = await store.updateProfile(me.id, patch);
    // keep the in-room display name in sync
    if (patch.name) {
      const room = rooms.roomOf(me.id);
      const p = room?.players.get(me.id);
      if (room && p) {
        p.name = patch.name;
        room.broadcast();
      }
    }
    res.json({ profile });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.get('/api/me/history', async (req, res) => {
  const me = await auth(req);
  if (!me) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ history: await store.history(me.id, 30) });
});

app.get('/api/leaderboard', async (req, res) => {
  const by = (['xp', 'wins', 'best'].includes(String(req.query.by)) ? req.query.by : 'xp') as LeaderboardBy;
  res.json({ rows: await store.leaderboard(by, 50) });
});

app.get('/api/rooms', (_req, res) => res.json({ rooms: rooms.publicRooms() }));
app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.rooms.size, store: process.env.DATABASE_URL ? 'postgres' : 'file' }));

// Serve the built client in production (single-service deploy).
const dist = path.resolve(here, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- Socket.IO ----------
io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string' || token.length !== 64) return next(new Error('unauthorized'));
  const profile = await store.getByTokenHash(hashToken(token));
  if (!profile) return next(new Error('unauthorized'));
  socket.data.playerId = profile.id;
  next();
});

const limiter = new RateLimiter(20, 8); // general actions
const submitLimiter = new RateLimiter(10, 1);

type Handler<A, R> = (socket: Socket, args: A) => Promise<R> | R;
function on<A = any, R extends object = {}>(socket: Socket, event: string, fn: Handler<A, R>, rl = limiter) {
  socket.on(event, async (args: A, ack?: Ack<R>) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!rl.take(`${socket.id}:${event}`)) return reply({ ok: false, error: 'Slow down a little' });
    try {
      const out = await fn(socket, args ?? ({} as A));
      reply({ ok: true, ...(out as R) });
    } catch (e) {
      if (!(e instanceof GameError)) console.error(event, e);
      reply({ ok: false, error: e instanceof GameError ? e.message : 'Something went wrong' });
    }
  });
}

async function joinRoom(socket: Socket, code: string) {
  const pid: string = socket.data.playerId;
  const room = rooms.get(code);
  if (!room) throw new GameError('Room not found — check the code');
  if (rooms.banned(room.code).has(pid)) throw new GameError('You were removed from this room');
  // one room per player
  const prev = rooms.roomOf(pid);
  if (prev && prev !== room) {
    prev.removePlayer(pid);
    rooms.forgetPlayer(pid, prev.code);
  }
  const profile = await store.getById(pid);
  if (!profile) throw new GameError('Profile missing');
  room.addPlayer({ id: pid, name: profile.name, level: profile.level }, socket.id);
  rooms.playerRoom.set(pid, room.code);
  socket.data.roomCode = room.code;
  await socket.join(room.channel);
  room.broadcast();
  return room;
}

function myRoom(socket: Socket) {
  const room = rooms.roomOf(socket.data.playerId);
  if (!room || !room.players.has(socket.data.playerId)) throw new GameError('You are not in a room');
  return room;
}

io.on('connection', (socket) => {
  const pid: string = socket.data.playerId;
  socket.join(`player:${pid}`);

  // Let a reconnecting player know which room they still hold a seat in.
  const held = rooms.roomOf(pid);
  if (held?.players.has(pid)) socket.emit('session:room', { code: held.code });

  on<{ settings?: Partial<RoomSettings> }, { code: string }>(socket, 'room:create', async (s, { settings }) => {
    const room = rooms.create(settings ?? {}, pid);
    await joinRoom(s, room.code);
    return { code: room.code };
  });

  on<{ code: string }, { code: string }>(socket, 'room:join', async (s, { code }) => {
    const room = await joinRoom(s, String(code ?? ''));
    return { code: room.code };
  });

  on<{}, { code: string }>(socket, 'room:quickplay', async (s) => {
    const room = rooms.quickPlayRoom(pid);
    await joinRoom(s, room.code);
    return { code: room.code };
  });

  on(socket, 'room:leave', (s) => {
    const room = rooms.roomOf(pid);
    if (room) {
      s.leave(room.channel);
      rooms.forgetPlayer(pid, room.code);
      room.removePlayer(pid);
    }
    return {};
  });

  on<{ settings: Partial<RoomSettings> }>(socket, 'room:settings', (s, { settings }) => {
    myRoom(s).updateSettings(pid, settings ?? {});
    return {};
  });

  on<{ team: Team }>(socket, 'room:team', (s, { team }) => {
    if (team !== 'A' && team !== 'B') throw new GameError('Invalid team');
    myRoom(s).setTeam(pid, team);
    return {};
  });

  on<{ playerId: string }>(socket, 'room:kick', (s, { playerId }) => {
    myRoom(s).kick(pid, String(playerId));
    return {};
  });

  on(socket, 'match:start', (s) => {
    myRoom(s).startMatch(pid);
    return {};
  });

  on(socket, 'match:lobby', (s) => {
    myRoom(s).returnToLobby(pid);
    return {};
  });

  on(socket, 'round:next', (s) => {
    myRoom(s).skipReveal(pid);
    return {};
  });

  on<{ recipe: unknown }, { hex: string }>(socket, 'round:submit', (s, { recipe }) => myRoom(s).submit(pid, recipe), submitLimiter);

  on(socket, 'time:sync', () => ({ serverNow: Date.now() }));

  socket.on('disconnect', () => {
    const room = rooms.roomOf(pid);
    room?.socketGone(pid, socket.id);
  });
});

await store.init();
server.listen(PORT, () => {
  console.log(`🎨 Color Clash server on http://localhost:${PORT} (store: ${process.env.DATABASE_URL ? 'postgres' : 'file'})`);
});

export { app, server, io, rooms };
