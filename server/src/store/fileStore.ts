// Zero-setup persistence for local development: a JSON file on disk.
// Use DATABASE_URL (Postgres/Supabase) in production.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { levelFromXp } from '../../../shared/src/index';
import {
  Store, Profile, MatchRecord, HistoryEntry, LeaderboardBy, LeaderboardRow, ProfilePatch, DEFAULT_PLAYER_SETTINGS,
} from './types';

interface Data {
  players: Record<string, Profile & { tokenHash: string }>;
  matches: MatchRecord[];
}

export class FileStore implements Store {
  private data: Data = { players: {}, matches: [] };
  private byToken = new Map<string, string>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(private file: string) {}

  async init() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (fs.existsSync(this.file)) {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const p of Object.values(this.data.players)) this.byToken.set(p.tokenHash, p.id);
    }
  }

  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    }, 250);
  }

  private pub(p: Profile & { tokenHash: string }): Profile {
    const { tokenHash, ...rest } = p;
    void tokenHash;
    return structuredClone(rest);
  }

  async createGuest(name: string, tokenHash: string) {
    const p = {
      id: randomUUID(), name, xp: 0, level: 1, wins: 0, losses: 0, matches: 0, bestSimilarity: 0,
      favorites: [], palettes: [], settings: { ...DEFAULT_PLAYER_SETTINGS }, createdAt: new Date().toISOString(), tokenHash,
    };
    this.data.players[p.id] = p;
    this.byToken.set(tokenHash, p.id);
    this.save();
    return this.pub(p);
  }

  async getByTokenHash(h: string) {
    const id = this.byToken.get(h);
    return id ? this.pub(this.data.players[id]) : null;
  }

  async getById(id: string) {
    const p = this.data.players[id];
    return p ? this.pub(p) : null;
  }

  async updateProfile(id: string, patch: ProfilePatch) {
    const p = this.data.players[id];
    if (!p) return null;
    Object.assign(p, patch);
    this.save();
    return this.pub(p);
  }

  async recordMatch(m: MatchRecord) {
    if (this.data.matches.some((x) => x.id === m.id)) return false;
    this.data.matches.push(m);
    if (this.data.matches.length > 5000) this.data.matches.splice(0, this.data.matches.length - 5000);
    for (const mp of m.players) {
      const p = this.data.players[mp.playerId];
      if (!p) continue;
      p.xp += mp.xpGained;
      p.level = levelFromXp(p.xp);
      p.matches += 1;
      if (m.rated) {
        if (mp.won) p.wins += 1;
        else p.losses += 1;
      }
      p.bestSimilarity = Math.max(p.bestSimilarity, mp.bestSimilarity);
    }
    this.save();
    return true;
  }

  async history(playerId: string, limit: number): Promise<HistoryEntry[]> {
    const out: HistoryEntry[] = [];
    for (let i = this.data.matches.length - 1; i >= 0 && out.length < limit; i--) {
      const m = this.data.matches[i];
      const me = m.players.find((p) => p.playerId === playerId);
      if (!me) continue;
      out.push({
        matchId: m.id, mode: m.mode, playedAt: m.playedAt, rank: me.rank, players: m.players.length,
        points: me.points, avgSimilarity: me.avgSimilarity, bestSimilarity: me.bestSimilarity, won: me.won,
      });
    }
    return out;
  }

  async leaderboard(by: LeaderboardBy, limit: number): Promise<LeaderboardRow[]> {
    const key = by === 'xp' ? 'xp' : by === 'wins' ? 'wins' : 'bestSimilarity';
    return Object.values(this.data.players)
      .filter((p) => p.matches > 0)
      .sort((a, b) => b[key] - a[key] || b.xp - a.xp)
      .slice(0, limit)
      .map((p) => ({ id: p.id, name: p.name, level: p.level, xp: p.xp, wins: p.wins, matches: p.matches, bestSimilarity: p.bestSimilarity }));
  }
}
