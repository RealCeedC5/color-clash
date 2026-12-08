import { DEFAULT_SETTINGS, LIMITS, MODES, RoomSettings, effectiveSettings, PAINT_LIMIT } from '@shared/index';
import { Seg } from './ui';

export default function SettingsForm({ value, onChange, disabled }: { value: RoomSettings; onChange: (s: RoomSettings) => void; disabled?: boolean }) {
  const set = <K extends keyof RoomSettings>(k: K, v: RoomSettings[K]) => onChange({ ...value, [k]: v });
  const eff = effectiveSettings(value);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <label className="label block mb-2" htmlFor="rname">Room name</label>
        <input id="rname" className="input" maxLength={LIMITS.nameLength} disabled={disabled} value={value.name}
          onChange={(e) => set('name', e.target.value)} placeholder={DEFAULT_SETTINGS.name} />
      </div>
      <div>
        <span className="label block mb-2">Game mode</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {MODES.map((m) => (
            <button key={m.id} type="button" disabled={disabled} aria-pressed={value.mode === m.id} onClick={() => set('mode', m.id)}
              className={`text-left rounded-2xl border-2 p-3 transition ${value.mode === m.id ? 'border-ink bg-clash-yellow/30 shadow-pop' : 'border-line bg-white hover:border-ink/50'} disabled:opacity-60`}>
              <div className="font-semibold">{m.emoji} {m.name}</div>
              <div className="text-xs text-ink-soft mt-0.5 leading-snug">{m.blurb}</div>
            </button>
          ))}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-5">
        <Num label="Max players" value={value.maxPlayers} range={LIMITS.maxPlayers} disabled={disabled} onChange={(v) => set('maxPlayers', v)} />
        <Num label={value.mode === 'bestof5' ? 'Rounds (fixed at 5)' : 'Rounds'} value={eff.rounds} range={LIMITS.rounds}
          disabled={disabled || value.mode === 'bestof5'} onChange={(v) => set('rounds', v)} />
        <Num label={value.mode === 'speed' ? 'Round time (max 25 s in Speed)' : 'Round time'} suffix="s" step={5}
          value={eff.roundDuration} range={LIMITS.roundDuration} disabled={disabled} onChange={(v) => set('roundDuration', v)} />
        <div>
          <span className="label block mb-2">Difficulty{value.mode === 'limited' ? ` · ${PAINT_LIMIT[value.difficulty]} drops` : ''}</span>
          <Seg value={value.difficulty} disabled={disabled} onChange={(v) => set('difficulty', v)}
            options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} />
        </div>
      </div>
      <div>
        <span className="label block mb-2">Visibility</span>
        <Seg value={value.isPrivate ? 'private' : 'public'} disabled={disabled} onChange={(v) => set('isPrivate', v === 'private')}
          options={[{ value: 'private', label: '🔒 Private (code / link)' }, { value: 'public', label: '🌍 Public (listed)' }]} />
      </div>
    </div>
  );
}

function Num({ label, value, range, onChange, disabled, suffix = '', step = 1 }: {
  label: string; value: number; range: readonly [number, number]; onChange: (v: number) => void; disabled?: boolean; suffix?: string; step?: number;
}) {
  const clamp = (v: number) => Math.min(range[1], Math.max(range[0], v));
  return (
    <div>
      <span className="label block mb-2">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-light !px-0 w-12" disabled={disabled || value <= range[0]} onClick={() => onChange(clamp(value - step))} aria-label={`Decrease ${label}`}>−</button>
        <div className="flex-1 text-center font-display text-2xl font-bold tabular-nums">{value}{suffix}</div>
        <button type="button" className="btn-light !px-0 w-12" disabled={disabled || value >= range[1]} onClick={() => onChange(clamp(value + step))} aria-label={`Increase ${label}`}>+</button>
      </div>
    </div>
  );
}
