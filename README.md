# 🎨 Color Clash

A real-time multiplayer paint-mixing party game for the browser. Everyone gets the same target colour. You squeeze paint tubes into a palette, mix, and submit before the timer runs out. The server scores every submission by perceptual similarity (CIEDE2000), and the closest colour wins the round.

**Stack:** React 18 · TypeScript · Vite · Tailwind CSS · Framer Motion · Node.js · Express · Socket.IO · PostgreSQL/Supabase (or a zero-setup JSON file store for local play)

---

## Quick start (local)

Requires **Node 20+**.

```bash
npm install
npm run dev
```

- Client: http://localhost:5173 (Vite; it proxies `/api` and `/socket.io` to the server)
- Server: http://localhost:3001

Open the client in two browser windows (or one normal and one private window), create a room in one, and open the invite link in the other. You don't need a database: player profiles are saved to `server/data/db.json`.

To play with phones on the same Wi-Fi, open `http://<your-computer-LAN-IP>:5173` on the phone. The Vite server runs with `host: true`.

### Tests

```bash
npm test                 # colour maths + full multiplayer suite (spins up a real server + socket clients)
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/colorclash npm test -w server   # same suite against Postgres
npm run typecheck
```

The multiplayer suite runs 19 checks. It covers create/join, host-only actions, invalid and duplicate submissions, a forged-score attempt, early round end, reconnecting with a kept seat and score, XP granted exactly once, limited paint, mystery reveal, duos teams, kick and ban, host migration, public quick play, rate limiting and leaderboards.

---

## Production

### Fastest: Render Blueprint (free tier)

The repo includes `render.yaml`, which sets up a Node web service and a Postgres database.

1. Sign in at https://dashboard.render.com with GitHub.
2. Choose **New → Blueprint**, pick this repository, then click **Apply**.
3. Wait about 3–5 minutes for the build. Your game is live at `https://color-clash-xxxx.onrender.com`; share that link with friends.

CORS picks up the Render URL automatically (`RENDER_EXTERNAL_URL`), and every push to `main` redeploys. On the free plan the service sleeps after about 15 idle minutes, and the next visit takes about 30 s to wake it. Render's free Postgres expires after 30 days, so for a long-lived game point `DATABASE_URL` at a paid instance or at Supabase or Neon.

**Railway / Fly.io** use the `Dockerfile` as-is. Set `DATABASE_URL` (and `DATABASE_SSL=true` for external Postgres). The public URL is added to CORS automatically.

### Option A: one service (manual)

The server also serves the built client, so one Node process handles everything.

```bash
npm ci
npm run build            # builds client/dist
DATABASE_URL=postgres://… DATABASE_SSL=true CLIENT_ORIGIN=https://your.domain npm start
```

**Docker**

```bash
docker build -t color-clash .
docker run -p 3001:3001 -e DATABASE_URL=… -e DATABASE_SSL=true -e CLIENT_ORIGIN=https://your.domain color-clash
# or, with a bundled Postgres:
docker compose up --build      # → http://localhost:3001
```

**Render / Railway / Fly.io:** create a web service from this repo.
- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Environment: set `DATABASE_URL` (Supabase, Neon, Render Postgres…), set `DATABASE_SSL=true`, and set `CLIENT_ORIGIN` to the public URL.
- WebSockets must be enabled. They are on by default on these platforms.

The schema is in `server/db/schema.sql`. It is idempotent and runs automatically on boot when `DATABASE_URL` is set. On Supabase you can also paste it into the SQL editor.

### Option B: split client and server

Host `client/dist` on a static host (Vercel, Netlify, Cloudflare Pages) and build with `VITE_SERVER_URL=https://api.your.domain`. Add an SPA fallback rewrite of `/*` to `/index.html`. On the server, set `CLIENT_ORIGIN=https://your-static-site`.

### Scaling past one instance

Active rooms live in memory in `RoomManager` (`server/src/rooms.ts`), which is the right choice for one instance. For several instances, use sticky sessions and the `@socket.io/redis-adapter`, and pin each room to one node. A simple way to do that is to encode a node id in the room code. A single small instance comfortably handles hundreds of concurrent rooms.

---

## Environment variables

See `.env.example`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP + WebSocket port |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed browser origin(s), comma-separated |
| `DATABASE_URL` | empty → JSON file store | Postgres / Supabase connection string |
| `DATABASE_SSL` | `false` | `true` for hosted Postgres that requires TLS |
| `DATA_FILE` | `server/data/db.json` | File store location when no database is set |
| `VITE_SERVER_URL` | same origin | Build-time API/socket URL for a split deploy |

---

## How it works

### Project layout

```
shared/src/        Pure TypeScript used by BOTH client and server
  color.ts         sRGB ↔ linear ↔ XYZ(D65) ↔ CIE Lab/LCh, HSL, HSV, CMYK, CIEDE2000
  mixing.ts        Kubelka–Munk pigment model, paints, recipe validation
  scoring.ts       ΔE → similarity curve, round points, XP/levels
  catalog.ts       Original 260-swatch reference catalog + search
  game.ts          Modes, settings, wire types, target generator
server/src/
  index.ts         Express REST + Socket.IO wiring, auth, rate limits
  rooms.ts         Authoritative room / round / scoring / rewards engine
  validate.ts      Input sanitising, token-bucket rate limiter
  store/           FileStore (dev) and PgStore (Postgres/Supabase)
server/db/schema.sql
client/src/
  pages/           Home, Room (lobby → game → reveal → final), Practice, Lab, Leaderboard, Profile
  components/      PaintMixer, HueWheel, SettingsForm, colour diff, UI kit
  lib/             session (socket + profile context), useMixer (undo/redo), api, synthesised SFX
```

### Paint mixing (Kubelka–Munk)

Each tube is a pigment with a reflectance spectrum, sampled every 20 nm from 380 to 720 nm, plus a tinting strength. A mix converts each spectrum to an absorption/scatter ratio, `K/S = (1−R)² / 2R`, averages the ratios weighted by drops × strength, and converts back with `R = 1 + K/S − √((K/S)² + 2·K/S)`. The result is integrated against the CIE 1931 observer under D65 and converted to sRGB. This produces subtractive results that an RGB average can't:

| Mix | Result |
|---|---|
| Yellow + Blue | green `#00906A` |
| Red + Yellow | orange `#F26235` |
| Red + Blue | muted purple `#514864` |
| White + Black | grey `#696969` (black is a strong tinter) |
| Yellow + Blue + White ×2 | light green `#1CA580` |

Mixing is deterministic. The same recipe gives the same hex on every device, which lets the server re-mix submissions itself.

### The mixing palette

Players mix on a real wet-paint simulation (`client/src/lib/paintSim.ts`) instead of pressing "+1 drop" buttons:

- **Squeeze 🧴:** pick a tube, then press and hold on the palette. Paint flows faster the longer you hold, and heavy paint slumps outward into a dollop.
- **Palette knife 🔪:** drag to stir. The blade picks paint up, carries it along the stroke, lays it down and folds it together. Unmixed paint shows real streaks, coloured with the same Kubelka–Munk model used for scoring.
- **Scrape 🧽:** wipe excess paint off the palette.
- **Undo, redo and wipe.** Keyboard: `1`–`8` tubes · `K` knife · `S` scrape.

A meter shows how evenly the paint is mixed. **Submit unlocks only once it reaches 80%**, so you have to actually stir. The palette is a 120×80 grid with 8 pigment amounts per cell; it renders in well under 1 ms and is unit-tested for conservation of every pigment (`client/test/paintSim.test.ts`).

Amounts are measured in **units** (20 units = 1 drop), and the client submits the integer total of every pigment on the palette. The server checks the amounts (≤ 1200 units per paint, ≤ 4000 total, and the Limited Paint cap × 20), mixes them itself and scores the result. Results show each recipe as percentages ("Yellow 43%").

### Scoring

The server converts both colours to CIE Lab, computes **CIEDE2000 ΔE** (verified against the Sharma et al. reference pairs in `shared/test/color.test.ts`), and maps it with `similarity = 100 / (1 + (ΔE/13.5)^1.25)`:

| ΔE₀₀ | Similarity |
|---|---|
| 0.17 (`#FF5733` vs `#FF5632`) | 99.6% |
| 1 | 96.3% |
| 2.3 (just noticeable) | 90.1% |
| 5 | 77.6% |
| 10 | 59.3% |
| 79 (`#FF5733` vs `#00FF00`) | 9.9% |

Round points are `similarity × 10`, up to 1000. Speed Mixing adds a time bonus of up to +200, scaled by accuracy. Exact ties share a rank.

### Server authority and anti-cheat

- The client sends only a **recipe** (paint id → integer units, 20 units = 1 drop). The server validates it: known paints only, integers from 0 to 1200, a total between 1 and 4000, and the Limited Paint cap. The server mixes the colour itself and computes ΔE, points and winners. Any colour, score or similarity fields a client sends are ignored.
- The target is generated on the server from a hidden recipe, so every target can be reached exactly with the tubes. It is never sent during the countdown, or before the half-time reveal in Mystery mode.
- One submission per player per round, accepted only while the round is open (with a 600 ms latency grace).
- Room membership is checked on every action, and host-only actions are enforced on the server. Kicked players are banned from rejoining that room.
- XP, wins and losses are granted once per match id. This is enforced twice: by an in-memory set, and by the store (the match table's primary key, `ON CONFLICT DO NOTHING`, in the same transaction that grants rewards).
- Rate limits: a token bucket per socket and event, a separate submit bucket, `express-rate-limit` on REST, and a stricter limit on guest creation.
- The timer is synced with server timestamps. Clients measure their clock offset (`time:sync` with RTT/2) and render deadlines from `roundEndsAt`. The server alone decides when a round ends.
- Disconnects: a player keeps their seat for 30 s in the lobby and 120 s in a match. Reconnecting with the same session token restores the seat and score, and the server tells the client which room to rejoin. If the host leaves, the host role migrates. A round ends early when every connected player has submitted.

### Identity

Guests choose a name. The server issues a random 256-bit session token, stores only its SHA-256 hash, and the browser keeps the token in `localStorage`. There's no password to leak. If you add real accounts later (Supabase Auth, OAuth), map their user id onto `players.id` and keep the rest of the code as it is.

### Game modes

| Mode | Rules |
|---|---|
| 🎨 Classic | Rounds and timer as configured |
| ⚡ Speed Mixing | Rounds last at most 25 s; early, accurate submissions earn a bonus |
| 🏆 Best of 5 | Five rounds, highest total wins |
| 💧 Limited Paint | Total drop cap: 20 / 14 / 10 (easy / medium / hard), enforced by the server |
| 🕵️ Mystery Color | You start with hue, lightness and saturation hints; the swatch appears at half time |
| 🤝 Duos | Teams A and B (auto-balanced, players can switch); team points are summed |
| Practice | Solo page, no timer, instant similarity checks, reveal-the-recipe hint |

### Colour catalog

`shared/src/catalog.ts` generates an **original** 260-swatch "Color Clash Reference" catalog. It samples CIE LCh per hue family and gamut-maps each swatch into sRGB. Codes look like `CCR 07-5610`. The catalog contains no proprietary Pantone® data and claims no compatibility with Pantone.

### Keyboard

`1`–`8` pick a tube · `K` palette knife · `S` scraper · `Ctrl/Cmd+Z` undo · `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` redo · `Enter` submit.

---

## REST and socket reference

REST endpoints (send `Authorization: Bearer <token>` where needed): `POST /api/guest {name}` · `GET/PATCH /api/me` · `GET /api/me/history` · `GET /api/leaderboard?by=xp|wins|best` · `GET /api/rooms` · `GET /api/health`

Socket events (client → server, all acknowledged with `{ok, …}` or `{ok:false, error}`):
`room:create {settings}` · `room:join {code}` · `room:quickplay` · `room:leave` · `room:settings {settings}` · `room:team {team}` · `room:kick {playerId}` · `match:start` · `match:lobby` · `round:next` · `round:submit {recipe}` · `time:sync`

Server → client: `room:state` (full authoritative snapshot) · `session:room {code}` · `room:kicked` · `profile:update`

## Ideas for next steps

Real accounts (Supabase Auth), spectators, a public matchmaking queue, a per-round replay of each player's mixing steps, a daily seeded challenge, and a Redis adapter for horizontal scale.
