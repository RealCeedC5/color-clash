import { deltaE2000, hexToLab } from './color';

/**
 * Map CIEDE2000 ΔE to a 0..100 similarity.
 *  ΔE 0.2 ≈ 99.5% · ΔE 1 ≈ 96% · ΔE 2.3 (just noticeable) ≈ 90%
 *  ΔE 5 ≈ 78% · ΔE 10 ≈ 59% · ΔE 20 ≈ 38% · ΔE 50 ≈ 16% · ΔE 80 ≈ 9%
 * Steep at the top so small differences still separate good players.
 */
export const SCORE_C = 13.5;
export const SCORE_P = 1.25;

export function similarityFromDeltaE(dE: number): number {
  const s = 100 / (1 + Math.pow(Math.max(0, dE) / SCORE_C, SCORE_P));
  return Math.round(s * 10) / 10;
}

export function compareColors(targetHex: string, playerHex: string) {
  const dE = deltaE2000(hexToLab(targetHex), hexToLab(playerHex));
  return { deltaE: Math.round(dE * 100) / 100, similarity: similarityFromDeltaE(dE) };
}

export function similarityLabel(sim: number): string {
  if (sim >= 97) return 'Perfect match';
  if (sim >= 90) return 'Brilliant';
  if (sim >= 80) return 'Very close';
  if (sim >= 65) return 'Close';
  if (sim >= 45) return 'Getting there';
  return 'Way off';
}

/** Round points: similarity drives everything; speed mode adds a time bonus. */
export function roundPoints(similarity: number, opts: { speedBonus?: boolean; timeLeftFrac?: number } = {}) {
  const base = Math.round(similarity * 10); // 0..1000
  const bonus = opts.speedBonus ? Math.round(200 * Math.max(0, Math.min(1, opts.timeLeftFrac ?? 0)) * (similarity / 100) ** 2) : 0;
  return { base, bonus, total: base + bonus };
}

// ---------- progression ----------
export const xpForLevel = (level: number) => 100 * (level - 1) ** 2; // total XP needed to reach level
export const levelFromXp = (xp: number) => Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
