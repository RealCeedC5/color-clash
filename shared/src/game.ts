import { PAINT_IDS, PaintId, Recipe, mixRecipe, PAINT_MAP } from './mixing';
import { hexToLab, labToLch, hueName, deltaEHex } from './color';

export type GameMode = 'classic' | 'speed' | 'bestof5' | 'limited' | 'mystery' | 'duos';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type Team = 'A' | 'B';
export type Phase = 'lobby' | 'countdown' | 'playing' | 'reveal' | 'final';

export interface ModeInfo {
  id: GameMode;
  name: string;
  blurb: string;
  emoji: string;
}

export const MODES: ModeInfo[] = [
  { id: 'classic', name: 'Classic', blurb: 'Recreate the target. Closest colour wins the round.', emoji: '🎨' },
  { id: 'speed', name: 'Speed Mixing', blurb: '25-second rounds. Submit early for a time bonus.', emoji: '⚡' },
  { id: 'bestof5', name: 'Best of 5', blurb: 'Five rounds, most total points takes it.', emoji: '🏆' },
  { id: 'limited', name: 'Limited Paint', blurb: 'Only a few drops in total. Make every drop count.', emoji: '💧' },
  { id: 'mystery', name: 'Mystery Color', blurb: 'Start with clues only. The swatch appears halfway through.', emoji: '🕵️' },
  { id: 'duos', name: 'Duos', blurb: 'Team A vs Team B. Team points add up.', emoji: '🤝' },
];

export interface RoomSettings {
  name: string;
  maxPlayers: number;
  rounds: number;
  roundDuration: number; // seconds
  difficulty: Difficulty;
  mode: GameMode;
  isPrivate: boolean;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  name: 'Color Clash Room',
  maxPlayers: 8,
  rounds: 3,
  roundDuration: 60,
  difficulty: 'medium',
  mode: 'classic',
  isPrivate: true,
};

export const LIMITS = {
  maxPlayers: [2, 12] as const,
  rounds: [1, 10] as const,
  roundDuration: [15, 180] as const,
  nameLength: 32,
  playerName: 18,
};

export const PAINT_LIMIT: Record<Difficulty, number> = { easy: 20, medium: 14, hard: 10 };
export const SPEED_DURATION = 25;
export const COUNTDOWN_MS = 3500;
export const REVEAL_MS = 9000;

/** Settings after mode rules are applied (what the server actually runs). */
export function effectiveSettings(s: RoomSettings) {
  return {
    rounds: s.mode === 'bestof5' ? 5 : s.rounds,
    roundDuration: s.mode === 'speed' ? Math.min(SPEED_DURATION, s.roundDuration) : s.roundDuration,
    paintLimit: s.mode === 'limited' ? PAINT_LIMIT[s.difficulty] : null,
    teams: s.mode === 'duos',
    speedBonus: s.mode === 'speed',
    mystery: s.mode === 'mystery',
  };
}

export interface PlayerPublic {
  id: string;
  name: string;
  avatar: string;
  isHost: boolean;
  connected: boolean;
  team: Team | null;
  submitted: boolean;
  score: number;
  level: number;
}

export interface RoundEntry {
  playerId: string;
  name: string;
  team: Team | null;
  hex: string | null;
  recipe: Recipe | null;
  deltaE: number | null;
  similarity: number;
  points: number;
  bonus: number;
  rank: number;
  submittedAfterMs: number | null;
}

export interface RoundResult {
  round: number;
  target: string;
  targetRecipe: Recipe;
  entries: RoundEntry[];
  winnerId: string | null;
  teamPoints: Record<Team, number> | null;
}

export interface Standing {
  playerId: string;
  name: string;
  team: Team | null;
  total: number;
  avgSimilarity: number;
  bestSimilarity: number;
  roundsWon: number;
  rank: number;
  xpGained: number;
}

export interface FinalResult {
  matchId: string;
  standings: Standing[];
  winnerId: string | null;
  winningTeam: Team | 'tie' | null;
  teamTotals: Record<Team, number> | null;
  stats: { rounds: number; avgSimilarity: number; bestRound: { name: string; similarity: number; round: number } | null; totalDrops: number };
  rated: boolean;
}

export interface MysteryHints {
  hue: string;
  lightness: string;
  chroma: string;
  revealAt: number; // epoch ms when the swatch is revealed
}

export interface RoomState {
  code: string;
  settings: RoomSettings;
  players: PlayerPublic[];
  hostId: string;
  phase: Phase;
  round: number;
  totalRounds: number;
  countdownEndsAt: number | null;
  roundStartedAt: number | null;
  roundEndsAt: number | null;
  revealEndsAt: number | null;
  serverNow: number;
  target: string | null; // hidden during mystery until revealAt
  mystery: MysteryHints | null;
  paintLimit: number | null;
  results: RoundResult[];
  final: FinalResult | null;
}

export interface PublicRoomSummary {
  code: string;
  name: string;
  mode: GameMode;
  players: number;
  maxPlayers: number;
  phase: Phase;
}

export type Ack<T = {}> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

// ---------- target generation ----------
const CHROMATIC: PaintId[] = ['red', 'yellow', 'blue', 'magenta', 'cyan', 'green'];

export function generateTarget(difficulty: Difficulty, rng: () => number = Math.random, maxDrops = 40): { hex: string; recipe: Recipe } {
  const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
  const int = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
  for (let attempt = 0; attempt < 200; attempt++) {
    const recipe: Recipe = {};
    const nChroma = difficulty === 'easy' ? int(1, 2) : difficulty === 'medium' ? 2 : int(2, 3);
    const pool = [...CHROMATIC];
    for (let i = 0; i < nChroma; i++) {
      const p = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      recipe[p] = int(1, difficulty === 'hard' ? 6 : 4);
    }
    if (rng() < (difficulty === 'easy' ? 0.6 : 0.5)) recipe.white = int(1, difficulty === 'hard' ? 8 : 5);
    if (difficulty !== 'easy' && rng() < (difficulty === 'hard' ? 0.5 : 0.25)) recipe.black = int(1, 3);
    if (difficulty === 'easy' && nChroma === 1 && !recipe.white) recipe.white = int(1, 3);
    const total = PAINT_IDS.reduce((s, id) => s + (recipe[id] ?? 0), 0);
    if (total > maxDrops) continue;
    const hex = mixRecipe(recipe);
    const L = hexToLab(hex).l;
    if (L < 18 || L > 94) continue;
    // avoid targets that are just a pure tube colour
    if (Object.values(PAINT_MAP).some((p) => deltaEHex(p.hex, hex) < 6)) continue;
    void pick;
    return { hex, recipe };
  }
  const recipe: Recipe = { yellow: 1, blue: 1, white: 2 };
  return { hex: mixRecipe(recipe), recipe };
}

export function mysteryHintsFor(hex: string, revealAt: number): MysteryHints {
  const lch = labToLch(hexToLab(hex));
  return {
    hue: hueName(lch.h, lch.c, lch.l),
    lightness: lch.l > 72 ? 'Light' : lch.l > 45 ? 'Medium' : 'Dark',
    chroma: lch.c > 45 ? 'Vivid' : lch.c > 20 ? 'Moderate' : 'Muted',
    revealAt,
  };
}

export const AVATAR_COLORS = ['#FF6B4A', '#FFC23D', '#3DC47E', '#2E8BFF', '#9B5CFF', '#FF5FA2', '#16C1C8', '#7A5C3E', '#FF8F1F', '#4C5BFF', '#E0457B', '#2BAE66'];

export function makeRoomCode(rng: () => number = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => chars[Math.floor(rng() * chars.length)]).join('');
}
