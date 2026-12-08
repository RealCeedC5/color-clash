export interface Palette {
  id: string;
  name: string;
  colors: string[];
}

export interface PlayerSettings {
  sound: boolean;
  reducedMotion: boolean;
}

export interface Profile {
  id: string;
  name: string;
  xp: number;
  level: number;
  wins: number;
  losses: number;
  matches: number;
  bestSimilarity: number;
  favorites: string[];
  palettes: Palette[];
  settings: PlayerSettings;
  createdAt: string;
}

export interface MatchPlayerRecord {
  playerId: string;
  name: string;
  rank: number;
  points: number;
  avgSimilarity: number;
  bestSimilarity: number;
  xpGained: number;
  won: boolean;
}

export interface MatchRecord {
  id: string;
  roomCode: string;
  mode: string;
  difficulty: string;
  rounds: number;
  rated: boolean;
  playedAt: string;
  players: MatchPlayerRecord[];
}

export interface HistoryEntry {
  matchId: string;
  mode: string;
  playedAt: string;
  rank: number;
  players: number;
  points: number;
  avgSimilarity: number;
  bestSimilarity: number;
  won: boolean;
}

export type LeaderboardBy = 'xp' | 'wins' | 'best';
export interface LeaderboardRow {
  id: string;
  name: string;
  level: number;
  xp: number;
  wins: number;
  matches: number;
  bestSimilarity: number;
}

export type ProfilePatch = Partial<Pick<Profile, 'name' | 'favorites' | 'palettes' | 'settings'>>;

export interface Store {
  init(): Promise<void>;
  createGuest(name: string, tokenHash: string): Promise<Profile>;
  getByTokenHash(tokenHash: string): Promise<Profile | null>;
  getById(id: string): Promise<Profile | null>;
  updateProfile(id: string, patch: ProfilePatch): Promise<Profile | null>;
  /** Idempotent: returns false (and changes nothing) if the match was already recorded. */
  recordMatch(match: MatchRecord): Promise<boolean>;
  history(playerId: string, limit: number): Promise<HistoryEntry[]>;
  leaderboard(by: LeaderboardBy, limit: number): Promise<LeaderboardRow[]>;
}

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = { sound: true, reducedMotion: false };
