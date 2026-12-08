import { normalizeHex } from '../../shared/src/index';
import type { Palette, PlayerSettings, ProfilePatch } from './store/types';

export function cleanName(raw: string, max = 18): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const hexList = (v: unknown, max: number): string[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: string[] = [];
  for (const x of v) {
    const h = typeof x === 'string' ? normalizeHex(x) : null;
    if (!h) return null;
    if (!out.includes(h)) out.push(h);
  }
  return out;
};

/** Validate an untrusted profile patch. Throws with a user-facing message. */
export function validateProfilePatch(body: any): ProfilePatch {
  const patch: ProfilePatch = {};
  if (!body || typeof body !== 'object') throw new Error('Invalid body');
  if (body.name !== undefined) {
    const n = cleanName(String(body.name));
    if (n.length < 2) throw new Error('Name must be 2–18 characters');
    patch.name = n;
  }
  if (body.favorites !== undefined) {
    const f = hexList(body.favorites, 120);
    if (!f) throw new Error('Invalid favourites');
    patch.favorites = f;
  }
  if (body.palettes !== undefined) {
    if (!Array.isArray(body.palettes) || body.palettes.length > 40) throw new Error('Too many palettes');
    patch.palettes = body.palettes.map((p: any): Palette => {
      const colors = hexList(p?.colors, 24);
      if (!colors || typeof p?.id !== 'string' || p.id.length > 64) throw new Error('Invalid palette');
      return { id: p.id, name: cleanName(String(p.name ?? 'Palette'), 32) || 'Palette', colors };
    });
  }
  if (body.settings !== undefined) {
    const s = body.settings;
    if (!s || typeof s !== 'object') throw new Error('Invalid settings');
    patch.settings = { sound: s.sound !== false, reducedMotion: s.reducedMotion === true } satisfies PlayerSettings;
  }
  return patch;
}

/** Token-bucket rate limiter keyed by any string (socket id + event group). */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; last: number }>();
  constructor(private capacity: number, private refillPerSec: number) {
    setInterval(() => {
      const cutoff = Date.now() - 10 * 60_000;
      for (const [k, b] of this.buckets) if (b.last < cutoff) this.buckets.delete(k);
    }, 60_000).unref();
  }
  take(key: string, cost = 1): boolean {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refillPerSec);
    b.last = now;
    if (b.tokens < cost) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= cost;
    this.buckets.set(key, b);
    return true;
  }
}
