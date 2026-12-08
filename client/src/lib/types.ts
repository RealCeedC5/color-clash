// Mirrors server/src/store/types.ts (wire format).
export interface Palette { id: string; name: string; colors: string[] }
export interface PlayerSettings { sound: boolean; reducedMotion: boolean }
export interface Profile {
  id: string; name: string; xp: number; level: number; wins: number; losses: number; matches: number;
  bestSimilarity: number; favorites: string[]; palettes: Palette[]; settings: PlayerSettings; createdAt: string;
}
export interface HistoryEntry {
  matchId: string; mode: string; playedAt: string; rank: number; players: number; points: number;
  avgSimilarity: number; bestSimilarity: number; won: boolean;
}
export interface LeaderboardRow { id: string; name: string; level: number; xp: number; wins: number; matches: number; bestSimilarity: number }
