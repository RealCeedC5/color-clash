import { ReactNode, useState } from 'react';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/session';
import { Avatar, Logo, Toasts } from './components/ui';
import Home from './pages/Home';
import RoomPage from './pages/Room';
import Lab from './pages/Lab';
import Practice from './pages/Practice';
import Leaderboard from './pages/Leaderboard';
import ProfilePage from './pages/Profile';

export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Shell>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/room/:code" element={<RoomPage />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/practice" element={<Practice />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<div className="text-center py-24"><h1 className="text-4xl font-bold">Nothing mixed here</h1><Link className="btn-primary mt-6" to="/">Go home</Link></div>} />
          </Routes>
        </Shell>
        <Toasts />
      </BrowserRouter>
    </SessionProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { profile, connected, heldRoom, room } = useSession();
  const loc = useLocation();
  const nav = useNavigate();
  const inGame = loc.pathname.startsWith('/room/') && room && room.phase !== 'lobby' && room.phase !== 'final';
  const showRejoin = heldRoom && !loc.pathname.startsWith('/room/');
  const link = ({ isActive }: { isActive: boolean }) => `btn-ghost !min-h-[40px] text-sm ${isActive ? '!text-ink bg-black/5' : ''}`;
  return (
    <div className="min-h-[100dvh] flex flex-col grain">
      <header className="sticky top-0 z-40 bg-paper/85 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-2">
          <Link to="/" aria-label="Color Clash home" className="mr-2"><Logo /></Link>
          {!inGame && (
            <nav className="hidden md:flex items-center gap-1">
              <NavLink to="/practice" className={link}>Practice</NavLink>
              <NavLink to="/lab" className={link}>Color Lab</NavLink>
              <NavLink to="/leaderboard" className={link}>Leaderboards</NavLink>
            </nav>
          )}
          <div className="flex-1" />
          {profile && (
            <span className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold ${connected ? 'text-clash-green' : 'text-clash-red'}`}>
              <span className={`w-2 h-2 rounded-full ${connected ? 'bg-clash-green' : 'bg-clash-red animate-pulse'}`} />
              {connected ? 'Online' : 'Reconnecting…'}
            </span>
          )}
          {profile && (
            <Link to="/profile" className="flex items-center gap-2 rounded-2xl pl-1 pr-3 py-1 hover:bg-black/5 transition" aria-label="Your profile">
              <Avatar name={profile.name} color="#FFC23D" size={34} />
              <span className="hidden sm:flex flex-col leading-tight">
                <span className="font-semibold text-sm">{profile.name}</span>
                <span className="text-[11px] text-ink-soft">Level {profile.level}</span>
              </span>
            </Link>
          )}
          <MobileMenu />
        </div>
      </header>
      {showRejoin && (
        <div className="bg-clash-yellow border-b-2 border-ink">
          <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-3 text-sm font-semibold">
            You still have a seat in room <span className="font-mono">{heldRoom}</span>.
            <button className="btn-light !min-h-[36px] !px-3 text-sm ml-auto" onClick={() => nav(`/room/${heldRoom}`)}>Rejoin</button>
          </div>
        </div>
      )}
      <main className="relative z-20 flex-1 w-full max-w-6xl mx-auto px-4 py-6 sm:py-10">{children}</main>
      <footer className="relative z-10 text-center text-xs text-ink-faint py-6 px-4">
        Color Clash · pigment mixing by Kubelka–Munk · scoring by CIEDE2000 · colour catalog is original and not affiliated with Pantone®
      </footer>
    </div>
  );
}

function MobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:hidden relative">
      <button className="btn-ghost text-xl" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>☰</button>
      {open && (
        <div className="absolute right-0 top-12 card p-2 w-52 flex flex-col" onClick={() => setOpen(false)}>
          <Link className="btn-ghost justify-start" to="/">Home</Link>
          <Link className="btn-ghost justify-start" to="/practice">Practice</Link>
          <Link className="btn-ghost justify-start" to="/lab">Color Lab</Link>
          <Link className="btn-ghost justify-start" to="/leaderboard">Leaderboards</Link>
          <Link className="btn-ghost justify-start" to="/profile">Profile</Link>
        </div>
      )}
    </div>
  );
}

/** Asks for a display name (creates a guest profile) before showing children. */
export function NameGate({ children, title = 'Pick a name to play' }: { children: ReactNode; title?: string }) {
  const { profile, loading, createGuest, toast } = useSession();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (loading) return <div className="py-24 text-center text-ink-soft">Loading…</div>;
  if (profile) return <>{children}</>;
  return (
    <form className="card max-w-md mx-auto p-6 sm:p-8"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try { await createGuest(name); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
      }}>
      <h2 className="text-3xl font-bold">{title}</h2>
      <p className="text-ink-soft mt-2">You'll play as a guest. Your stats and colours are saved in this browser — no sign-up.</p>
      <label className="label block mt-6 mb-2" htmlFor="pname">Display name</label>
      <input id="pname" className="input" autoFocus maxLength={18} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ochre Overlord" />
      <button className="btn-primary w-full mt-4" disabled={busy || name.trim().length < 2}>{busy ? 'Creating…' : 'Continue'}</button>
    </form>
  );
}
