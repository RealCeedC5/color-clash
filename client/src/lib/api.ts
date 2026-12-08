import type { Profile, HistoryEntry, LeaderboardRow } from './types';

export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const TOKEN_KEY = 'colorclash.token';
export const tokenStore = {
  get(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set(t: string | null) {
    try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
  },
};

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.get();
  const res = await fetch(SERVER_URL + path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed (${res.status})`), { status: res.status });
  return body as T;
}

export const api = {
  guest: (name: string) => req<{ token: string; profile: Profile }>('/api/guest', { method: 'POST', body: JSON.stringify({ name }) }),
  me: () => req<{ profile: Profile }>('/api/me'),
  update: (patch: Partial<Pick<Profile, 'name' | 'favorites' | 'palettes' | 'settings'>>) =>
    req<{ profile: Profile }>('/api/me', { method: 'PATCH', body: JSON.stringify(patch) }),
  history: () => req<{ history: HistoryEntry[] }>('/api/me/history'),
  leaderboard: (by: 'xp' | 'wins' | 'best') => req<{ rows: LeaderboardRow[] }>(`/api/leaderboard?by=${by}`),
  rooms: () => req<{ rooms: import('@shared/game').PublicRoomSummary[] }>('/api/rooms'),
};
