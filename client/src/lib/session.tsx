import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { io, Socket } from 'socket.io-client';
import type { RoomState } from '@shared/game';
import { api, tokenStore, SERVER_URL } from './api';
import type { Profile } from './types';
import { setSoundEnabled, sfx } from './sound';

type AckRes<T> = ({ ok: true } & T) | { ok: false; error: string };

interface Toast { id: number; text: string; tone: 'info' | 'error' | 'success' }

interface Session {
  profile: Profile | null;
  loading: boolean;
  connected: boolean;
  room: RoomState | null;
  heldRoom: string | null; // a room the server says we still have a seat in
  clockOffset: number; // serverTime - localTime
  now: () => number; // server-synced clock
  createGuest: (name: string) => Promise<void>;
  updateProfile: (patch: Partial<Pick<Profile, 'name' | 'favorites' | 'palettes' | 'settings'>>) => Promise<void>;
  emit: <T = {}>(event: string, args?: object) => Promise<AckRes<T>>;
  leaveRoom: () => Promise<void>;
  toast: (text: string, tone?: Toast['tone']) => void;
  toasts: Toast[];
  toggleFavorite: (hex: string) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
export const useSession = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSession outside provider');
  return c;
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [heldRoom, setHeldRoom] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const offsetRef = useRef(0);
  const roomCodeRef = useRef<string | null>(null);
  useEffect(() => {
    roomCodeRef.current = room?.code ?? null;
  }, [room?.code]);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    if (tone === 'error') sfx.error();
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  // restore session
  useEffect(() => {
    if (!tokenStore.get()) return setLoading(false);
    api.me()
      .then(({ profile }) => setProfile(profile))
      .catch((e) => e.status === 401 && tokenStore.set(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSoundEnabled(profile?.settings.sound ?? true);
    document.documentElement.classList.toggle('reduce-motion', !!profile?.settings.reducedMotion);
  }, [profile?.settings.sound, profile?.settings.reducedMotion]);

  const profileId = profile?.id;
  // socket lifecycle follows the session token
  useEffect(() => {
    const token = tokenStore.get();
    if (!profileId || !token) return;
    const s = io(SERVER_URL || undefined, { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
    socketRef.current = s;
    const sync = () => {
      const t0 = Date.now();
      s.emit('time:sync', {}, (res: AckRes<{ serverNow: number }>) => {
        if (!res.ok) return;
        const rtt = Date.now() - t0;
        offsetRef.current = res.serverNow + rtt / 2 - Date.now();
        setClockOffset(offsetRef.current);
      });
    };
    s.on('connect', () => {
      setConnected(true);
      sync();
      // re-attach to the current room after a network blip
      if (roomCodeRef.current) s.emit('room:join', { code: roomCodeRef.current }, () => {});
    });
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', (err) => {
      if (err.message === 'unauthorized') {
        tokenStore.set(null);
        setProfile(null);
      }
    });
    s.on('room:state', (st: RoomState) => setRoom(st));
    s.on('session:room', ({ code }: { code: string }) => setHeldRoom(code));
    s.on('room:kicked', () => {
      setRoom(null);
      toast('The host removed you from the room', 'error');
    });
    s.on('profile:update', (p: Profile) => setProfile(p));
    const iv = setInterval(sync, 30_000);
    return () => {
      clearInterval(iv);
      s.close();
      socketRef.current = null;
      setConnected(false);
    };
  }, [profileId, toast]);

  const emit = useCallback(<T,>(event: string, args: object = {}) =>
    new Promise<AckRes<T>>((resolve) => {
      const s = socketRef.current;
      if (!s || !s.connected) return resolve({ ok: false, error: 'Not connected to the server' });
      s.timeout(8000).emit(event, args, (err: Error | null, res: AckRes<T>) =>
        resolve(err ? { ok: false, error: 'Server did not respond' } : res),
      );
    }), []);

  const createGuest = useCallback(async (name: string) => {
    const { token, profile } = await api.guest(name);
    tokenStore.set(token);
    setProfile(profile);
  }, []);

  const updateProfile = useCallback(async (patch: Parameters<Session['updateProfile']>[0]) => {
    const { profile } = await api.update(patch);
    setProfile(profile);
  }, []);

  const toggleFavorite = useCallback(async (hex: string) => {
    if (!profile) return;
    const has = profile.favorites.includes(hex);
    const favorites = has ? profile.favorites.filter((f) => f !== hex) : [hex, ...profile.favorites].slice(0, 120);
    setProfile({ ...profile, favorites });
    try {
      await updateProfile({ favorites });
      toast(has ? 'Removed from favourites' : 'Saved to favourites', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [profile, updateProfile, toast]);

  const leaveRoom = useCallback(async () => {
    await emit('room:leave');
    setRoom(null);
    setHeldRoom(null);
  }, [emit]);

  const now = useCallback(() => Date.now() + offsetRef.current, []);

  const value = useMemo<Session>(() => ({
    profile, loading, connected, room, heldRoom, clockOffset, now, createGuest, updateProfile, emit, leaveRoom, toast, toasts, toggleFavorite,
  }), [profile, loading, connected, room, heldRoom, clockOffset, now, createGuest, updateProfile, emit, leaveRoom, toast, toasts, toggleFavorite]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
