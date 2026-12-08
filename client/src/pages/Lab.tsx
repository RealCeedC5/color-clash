import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  RGB, rgbToHex, hexToRgb, normalizeHex, rgbToHsl, hslToRgb, rgbToHsv, hsvToRgb, rgbToCmyk, cmykToRgb, rgbToLab, labToRgb,
  labInGamut, CATALOG, FAMILIES, searchCatalog, compareColors, readableOn, describeColor, similarityLabel,
} from '@shared/index';
import { useSession } from '../lib/session';
import { Seg, Swatch, SimilarityBadge, copy } from '../components/ui';
import { Channel, HueWheel } from '../components/ColorControls';
import { DiffTable } from '../components/ColorDiff';
import type { Palette } from '../lib/types';

type Space = 'rgb' | 'hsl' | 'hsv' | 'cmyk' | 'lab';
const grad = (stops: string[]) => `linear-gradient(to right, ${stops.join(', ')})`;
const HUES = grad(['#f00', '#ff0', '#0f0', '#0ff', '#00f', '#f0f', '#f00']);

export default function Lab() {
  const { profile, toast, toggleFavorite, updateProfile } = useSession();
  const [rgb, setRgb] = useState<RGB>(hexToRgb('#2E6BFF'));
  const [hueMemo, setHueMemo] = useState(222);
  const [space, setSpace] = useState<Space>('rgb');
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [compare, setCompare] = useState<string | null>(null);
  const [compareDraft, setCompareDraft] = useState('');
  const hex = rgbToHex(rgb);
  const hsl = rgbToHsl(rgb), hsv = rgbToHsv(rgb), cmyk = rgbToCmyk(rgb), lab = rgbToLab(rgb);
  const hue = hsv.s < 0.5 || hsv.v < 0.5 ? hueMemo : hsv.h;

  const setColor = (c: RGB, h?: number) => {
    setRgb({ r: Math.min(255, Math.max(0, c.r)), g: Math.min(255, Math.max(0, c.g)), b: Math.min(255, Math.max(0, c.b)) });
    const nh = h ?? rgbToHsv(c).h;
    if (rgbToHsv(c).s > 0.5 || h !== undefined) setHueMemo(nh);
    setHexDraft(null);
  };
  const setHex = (h: string) => { const n = normalizeHex(h); if (n) setColor(hexToRgb(n)); };

  const d = describeColor(hex);
  const formats: [string, string][] = [
    ['HEX', hex],
    ['RGB', `rgb(${d.rgb.r}, ${d.rgb.g}, ${d.rgb.b})`],
    ['HSL', `hsl(${d.hsl.h}, ${d.hsl.s}%, ${d.hsl.l}%)`],
    ['HSV', `hsv(${d.hsv.h}, ${d.hsv.s}%, ${d.hsv.v}%)`],
    ['CMYK', `cmyk(${d.cmyk.c}%, ${d.cmyk.m}%, ${d.cmyk.y}%, ${d.cmyk.k}%)`],
    ['Lab', `lab(${d.lab.l} ${d.lab.a} ${d.lab.b})`],
  ];

  return (
    <div>
      <div className="mb-6">
        <div className="label">Color Lab</div>
        <h1 className="text-3xl sm:text-4xl font-bold">Explore, convert, compare</h1>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-6">
        {/* Picker */}
        <div className="card p-5 flex flex-col gap-5">
          <motion.div layout className="rounded-3xl border-2 border-ink shadow-lift p-5 flex items-end justify-between min-h-[150px]" style={{ background: hex, color: readableOn(hex) }}>
            <div>
              <div className="text-xs font-bold uppercase tracking-widest opacity-70">Current colour</div>
              <div className="font-mono text-3xl font-bold">{hex}</div>
            </div>
            <div className="flex gap-2">
              <button className="btn-light !min-h-[40px] !px-3 text-sm" onClick={() => toggleFavorite(hex)} disabled={!profile} title={profile ? 'Toggle favourite' : 'Pick a name on the home page to save'}>
                {profile?.favorites.includes(hex) ? '★' : '☆'}
              </button>
              <button className="btn-light !min-h-[40px] !px-3 text-sm" onClick={async () => (await copy(hex)) && toast('Copied ' + hex, 'success')}>Copy</button>
            </div>
          </motion.div>
          <HueWheel h={hue} s={hsv.s} v={hsv.v} onChange={(h, s, v) => setColor(hsvToRgb({ h, s, v }), h)} />
          <div>
            <label className="label block mb-2" htmlFor="hexin">HEX</label>
            <input id="hexin" className="input font-mono text-lg uppercase" value={hexDraft ?? hex} spellCheck={false}
              onChange={(e) => { setHexDraft(e.target.value); if (normalizeHex(e.target.value) && e.target.value.replace('#', '').length === 6) setHex(e.target.value); }}
              onBlur={() => setHexDraft(null)} aria-invalid={hexDraft !== null && !normalizeHex(hexDraft)} />
          </div>
        </div>

        {/* Channels + conversions */}
        <div className="flex flex-col gap-6">
          <div className="card p-5">
            <Seg value={space} onChange={setSpace} options={(['rgb', 'hsl', 'hsv', 'cmyk', 'lab'] as Space[]).map((s) => ({ value: s, label: s === 'lab' ? 'CIE Lab' : s.toUpperCase() }))} />
            <div className="mt-5 flex flex-col gap-3">
              {space === 'rgb' && (<>
                <Channel label="Red" value={rgb.r} min={0} max={255} track={grad([rgbToHex({ ...rgb, r: 0 }), rgbToHex({ ...rgb, r: 255 })])} onChange={(r) => setColor({ ...rgb, r })} />
                <Channel label="Green" value={rgb.g} min={0} max={255} track={grad([rgbToHex({ ...rgb, g: 0 }), rgbToHex({ ...rgb, g: 255 })])} onChange={(g) => setColor({ ...rgb, g })} />
                <Channel label="Blue" value={rgb.b} min={0} max={255} track={grad([rgbToHex({ ...rgb, b: 0 }), rgbToHex({ ...rgb, b: 255 })])} onChange={(b) => setColor({ ...rgb, b })} />
              </>)}
              {space === 'hsl' && (<>
                <Channel label="Hue" unit="°" value={hsl.s < 0.5 ? hueMemo : hsl.h} min={0} max={360} track={HUES} onChange={(h) => setColor(hslToRgb({ ...hsl, h }), h)} />
                <Channel label="Sat" unit="%" value={hsl.s} min={0} max={100} step={0.5} track={grad([rgbToHex(hslToRgb({ ...hsl, h: hue, s: 0 })), rgbToHex(hslToRgb({ ...hsl, h: hue, s: 100 }))])} onChange={(s) => setColor(hslToRgb({ ...hsl, h: hue, s }), hue)} />
                <Channel label="Light" unit="%" value={hsl.l} min={0} max={100} step={0.5} track={grad(['#000', rgbToHex(hslToRgb({ ...hsl, h: hue, l: 50 })), '#fff'])} onChange={(l) => setColor(hslToRgb({ ...hsl, h: hue, l }), hue)} />
              </>)}
              {space === 'hsv' && (<>
                <Channel label="Hue" unit="°" value={hue} min={0} max={360} track={HUES} onChange={(h) => setColor(hsvToRgb({ ...hsv, h }), h)} />
                <Channel label="Sat" unit="%" value={hsv.s} min={0} max={100} step={0.5} track={grad([rgbToHex(hsvToRgb({ h: hue, s: 0, v: hsv.v })), rgbToHex(hsvToRgb({ h: hue, s: 100, v: hsv.v }))])} onChange={(s) => setColor(hsvToRgb({ h: hue, s, v: hsv.v }), hue)} />
                <Channel label="Value" unit="%" value={hsv.v} min={0} max={100} step={0.5} track={grad(['#000', rgbToHex(hsvToRgb({ h: hue, s: hsv.s, v: 100 }))])} onChange={(v) => setColor(hsvToRgb({ h: hue, s: hsv.s, v }), hue)} />
              </>)}
              {space === 'cmyk' && (<>
                {(['c', 'm', 'y', 'k'] as const).map((k) => (
                  <Channel key={k} label={{ c: 'Cyan', m: 'Magenta', y: 'Yellow', k: 'Black' }[k]} unit="%" value={cmyk[k]} min={0} max={100} step={0.5}
                    track={grad([rgbToHex(cmykToRgb({ ...cmyk, [k]: 0 })), rgbToHex(cmykToRgb({ ...cmyk, [k]: 100 }))])} onChange={(v) => setColor(cmykToRgb({ ...cmyk, [k]: v }))} />
                ))}
                <p className="text-xs text-ink-faint">Device-independent CMYK (no ICC profile) — good for intuition, not for press proofs.</p>
              </>)}
              {space === 'lab' && (<>
                <Channel label="L*" value={lab.l} min={0} max={100} step={0.5} track={grad([0, 25, 50, 75, 100].map((l) => rgbToHex(labToRgb({ ...lab, l }))))} onChange={(l) => setColor(labToRgb({ ...lab, l }))} />
                <Channel label="a*" value={lab.a} min={-128} max={127} step={0.5} track={grad([-100, -50, 0, 50, 100].map((a) => rgbToHex(labToRgb({ ...lab, a }))))} onChange={(a) => setColor(labToRgb({ ...lab, a }))} />
                <Channel label="b*" value={lab.b} min={-128} max={127} step={0.5} track={grad([-100, -50, 0, 50, 100].map((b) => rgbToHex(labToRgb({ ...lab, b }))))} onChange={(b) => setColor(labToRgb({ ...lab, b }))} />
                {!labInGamut(lab) && <p className="text-xs text-clash-red font-semibold">Outside the sRGB gamut — shown clipped.</p>}
              </>)}
            </div>
          </div>

          <div className="card p-5">
            <div className="label mb-3">All formats</div>
            <div className="grid sm:grid-cols-2 gap-2">
              {formats.map(([k, v]) => (
                <button key={k} onClick={async () => (await copy(v)) && toast('Copied', 'success')}
                  className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2 text-left hover:bg-line/60 transition">
                  <span className="label">{k}</span><span className="font-mono text-sm truncate">{v}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="label">Compare (CIEDE2000)</div>
              <div className="flex gap-2">
                <input className="input !min-h-[40px] w-32 font-mono uppercase" placeholder="#RRGGBB" value={compareDraft}
                  onChange={(e) => { setCompareDraft(e.target.value); const n = normalizeHex(e.target.value); if (n && e.target.value.replace('#', '').length === 6) setCompare(n); }} />
                <button className="btn-light !min-h-[40px] !px-3 text-sm" onClick={() => { setCompare(hex); setCompareDraft(hex); }}>Pin current</button>
              </div>
            </div>
            {compare ? (
              <div className="mt-4 grid sm:grid-cols-[auto_1fr] gap-4 items-center">
                <div className="flex">
                  <Swatch hex={compare} className="w-20 h-20 !rounded-r-none !border-r-0" label="Reference" />
                  <Swatch hex={hex} className="w-20 h-20 !rounded-l-none" label="Current" />
                </div>
                <div>
                  <div className="flex items-baseline gap-3"><SimilarityBadge value={compareColors(compare, hex).similarity} /><span className="text-sm text-ink-soft">{similarityLabel(compareColors(compare, hex).similarity)}</span></div>
                  <div className="mt-2"><DiffTable target={compare} mine={hex} /></div>
                </div>
              </div>
            ) : <p className="text-sm text-ink-soft mt-2">Pin a reference colour, or pick one from the catalog with “Compare”, to see the perceptual difference.</p>}
          </div>
        </div>
      </div>

      <Catalog current={hex} onPick={setHex} onCompare={(h) => { setCompare(h); setCompareDraft(h); }} />
      <Saved current={hex} onPick={setHex} profilePalettes={profile?.palettes ?? null} favorites={profile?.favorites ?? []}
        save={profile ? (palettes) => updateProfile({ palettes }).catch((e) => toast(e.message, 'error')) : null} />
    </div>
  );
}

function Catalog({ current, onPick, onCompare }: { current: string; onPick: (h: string) => void; onCompare: (h: string) => void }) {
  const { profile, toggleFavorite } = useSession();
  const [q, setQ] = useState('');
  const [family, setFamily] = useState<string | undefined>();
  const [selected, setSelected] = useState<string | null>(null);
  const list = useMemo(() => searchCatalog(q, family), [q, family]);
  const sel = CATALOG.find((c) => c.code === selected);
  return (
    <section className="card p-5 mt-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <div className="label">Color Clash Reference · {CATALOG.length} swatches</div>
          <h2 className="text-2xl font-bold">Colour catalog</h2>
        </div>
        <input className="input sm:max-w-xs" placeholder="Search name, code, #hex or r,g,b" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search catalog" />
      </div>
      <div className="flex gap-2 overflow-x-auto py-3 -mx-1 px-1">
        <button className={`chip shrink-0 ${!family ? '!bg-ink !text-paper' : ''}`} onClick={() => setFamily(undefined)}>All</button>
        {FAMILIES.map((f) => (
          <button key={f.key} className={`chip shrink-0 ${family === f.name ? '!bg-ink !text-paper' : ''}`} onClick={() => setFamily(f.name)}>{f.name}</button>
        ))}
      </div>
      {sel && (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-paper p-3 mb-3">
          <span className="w-14 h-14 rounded-2xl border-2 border-ink" style={{ background: sel.hex }} />
          <div className="flex-1 min-w-[140px]">
            <div className="font-semibold">{sel.name}</div>
            <div className="font-mono text-xs text-ink-soft">{sel.code} · {sel.hex} · ΔE to current {compareColors(sel.hex, current).deltaE.toFixed(2)}</div>
          </div>
          <button className="btn-light !min-h-[40px] text-sm" onClick={() => onPick(sel.hex)}>Use colour</button>
          <button className="btn-light !min-h-[40px] text-sm" onClick={() => onCompare(sel.hex)}>Compare</button>
          {profile && <button className="btn-light !min-h-[40px] text-sm" onClick={() => toggleFavorite(sel.hex)}>{profile.favorites.includes(sel.hex) ? '★ Saved' : '☆ Favourite'}</button>}
        </div>
      )}
      {list.length === 0 ? <p className="text-ink-soft py-6 text-center">No swatches match “{q}”.</p> : (
        <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2 max-h-[520px] overflow-y-auto pr-1">
          {list.map((c) => (
            <button key={c.code} onClick={() => setSelected(c.code)}
              className={`text-left rounded-2xl border-2 bg-white overflow-hidden transition hover:-translate-y-0.5 ${selected === c.code ? 'border-ink shadow-pop' : 'border-line'}`}>
              <div className="h-16" style={{ background: c.hex }} />
              <div className="p-2">
                <div className="text-xs font-semibold truncate">{c.name}</div>
                <div className="font-mono text-[10px] text-ink-soft truncate">{c.code}</div>
                <div className="font-mono text-[10px] text-ink-faint">{c.hex}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Saved({ current, onPick, profilePalettes, favorites, save }: {
  current: string; onPick: (h: string) => void; profilePalettes: Palette[] | null; favorites: string[]; save: ((p: Palette[]) => void) | null;
}) {
  const [localPalettes, setLocal] = useState<Palette[]>([]);
  const palettes = profilePalettes ?? localPalettes;
  const [name, setName] = useState('');
  const commit = (p: Palette[]) => (save ? save(p) : setLocal(p));
  return (
    <section className="grid lg:grid-cols-2 gap-6 mt-6">
      <div className="card p-5">
        <div className="label">Favourites</div>
        {favorites.length === 0 ? <p className="text-sm text-ink-soft mt-2">Star colours here, in practice or mid-match to collect them.</p> : (
          <div className="flex flex-wrap gap-2 mt-3">
            {favorites.map((f) => (
              <button key={f} onClick={() => onPick(f)} title={f} className="w-11 h-11 rounded-xl border-2 border-ink hover:scale-105 transition" style={{ background: f }} aria-label={`Use ${f}`} />
            ))}
          </div>
        )}
      </div>
      <div className="card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="label">Saved palettes {!save && <span className="normal-case tracking-normal font-normal text-ink-faint">(pick a name on the home page to keep these)</span>}</div>
        </div>
        <form className="flex gap-2 mt-3" onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          commit([{ id: crypto.randomUUID?.() ?? String(Date.now()), name: name.trim().slice(0, 32), colors: [current] }, ...palettes].slice(0, 40));
          setName('');
        }}>
          <input className="input !min-h-[44px]" placeholder="New palette name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} />
          <button className="btn-light !min-h-[44px] shrink-0" disabled={!name.trim()}>Create</button>
        </form>
        <div className="mt-4 flex flex-col gap-3">
          {palettes.map((p) => (
            <div key={p.id} className="rounded-2xl bg-paper p-3">
              <div className="flex items-center gap-2">
                <span className="font-semibold flex-1 truncate">{p.name}</span>
                <button className="btn-ghost !min-h-[34px] text-xs" disabled={p.colors.length >= 24 || p.colors.includes(current)}
                  onClick={() => commit(palettes.map((x) => (x.id === p.id ? { ...x, colors: [...x.colors, current] } : x)))}>
                  + Add <span className="inline-block w-3 h-3 rounded-full border border-ink/40 ml-1" style={{ background: current }} />
                </button>
                <button className="btn-ghost !min-h-[34px] text-xs" onClick={() => commit(palettes.filter((x) => x.id !== p.id))}>Delete</button>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {p.colors.map((c) => (
                  <span key={c} className="group relative">
                    <button onClick={() => onPick(c)} className="w-10 h-10 rounded-lg border-2 border-ink block" style={{ background: c }} title={c} aria-label={`Use ${c}`} />
                    <button onClick={() => commit(palettes.map((x) => (x.id === p.id ? { ...x, colors: x.colors.filter((y) => y !== c) } : x)))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-ink text-paper text-xs leading-none sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition" aria-label={`Remove ${c}`}>×</button>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
