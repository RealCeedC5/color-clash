// PostgreSQL / Supabase persistence. Enabled when DATABASE_URL is set.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { levelFromXp } from '../../../shared/src/index';
import {
  Store, Profile, MatchRecord, HistoryEntry, LeaderboardBy, LeaderboardRow, ProfilePatch,
} from './types';

const here = path.dirname(fileURLToPath(import.meta.url));

const rowToProfile = (r: any): Profile => ({
  id: r.id, name: r.name, xp: r.xp, level: r.level, wins: r.wins, losses: r.losses, matches: r.matches,
  bestSimilarity: Number(r.best_similarity), favorites: r.favorites, palettes: r.palettes, settings: r.settings,
  createdAt: new Date(r.created_at).toISOString(),
});

export class PgStore implements Store {
  private pool: pg.Pool;
  constructor(url: string, ssl: boolean) {
    this.pool = new pg.Pool({ connectionString: url, ssl: ssl ? { rejectUnauthorized: false } : undefined, max: 10 });
  }

  async init() {
    const sql = fs.readFileSync(path.resolve(here, '../../db/schema.sql'), 'utf8');
    await this.pool.query(sql);
  }

  async createGuest(name: string, tokenHash: string) {
    const { rows } = await this.pool.query(
      'INSERT INTO players (id, token_hash, name) VALUES ($1, $2, $3) RETURNING *',
      [randomUUID(), tokenHash, name],
    );
    return rowToProfile(rows[0]);
  }

  async getByTokenHash(h: string) {
    const { rows } = await this.pool.query('SELECT * FROM players WHERE token_hash = $1', [h]);
    return rows[0] ? rowToProfile(rows[0]) : null;
  }

  async getById(id: string) {
    const { rows } = await this.pool.query('SELECT * FROM players WHERE id = $1', [id]);
    return rows[0] ? rowToProfile(rows[0]) : null;
  }

  async updateProfile(id: string, patch: ProfilePatch) {
    const sets: string[] = [];
    const vals: unknown[] = [];
    const add = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (patch.name !== undefined) add('name', patch.name);
    if (patch.favorites !== undefined) add('favorites', JSON.stringify(patch.favorites));
    if (patch.palettes !== undefined) add('palettes', JSON.stringify(patch.palettes));
    if (patch.settings !== undefined) add('settings', JSON.stringify(patch.settings));
    if (!sets.length) return this.getById(id);
    vals.push(id);
    const { rows } = await this.pool.query(`UPDATE players SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    return rows[0] ? rowToProfile(rows[0]) : null;
  }

  async recordMatch(m: MatchRecord) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const ins = await client.query(
        `INSERT INTO matches (id, room_code, mode, difficulty, rounds, rated, played_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [m.id, m.roomCode, m.mode, m.difficulty, m.rounds, m.rated, m.playedAt],
      );
      if (ins.rowCount === 0) {
        await client.query('ROLLBACK');
        return false; // already rewarded
      }
      for (const p of m.players) {
        await client.query(
          `INSERT INTO match_players (match_id, player_id, name, rank, points, avg_similarity, best_similarity, xp_gained, won)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [m.id, p.playerId, p.name, p.rank, p.points, p.avgSimilarity, p.bestSimilarity, p.xpGained, p.won],
        );
        const { rows } = await client.query(
          `UPDATE players SET xp = xp + $2, matches = matches + 1,
             wins = wins + $3, losses = losses + $4,
             best_similarity = GREATEST(best_similarity, $5)
           WHERE id = $1 RETURNING xp`,
          [p.playerId, p.xpGained, m.rated && p.won ? 1 : 0, m.rated && !p.won ? 1 : 0, p.bestSimilarity],
        );
        if (rows[0]) await client.query('UPDATE players SET level = $2 WHERE id = $1', [p.playerId, levelFromXp(rows[0].xp)]);
      }
      await client.query('COMMIT');
      return true;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async history(playerId: string, limit: number): Promise<HistoryEntry[]> {
    const { rows } = await this.pool.query(
      `SELECT m.id, m.mode, m.played_at, mp.rank, mp.points, mp.avg_similarity, mp.best_similarity, mp.won,
              (SELECT count(*) FROM match_players x WHERE x.match_id = m.id) AS players
       FROM match_players mp JOIN matches m ON m.id = mp.match_id
       WHERE mp.player_id = $1 ORDER BY m.played_at DESC LIMIT $2`,
      [playerId, limit],
    );
    return rows.map((r) => ({
      matchId: r.id, mode: r.mode, playedAt: new Date(r.played_at).toISOString(), rank: r.rank, players: Number(r.players),
      points: r.points, avgSimilarity: Number(r.avg_similarity), bestSimilarity: Number(r.best_similarity), won: r.won,
    }));
  }

  async leaderboard(by: LeaderboardBy, limit: number): Promise<LeaderboardRow[]> {
    const col = by === 'xp' ? 'xp' : by === 'wins' ? 'wins' : 'best_similarity';
    const { rows } = await this.pool.query(
      `SELECT id, name, level, xp, wins, matches, best_similarity FROM players
       WHERE matches > 0 ORDER BY ${col} DESC, xp DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, level: r.level, xp: r.xp, wins: r.wins, matches: r.matches, bestSimilarity: Number(r.best_similarity) }));
  }
}
